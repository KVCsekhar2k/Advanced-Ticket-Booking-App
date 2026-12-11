import { query } from './db.js';

export const lockSchedule = async (q,id) => (await q(
  'SELECT *, starts_at>UTC_TIMESTAMP(3) AS upcoming FROM schedules WHERE id=? FOR UPDATE',[id]
))[0];
export const lockReservation = async (q,id) => (await q(
  'SELECT *, expires_at>UTC_TIMESTAMP(3) AS valid FROM reservations WHERE id=? FOR UPDATE',[id]
))[0];
export const reservation = async (user,id) => (await query(
  'SELECT *, expires_at>UTC_TIMESTAMP(3) AS valid FROM reservations WHERE id=? AND user_id=?',[id,user]
))[0];
export const expiring = () => query(
  "SELECT id,schedule_id FROM reservations WHERE status='active' AND expires_at<=UTC_TIMESTAMP(3) ORDER BY expires_at LIMIT 100"
);
export const bookingByReservation = async (q,id) => (await q('SELECT * FROM bookings WHERE reservation_id=?',[id]))[0];
export const booking = async (user,id) => (await query(`SELECT b.*,l.title,s.starts_at,v.name AS venue
  FROM bookings b JOIN schedules s ON s.id=b.schedule_id JOIN listings l ON l.id=s.listing_id
  JOIN halls h ON h.id=s.hall_id JOIN venues v ON v.id=h.venue_id WHERE b.user_id=? AND b.id=?`,[user,id]))[0];
export const bookingSeats = id => query(`SELECT s.row_label,s.seat_number,bs.price FROM booking_seats bs
  JOIN seats s ON s.id=bs.seat_id WHERE bs.booking_id=? ORDER BY s.row_label,s.seat_number`,[id]);
export const bookings = (user,offset = 0) => query(`SELECT b.id,b.total,b.cancelled_at,b.created_at,l.title,s.starts_at FROM bookings b
  JOIN schedules s ON s.id=b.schedule_id JOIN listings l ON l.id=s.listing_id WHERE b.user_id=? ORDER BY b.created_at DESC,b.id DESC LIMIT 100 OFFSET ?`,[user,offset]);
export const wallet = async user => (await query('SELECT balance FROM wallets WHERE user_id=?',[user]))[0];
export const ledger = (user,offset = 0) => query('SELECT * FROM wallet_transactions WHERE user_id=? ORDER BY id DESC LIMIT 100 OFFSET ?',[user,offset]);
export const ledgerItem = async (user,id) => (await query('SELECT * FROM wallet_transactions WHERE user_id=? AND id=?',[user,id]))[0];
export const insertPayment = (id,user,reservation,amount,order) => query(
  'INSERT INTO payments(id,user_id,reservation_id,amount,provider_order) VALUES (?,?,?,?,?)',[id,user,reservation,amount,order]
);

export const pendingPayments = () => query(`
  SELECT id,provider_order FROM payments WHERE status='pending' AND next_check_at<=UTC_TIMESTAMP(3)
  AND created_at>=UTC_TIMESTAMP(3)-INTERVAL 7 DAY ORDER BY next_check_at LIMIT 10`);
export const deferPaymentCheck = id => query(`
  UPDATE payments SET next_check_at=TIMESTAMPADD(MINUTE,10,UTC_TIMESTAMP(3)) WHERE id=?`,[id]);

export const reservationSeats = (id) => query(`SELECT s.row_label,s.seat_number,i.price FROM inventory i
  JOIN seats s ON s.id=i.seat_id WHERE i.reservation_id=? ORDER BY s.row_label,s.seat_number`,[id]);

export const notifications = user => query(`SELECT * FROM (
  SELECT CONCAT('booking:',b.id) AS id,'Booking confirmed' AS title,l.title AS detail,b.created_at AS created_at
  FROM bookings b JOIN schedules s ON s.id=b.schedule_id JOIN listings l ON l.id=s.listing_id WHERE b.user_id=?
  UNION ALL
  SELECT CONCAT('wallet:',id),'Wallet updated',REPLACE(kind,'_',' '),created_at FROM wallet_transactions WHERE user_id=?
) n ORDER BY created_at DESC LIMIT 40`,[user,user]);
