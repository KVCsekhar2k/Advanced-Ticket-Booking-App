import { query, transaction } from './db.js';
import { HttpError } from '../services/errors.js';

export const tables = {
  venues:'*', halls:'*', schedules:'*', reservations:'*', bookings:'*', payments:'*',
  'wallet-transactions':'*', users:'id,email,name,role,active,created_at', 'audit-logs':'*'
};
export const list = (table,offset = 0) => table === 'schedules' ? query(`SELECT s.*,l.title,h.name AS hall,
  (SELECT COUNT(*) FROM inventory i WHERE i.schedule_id=s.id) AS seat_count
  FROM schedules s JOIN listings l ON l.id=s.listing_id JOIN halls h ON h.id=s.hall_id
  ORDER BY s.id DESC LIMIT 100 OFFSET ?`,[offset]) : query(`SELECT ${tables[table]} FROM \`${table.replaceAll('-','_')}\` ORDER BY id DESC LIMIT 100 OFFSET ?`,[offset]);
export const listings = (category,offset = 0) => query('SELECT * FROM listings WHERE category=? ORDER BY id DESC LIMIT 100 OFFSET ?',[category,offset]);
export const settings = () => query('SELECT * FROM settings');
export const dashboard = async () => (await query(`SELECT
  (SELECT COUNT(*) FROM bookings WHERE cancelled_at IS NULL) AS bookings,
  (SELECT COALESCE(SUM(total),0) FROM bookings WHERE cancelled_at IS NULL) AS revenue,
  (SELECT COUNT(*) FROM schedules WHERE starts_at>UTC_TIMESTAMP(3)) AS schedules,
  (SELECT COUNT(*) FROM reservations WHERE status='active' AND expires_at>UTC_TIMESTAMP(3)) AS active_holds,
  (SELECT COUNT(*) FROM users WHERE role='customer') AS customers`))[0];
export const reports = () => query(`SELECT DATE(created_at) AS date,COUNT(*) AS bookings,SUM(total) AS revenue
  FROM bookings WHERE cancelled_at IS NULL AND created_at>=UTC_DATE()-INTERVAL 30 DAY
  GROUP BY DATE(created_at) ORDER BY date DESC`);
export const mutate = (actor,action,data,fn) => transaction(async q => {
  const result = await fn(q);
  await q('INSERT INTO audit_logs(user_id,action,details) VALUES (?,?,?)',[actor,action,JSON.stringify(data)]);
  return result;
});
async function checkOverlap(q,{hallId,startsAt,endsAt,id = 0}) {
  const [overlap] = await q(`SELECT id FROM schedules WHERE hall_id=? AND starts_at<? AND ends_at>? AND id<>? LIMIT 1 FOR UPDATE`,
    [hallId,endsAt,startsAt,id]);
  if (overlap) throw new HttpError(409,'This hall already has a show during that time');
}
async function fillInventory(q,id,{hallId,price,seatCount}) {
  const result = await q(`INSERT INTO inventory(schedule_id,seat_id,price)
    SELECT ?,id,? FROM seats WHERE hall_id=? ORDER BY row_label,seat_number LIMIT ?`,
    [id,price,hallId,seatCount ?? 10000]);
  if (!result.affectedRows) throw new HttpError(409,'Add seats before scheduling this hall');
  if (seatCount && result.affectedRows < seatCount) throw new HttpError(400,'This hall has fewer seats than requested');
}
export async function createSchedule(q,data) {
  const [hall] = await q('SELECT id FROM halls WHERE id=? FOR UPDATE',[data.hallId]);
  if (!hall) throw new HttpError(404,'Hall not found');
  await checkOverlap(q,data);
  const {listingId,hallId,startsAt,endsAt,price} = data;
  const {insertId} = await q('INSERT INTO schedules(listing_id,hall_id,starts_at,ends_at,base_price) VALUES (?,?,?,?,?)',
    [listingId,hallId,startsAt,endsAt,price]);
  await fillInventory(q,insertId,data);
  return insertId;
}
export async function updateSchedule(q,data) {
  const [prior] = await q('SELECT hall_id FROM schedules WHERE id=?',[data.id]);
  if (!prior) throw new HttpError(404,'Show not found');
  await q('SELECT id FROM halls WHERE id=? FOR UPDATE',[prior.hall_id]);
  const [show] = await q('SELECT *, starts_at>UTC_TIMESTAMP(3) AS upcoming FROM schedules WHERE id=? FOR UPDATE',[data.id]);
  if (!show.upcoming) throw new HttpError(409,'Only upcoming shows can be edited');
  // Locking reads see holds committed while this request waited for its show lock.
  const [occupied] = await q(`SELECT i.seat_id FROM inventory i LEFT JOIN reservations r ON r.id=i.reservation_id
    WHERE i.schedule_id=? AND (i.booking_id IS NOT NULL OR (r.status='active' AND r.expires_at>UTC_TIMESTAMP(3)))
    LIMIT 1 FOR UPDATE`,[data.id]);
  if (occupied) throw new HttpError(409,'Release active holds and resolve bookings before editing this show');
  // The hall lock serializes overlap checks across concurrent creates and edits.
  await checkOverlap(q,{...data,hallId:show.hall_id});
  await q('UPDATE schedules SET starts_at=?,ends_at=?,base_price=? WHERE id=?',[data.startsAt,data.endsAt,data.price,data.id]);
  if (data.seatCount !== undefined) {
    await q('DELETE FROM inventory WHERE schedule_id=?',[data.id]);
    await fillInventory(q,data.id,{...data,hallId:show.hall_id});
  } else {
    await q('UPDATE inventory SET price=? WHERE schedule_id=?',[data.price,data.id]);
  }
  return data.id;
}
export async function showOptions() {
  const [listings,halls] = await Promise.all([
    query('SELECT id,title,category FROM listings WHERE archived=0 ORDER BY title LIMIT 500'),
    query(`SELECT h.id,h.name,v.name AS venue,COUNT(s.id) AS capacity FROM halls h JOIN venues v ON v.id=h.venue_id
      LEFT JOIN seats s ON s.hall_id=h.id GROUP BY h.id,h.name,v.name ORDER BY v.name,h.name LIMIT 500`)
  ]);
  return {listings,halls};
}
export const occupancy = () => query(`SELECT s.id,l.title,s.starts_at,COUNT(*) AS capacity,
  COUNT(i.booking_id) AS booked FROM schedules s JOIN listings l ON l.id=s.listing_id
  JOIN inventory i ON i.schedule_id=s.id GROUP BY s.id,l.title,s.starts_at ORDER BY s.starts_at DESC LIMIT 100`);

export const insertListing = (q,category,{title,description,imageUrl}) => q(
  'INSERT INTO listings(category,title,description,image_url) VALUES (?,?,?,?)',[category,title,description,imageUrl]);
export const patchListing = (q,category,{title,description,imageUrl,archived,id}) => q(
  'UPDATE listings SET title=COALESCE(?,title),description=COALESCE(?,description),image_url=COALESCE(?,image_url),archived=COALESCE(?,archived) WHERE id=? AND category=?',
  [title ?? null,description ?? null,imageUrl ?? null,archived ?? null,id,category]);
export const insertVenue = (q,{name,city,address}) => q(
  'INSERT INTO venues(name,city,address) VALUES (?,?,?)',[name,city,address]);
export const insertHall = (q,{venueId,name}) => q(
  'INSERT INTO halls(venue_id,name) VALUES (?,?)',[venueId,name]);
export async function insertSeats(q,{id,row,count,first}) {
  const [hall] = await q('SELECT id FROM halls WHERE id=? FOR UPDATE',[id]);
  if (!hall) throw new HttpError(404,'Hall not found');
  const params = Array.from({length:count},(_,index) => [id,row,first+index]);
  return q('INSERT INTO seats(hall_id,row_label,seat_number) VALUES '+params.map(() => '(?,?,?)').join(','),params.flat());
}
export async function updateCustomerStatus(q,{active,id}) {
  const result = await q("UPDATE users SET active=? WHERE id=? AND role='customer'",[active,id]);
  if (!active && result.affectedRows) await q('DELETE FROM sessions WHERE user_id=?',[id]);
  return result;
}
export async function updateSettings(q,data) {
  for (const [field,name] of Object.entries({cancellationMinutes:'cancellation_minutes',holdSeconds:'hold_seconds',maxSeats:'max_seats'})) {
    if (data[field] !== undefined) await q('UPDATE settings SET value=? WHERE name=?',[data[field],name]);
  }
}
export const ticketByToken = async token => (await query(`SELECT b.id,b.cancelled_at,l.title,s.starts_at FROM bookings b
  JOIN schedules s ON s.id=b.schedule_id JOIN listings l ON l.id=s.listing_id WHERE b.ticket_token=?`,[token]))[0];
