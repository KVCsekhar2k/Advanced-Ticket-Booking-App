import { query, transaction } from './db.js';
import { HttpError } from '../services/errors.js';

export const tables = {
  venues:'*', halls:'*', schedules:'*', reservations:'*', bookings:'*', payments:'*',
  'wallet-transactions':'*', users:'id,email,name,role,active,created_at', 'audit-logs':'*'
};
export const list = (table,offset = 0) => query(`SELECT ${tables[table]} FROM \`${table.replaceAll('-','_')}\` ORDER BY id DESC LIMIT 100 OFFSET ?`,[offset]);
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
export async function createSchedule(q,{listingId,hallId,startsAt,price}) {
  const [hall] = await q('SELECT id FROM halls WHERE id=? FOR UPDATE',[hallId]);
  if (!hall) throw new HttpError(404,'Hall not found');
  const {insertId} = await q('INSERT INTO schedules(listing_id,hall_id,starts_at) VALUES (?,?,?)',[listingId,hallId,startsAt]);
  const result = await q('INSERT INTO inventory(schedule_id,seat_id,price) SELECT ?,id,? FROM seats WHERE hall_id=?',
    [insertId,price,hallId]);
  if (!result.affectedRows) throw new HttpError(409,'Add seats before scheduling this hall');
  return insertId;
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
