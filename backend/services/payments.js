import { createHmac, timingSafeEqual, randomUUID } from 'node:crypto';
import { config } from '../config.js';
import { transaction } from '../repositories/db.js';
import * as repo from '../repositories/booking.js';
import { confirm, moveWallet } from './booking.js';
import { HttpError, requireFound } from './errors.js';

function checkCredentials() {
  if (!config.RAZORPAY_KEY_ID || !config.RAZORPAY_KEY_SECRET)
    throw new HttpError(503,'Online payments are unavailable');
}
async function gateway(path,body) {
  checkCredentials();
  const response = await fetch('https://api.razorpay.com/v1/' + path,{
    method: body ? 'POST' : 'GET',
    headers: {'content-type':'application/json',authorization:'Basic '+Buffer.from(config.RAZORPAY_KEY_ID+':'+config.RAZORPAY_KEY_SECRET).toString('base64')},
    body:body ? JSON.stringify(body) : undefined, signal:AbortSignal.timeout(8000)
  });
  if (!response.ok) throw new HttpError(502,'Payment provider is unavailable');
  return response.json();
}
function checkSignature(secret,body,signature) {
  if (!secret || !/^[a-f0-9]{64}$/i.test(signature ?? '') ||
      !timingSafeEqual(createHmac('sha256',secret).update(body).digest(),Buffer.from(signature,'hex')))
    throw new HttpError(400,'Invalid payment signature');
}
export async function createOrder(user,{reservationId,amount}) {
  if (reservationId) {
    const row = requireFound(await repo.reservation(user,reservationId));
    if (!row.valid || row.status !== 'active') throw new HttpError(409,'Seat hold expired');
    amount = row.total;
  }
  const id = randomUUID();
  const order = await gateway('orders',{amount,currency:'INR',receipt:id});
  await repo.insertPayment(id,user,reservationId ?? null,amount,order.id);
  return {orderId:order.id,amount,currency:'INR',key:config.RAZORPAY_KEY_ID};
}
export function settle(payment,user) {
  return transaction(async q => {
    const [row] = await q('SELECT * FROM payments WHERE provider_order=? FOR UPDATE',[payment.order_id]);
    if (!row || (user && row.user_id !== user)) throw new HttpError(404,'Payment order not found');
    if (payment.status !== 'captured' || payment.currency !== 'INR' || payment.amount !== row.amount)
      throw new HttpError(409,'Payment capture could not be verified');
    if (row.status !== 'pending') {
      if (row.provider_payment !== payment.id) throw new HttpError(409,'Payment order already settled');
      const booking = row.reservation_id && row.status === 'paid' ? await repo.bookingByReservation(q,row.reservation_id) : null;
      return {status:row.status,booking,userId:row.user_id};
    }
    let booking = null;
    if (row.reservation_id) {
      const [prior] = await q('SELECT schedule_id FROM reservations WHERE id=?',[row.reservation_id]);
      const schedule = await repo.lockSchedule(q,prior.schedule_id);
      const held = await repo.lockReservation(q,row.reservation_id);
      if (schedule.upcoming && held.valid && held.status === 'active') booking = await confirm(q,held);
    }
    if (!booking) await moveWallet(q,row.user_id,row.amount,row.reservation_id ? 'late_payment' : 'topup',row.id);
    const status = booking ? 'paid' : 'credited';
    await q('UPDATE payments SET status=?,provider_payment=? WHERE id=?',[status,payment.id,row.id]);
    return {status,booking,userId:row.user_id};
  });
}
export async function verify(user,{orderId,paymentId,signature}) {
  checkSignature(config.RAZORPAY_KEY_SECRET,orderId+'|'+paymentId,signature);
  const payment = await gateway('payments/'+encodeURIComponent(paymentId));
  if (payment.order_id !== orderId) throw new HttpError(400,'Payment order mismatch');
  return settle(payment,user);
}
export async function webhook(body,signature) {
  checkSignature(config.RAZORPAY_WEBHOOK_SECRET,body,signature);
  const event = JSON.parse(body.toString('utf8'));
  if (event.event === 'payment.captured') return settle(event.payload.payment.entity);
}

export async function reconcile(onSettled) {
  if (!config.RAZORPAY_KEY_ID || !config.RAZORPAY_KEY_SECRET) return;
  for (const pending of await repo.pendingPayments()) {
    await repo.deferPaymentCheck(pending.id);
    try {
      const response = await gateway('orders/'+encodeURIComponent(pending.provider_order)+'/payments');
      const payment = response.items.find(item => item.status === 'captured');
      if (payment) onSettled(await settle(payment));
    } catch (error) {
      console.error('Payment reconciliation',error.code ?? error.name);
    }
  }
}
