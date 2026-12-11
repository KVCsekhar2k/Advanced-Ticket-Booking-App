import { query } from './db.js';

export function listings({category = '', search = '', city = '', before = 2147483647}) {
  return query(`SELECT l.* FROM listings l WHERE l.archived=0 AND (?='' OR category=?)
    AND id<? AND (?='' OR LOCATE(?,title)>0)
    AND (?='' OR EXISTS (SELECT 1 FROM schedules s JOIN halls h ON h.id=s.hall_id
    JOIN venues v ON v.id=h.venue_id WHERE s.listing_id=l.id AND v.city=? AND s.starts_at>UTC_TIMESTAMP(3)))
    ORDER BY id DESC LIMIT 40`, [category,category,before,search,search,city,city]);
}
export const listing = async (category,id) => (await query('SELECT * FROM listings WHERE id=? AND category=? AND archived=0',[id,category]))[0];
export const cities = () => query('SELECT DISTINCT city FROM venues ORDER BY city LIMIT 200');
export const venue = async id => (await query('SELECT * FROM venues WHERE id=?',[id]))[0];
export const schedules = id => query(`SELECT s.id,s.starts_at,s.ends_at,s.base_price,h.name AS hall,v.name AS venue,v.city
  FROM schedules s JOIN listings l ON l.id=s.listing_id JOIN halls h ON h.id=s.hall_id
  JOIN venues v ON v.id=h.venue_id WHERE l.archived=0 AND s.listing_id=? AND s.starts_at>UTC_TIMESTAMP(3)
  ORDER BY s.starts_at LIMIT 100`,[id]);
export const seats = id => query(`SELECT i.seat_id AS id,i.price,s.row_label,s.seat_number,
  CASE WHEN i.booking_id IS NOT NULL THEN 'booked'
  WHEN r.status='active' AND r.expires_at>UTC_TIMESTAMP(3) THEN 'locked' ELSE 'available' END AS status
  FROM inventory i JOIN seats s ON s.id=i.seat_id LEFT JOIN reservations r ON r.id=i.reservation_id
  WHERE i.schedule_id=? ORDER BY s.row_label,s.seat_number`,[id]);
