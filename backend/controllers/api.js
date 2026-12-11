import QRCode from 'qrcode';
import * as account from '../repositories/accounts.js';
import * as auth from '../services/auth.js';
import * as catalog from '../repositories/catalog.js';
import * as repo from '../repositories/booking.js';
import * as booking from '../services/booking.js';
import * as payments from '../services/payments.js';
import { requireFound, HttpError } from '../services/errors.js';
import { adjacentSeats } from '../services/adjacent.js';
import { config } from '../config.js';
import { cookie } from '../middleware/http.js';

export const send = fn => async (req,res) => res.json(await fn(req));
const setSession = (res, token) => res.cookie('seatbooking',token,{...cookie,maxAge:config.SESSION_HOURS*3600000});
export async function register(req,res) {
  const id = await auth.register(req.input.body);
  setSession(res,await auth.issueSession(id));
  res.status(201).json(await account.profile(id));
}
export async function login(req,res) {
  const {email,password} = req.input.body;
  setSession(res,await auth.login(email,password));
  res.json({ok:true});
}
export async function refresh(req,res) {
  await auth.revoke(req.token);
  setSession(res,await auth.issueSession(req.user.id));
  res.json({ok:true});
}
export async function logout(req,res) {
  await auth.revoke(req.token);
  res.clearCookie('seatbooking',cookie).json({ok:true});
}
export const profile = send(req => account.profile(req.user.id));
export const updateProfile = send(async req => {
  await account.updateName(req.user.id,req.input.body.name);
  return account.profile(req.user.id);
});
export const cities = send(catalog.cities);
export const list = (redis,category) => send(async req => {
  const filters = {...req.input.query,category};
  const key = 'catalog:' + JSON.stringify(filters);
  const cached = await redis.get(key).catch(() => null);
  if (cached) return JSON.parse(cached);
  const rows = await catalog.listings(filters);
  await redis.set(key,JSON.stringify(rows),{EX:20}).catch(() => {});
  return rows;
});
export const detail = category => send(async req => requireFound(await catalog.listing(category,req.input.params.id)));
export const venue = send(async req => requireFound(await catalog.venue(req.input.params.id)));
export const schedules = send(req => catalog.schedules(req.input.params.id));
export const seats = send(req => catalog.seats(req.input.params.id));
export const adjacent = send(async req => adjacentSeats(await catalog.seats(req.input.params.id),req.input.query.count));
export const held = send(async req => {
  const row = requireFound(await repo.reservation(req.user.id,req.input.params.id));
  return {...row,seats:await repo.reservationSeats(row.id)};
});
export const notifications = send(req => repo.notifications(req.user.id));
export const bookings = send(req => repo.bookings(req.user.id,req.input.query.offset));
export const detailBooking = send(async req => {
  const row = requireFound(await repo.booking(req.user.id,req.input.params.id));
  return {...row,seats:await repo.bookingSeats(row.id)};
});
export const ticket = send(async req => {
  const row = requireFound(await repo.booking(req.user.id,req.input.params.id));
  if (row.cancelled_at) throw new HttpError(409,'This ticket was cancelled');
  return {bookingId:row.id,token:row.ticket_token,title:row.title,venue:row.venue,starts_at:row.starts_at,seats:await repo.bookingSeats(row.id),
    qr:await QRCode.toDataURL(row.ticket_token)};
});
export const wallet = send(req => repo.wallet(req.user.id));
export const ledger = send(req => repo.ledger(req.user.id,req.input.query.offset));
export const ledgerItem = send(async req => requireFound(await repo.ledgerItem(req.user.id,req.input.params.id)));
export const order = send(req => payments.createOrder(req.user.id,req.input.body));

export function realtime(io) {
  const seatEvent = (row,event) => io.to('schedule:'+row.schedule_id).emit(event,{scheduleId:row.schedule_id});
  const privateEvent = (user,event,data = {}) => io.to('user:'+user).emit(event,data);
  const confirmed = row => {
    seatEvent(row,'seats:booked');
    privateEvent(row.user_id,'booking:confirmed',{id:row.id});
    privateEvent(row.user_id,'notification:new');
  };
  const settled = result => {
    if (result?.booking) confirmed(result.booking);
    if (result?.status === 'credited') {
      privateEvent(result.userId,'wallet:updated');
      privateEvent(result.userId,'notification:new');
    }
  };
  return {
    settled,
    reserve:send(async req => {
      const row = await booking.reserve(req.user.id,req.input.body);
      seatEvent(row,'seats:locked');
      return row;
    }),
    release:send(async req => {
      const row = requireFound(await repo.reservation(req.user.id,req.input.params.id));
      const released = await booking.release(row,req.user.id);
      if (released) seatEvent(released,'seats:released');
      return {ok:true};
    }),
    walletPay:send(async req => {
      const row = await booking.walletPay(req.user.id,req.input.body.reservationId);
      confirmed(row);
      privateEvent(req.user.id,'wallet:updated');
      return row;
    }),
    cancel:send(async req => {
      const row = await booking.cancel(req.user.id,req.input.params.id);
      seatEvent(row,'seats:released');
      privateEvent(req.user.id,'wallet:updated');
      privateEvent(req.user.id,'notification:new');
      return row;
    }),
    verify:send(async req => {
      const result = await payments.verify(req.user.id,req.input.body);
      settled(result);
      return result;
    }),
    webhook:send(async req => {
      settled(await payments.webhook(req.body,req.get('x-razorpay-signature')));
      return {ok:true};
    }),
    expired(row) {
      seatEvent(row,'seats:released');
      privateEvent(row.user_id,'reservation:expired',{id:row.id});
    }
  };
}
