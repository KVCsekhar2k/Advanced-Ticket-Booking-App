import { Router } from 'express';
import { z } from 'zod';
import { poster } from '../repositories/posters.js';
import { requireFound } from '../services/errors.js';
import * as c from '../controllers/api.js';
import { auth, limit, validate } from '../middleware/http.js';

export const id = z.coerce.number().int().positive().max(2147483647);
export const paramsId = validate(z.object({id}),'params');
const uuid = validate(z.object({id:z.uuid()}),'params');
const email = z.email().max(254).transform(value => value.toLowerCase());
const password = z.string().min(12).max(120);
const name = z.string().trim().min(1).max(100);
export const offset = validate(z.object({offset:z.coerce.number().int().min(0).max(100000).default(0)}),'query');
const filters = validate(z.object({search:z.string().trim().max(150).default(''),city:z.string().max(100).default(''),before:id.optional()}),'query');
const reservationId = z.object({reservationId:z.uuid()});
const amount = z.number().int().min(100).max(1000000);
export function api(redis,events) {
  const r = Router();
  const authLimit = limit(redis,'auth',15);
  r.post('/auth/register',authLimit,validate(z.object({email,password,name})),c.register);
  r.post('/auth/login',authLimit,validate(z.object({email,password:z.string().min(1).max(120)})),c.login);
  r.post('/auth/refresh',authLimit,auth,c.refresh);
  r.post('/auth/logout',auth,c.logout);
  r.get('/users/profile',auth,c.profile);
  r.get('/users/notifications',auth,c.notifications);
  r.patch('/users/profile',auth,validate(z.object({name})),c.updateProfile);
  r.get('/posters/:id',validate(z.object({id:z.string().regex(/^[a-f0-9]{64}$/)}),'params'),async (req,res) => {
    const row = requireFound(await poster(req.input.params.id),'Poster not found');
    res.set('Cache-Control','public, max-age=31536000, immutable').type(row.mime).send(row.content);
  });
  r.get('/cities',c.cities);
  r.get('/search',filters,c.list(''));
  for (const type of ['movies','events','concerts']) {
    r.get('/'+type,filters,c.list(type));
    r.get('/'+type+'/:id',paramsId,c.detail(type));
  }
  r.get('/venues/:id',paramsId,c.venue);
  r.get('/listings/:id/schedules',paramsId,c.schedules);
  r.get('/schedules/:id/seats',paramsId,c.seats);
  r.get('/schedules/:id/adjacent',paramsId,validate(z.object({count:id.max(8)}),'query'),c.adjacent);
  r.post('/reservations',auth,validate(z.object({scheduleId:id,seatIds:z.array(id).min(1).max(8).refine(ids => new Set(ids).size === ids.length,'Duplicate seats')})),events.reserve);
  r.get('/reservations/:id',auth,uuid,c.held);
  r.delete('/reservations/:id',auth,uuid,events.release);
  r.post('/bookings/wallet-payment',auth,validate(reservationId),events.walletPay);
  r.get('/bookings',auth,offset,c.bookings);
  r.get('/bookings/:id',auth,uuid,c.detailBooking);
  r.get('/bookings/:id/ticket',auth,uuid,c.ticket);
  r.post('/bookings/:id/cancel',auth,uuid,events.cancel);
  r.get('/wallet',auth,c.wallet);
  r.get('/wallet/transactions',auth,offset,c.ledger);
  r.get('/wallet/transactions/:id',auth,paramsId,c.ledgerItem);
  r.post('/wallet/topups',auth,limit(redis,'demo-payments',15),validate(z.object({amount,requestId:z.uuid()})),events.topup);
  r.post('/bookings/demo-payment',auth,limit(redis,'demo-payments',15),validate(reservationId),events.demoPay);
  return r;
}
