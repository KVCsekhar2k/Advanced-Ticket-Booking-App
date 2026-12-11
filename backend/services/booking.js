import { randomUUID } from 'node:crypto';
import { transaction } from '../repositories/db.js';
import * as repo from '../repositories/booking.js';
import { config } from '../config.js';
import { HttpError, requireFound } from './errors.js';

export async function reserve(user, {scheduleId, seatIds}) {
  return transaction(async q => {
    const schedule = requireFound(await repo.lockSchedule(q,scheduleId));
    const [listing] = await q('SELECT archived FROM listings WHERE id=?',[schedule.listing_id]);
    if (!schedule.upcoming || listing.archived) throw new HttpError(409,'This show is closed');
    const settings = Object.fromEntries((await q("SELECT name,value FROM settings WHERE name IN ('max_seats','hold_seconds')"))
      .map(row => [row.name,row.value]));
    if (seatIds.length > settings.max_seats) throw new HttpError(400,'Seat limit per hold is '+settings.max_seats);
    const seats = await q(`SELECT i.*, r.status, r.expires_at>UTC_TIMESTAMP(3) AS valid FROM inventory i
      LEFT JOIN reservations r ON r.id=i.reservation_id WHERE i.schedule_id=?
      AND i.seat_id IN (${seatIds.map(() => '?').join(',')})`,[scheduleId,...seatIds]);
    if (seats.length !== seatIds.length || seats.some(s => s.booking_id || (s.status === 'active' && s.valid)))
      throw new HttpError(409,'One or more seats are unavailable');
    const id = randomUUID();
    const total = seats.reduce((sum,seat) => sum + seat.price,0);
    await q(`INSERT INTO reservations(id,user_id,schedule_id,total,expires_at)
      VALUES (?,?,?,?,LEAST(TIMESTAMPADD(SECOND,?,UTC_TIMESTAMP(3)),?))`,[id,user,scheduleId,total,settings.hold_seconds || config.HOLD_SECONDS,schedule.starts_at]);
    for (const seat of seats) await q('UPDATE inventory SET reservation_id=? WHERE schedule_id=? AND seat_id=?',[id,scheduleId,seat.seat_id]);
    return repo.lockReservation(q,id);
  });
}
export async function release({id,schedule_id},user) {
  return transaction(async q => {
    await repo.lockSchedule(q,schedule_id);
    const row = await repo.lockReservation(q,id);
    if (!row || row.status !== 'active' || (user ? row.user_id !== user : row.valid)) return null;
    const status = user ? 'released' : 'expired';
    await q('UPDATE reservations SET status=? WHERE id=?',[status,id]);
    await q('UPDATE inventory SET reservation_id=NULL WHERE reservation_id=?',[id]);
    return {...row,status};
  });
}
export async function moveWallet(q,user,amount,kind,reference) {
  const [wallet] = await q('SELECT balance FROM wallets WHERE user_id=? FOR UPDATE',[user]);
  const balance = wallet.balance + amount;
  if (balance < 0) throw new HttpError(409,'Insufficient wallet balance');
  await q('UPDATE wallets SET balance=? WHERE user_id=?',[balance,user]);
  await q('INSERT INTO wallet_transactions(user_id,amount,balance_after,kind,reference_id) VALUES (?,?,?,?,?)',
    [user,amount,balance,kind,reference]);
  return balance;
}
export async function confirm(q,reservation) {
  const {id,user_id,schedule_id,total} = reservation;
  const bookingId = randomUUID();
  const token = randomUUID();
  await q('INSERT INTO bookings(id,reservation_id,user_id,schedule_id,total,ticket_token) VALUES (?,?,?,?,?,?)',
    [bookingId,id,user_id,schedule_id,total,token]);
  await q('INSERT INTO booking_seats SELECT ?,seat_id,price FROM inventory WHERE reservation_id=?',[bookingId,id]);
  await q('UPDATE inventory SET booking_id=?,reservation_id=NULL WHERE reservation_id=?',[bookingId,id]);
  await q("UPDATE reservations SET status='booked' WHERE id=?",[id]);
  return {id:bookingId,schedule_id,user_id,total};
}
export async function walletPay(user,id) {
  const prior = requireFound(await repo.reservation(user,id));
  return transaction(async q => {
    const schedule = await repo.lockSchedule(q,prior.schedule_id);
    const reservation = await repo.lockReservation(q,id);
    if (reservation.status === 'booked') return repo.bookingByReservation(q,id);
    if (!schedule.upcoming || !reservation.valid || reservation.status !== 'active') throw new HttpError(409,'Seat hold expired');
    await moveWallet(q,user,-reservation.total,'booking',id);
    return confirm(q,reservation);
  });
}
export async function cancel(user,id) {
  const prior = requireFound(await repo.booking(user,id));
  return transaction(async q => {
    await repo.lockSchedule(q,prior.schedule_id);
    const [booking] = await q('SELECT * FROM bookings WHERE id=? FOR UPDATE',[id]);
    if (booking.cancelled_at) return booking;
    const [policy] = await q(`SELECT starts_at>TIMESTAMPADD(MINUTE,
      (SELECT value FROM settings WHERE name='cancellation_minutes'),UTC_TIMESTAMP(3)) AS eligible
      FROM schedules WHERE id=?`,[booking.schedule_id]);
    if (!policy.eligible) throw new HttpError(409,'The cancellation deadline has passed');
    await moveWallet(q,user,booking.total,'cancellation',id);
    await q('UPDATE bookings SET cancelled_at=UTC_TIMESTAMP(3) WHERE id=?',[id]);
    await q('UPDATE inventory SET booking_id=NULL WHERE booking_id=?',[id]);
    return (await q('SELECT * FROM bookings WHERE id=?',[id]))[0];
  });
}
