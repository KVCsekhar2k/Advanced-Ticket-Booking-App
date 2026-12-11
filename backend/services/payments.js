import { randomUUID } from 'node:crypto';
import { transaction } from '../repositories/db.js';
import * as repo from '../repositories/booking.js';
import { confirm, moveWallet } from './booking.js';
import { HttpError, requireFound } from './errors.js';

export function demoTopup(user,{amount,requestId}) {
  return transaction(async q => {
    const id = randomUUID();
    await q(`INSERT INTO payments(id,user_id,amount,demo_key) VALUES (?,?,?,?)
      ON DUPLICATE KEY UPDATE id=id`,[id,user,amount,requestId]);
    const [row] = await q('SELECT * FROM payments WHERE user_id=? AND demo_key=? FOR UPDATE',[user,requestId]);
    if (row.amount !== amount || row.reservation_id) throw new HttpError(409,'Payment reference already used');
    if (row.status === 'pending') {
      await moveWallet(q,user,amount,'topup',row.id);
      await q("UPDATE payments SET status='credited' WHERE id=?",[row.id]);
    }
    return {id:row.id,status:'credited'};
  });
}

export async function demoBooking(user,id) {
  const previous = requireFound(await repo.reservation(user,id));
  return transaction(async q => {
    const schedule = await repo.lockSchedule(q,previous.schedule_id);
    const held = await repo.lockReservation(q,id);
    if (held.status === 'booked') return repo.bookingByReservation(q,id);
    if (!schedule.upcoming || !held.valid || held.status !== 'active') throw new HttpError(409,'Seat hold expired');
    const booking = await confirm(q,held);
    await q("INSERT INTO payments(id,user_id,reservation_id,amount,status) VALUES (?,?,?,?,'paid')",
      [randomUUID(),user,id,held.total]);
    return booking;
  });
}
