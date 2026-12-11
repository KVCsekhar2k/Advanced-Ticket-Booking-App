import express, { Router } from 'express';
import { z } from 'zod';
import * as c from '../controllers/admin.js';
import { admin, auth, validate } from '../middleware/http.js';
import { id, offset, paramsId } from './api.js';

const label = z.string().trim().min(1).max(100);
const listing = z.object({
  title:z.string().trim().min(1).max(180), description:z.string().trim().min(1).max(10000),
  imageUrl:z.union([z.literal(''),z.string().regex(/^\/api\/posters\/[a-f0-9]{64}$/),z.url({protocol:/^https$/}).max(1000)]).default('')
});
const timing = z.object({startsAt:z.iso.datetime(),endsAt:z.iso.datetime().optional(),price:id.max(1000000),seatCount:id.max(10000).optional()});
export function adminRoutes(health,events) {
  const r = Router();
  r.use(auth,admin);
  r.post('/posters',express.raw({type:['image/jpeg','image/png','image/webp'],limit:'2mb'}),c.posterUpload);
  r.get('/show-options',c.showOptions);
  r.get('/dashboard',c.dashboard);
  r.get('/reports',c.reports);
  r.get('/reports/occupancy',c.occupancy);
  r.get('/health',health);
  r.get('/settings',c.settings);
  r.patch('/settings',validate(z.object({
    cancellationMinutes:z.number().int().min(0).max(10080).optional(),
    holdSeconds:z.union([z.literal(0),z.number().int().min(30).max(900)]).optional(),
    maxSeats:z.number().int().min(1).max(8).optional()
  }).refine(data => Object.keys(data).length > 0,'Provide at least one setting')),c.setSettings);
  for (const type of ['movies','events','concerts']) {
    r.get('/'+type,offset,c.catalog(type));
    r.post('/'+type,validate(listing),c.createListing(type));
    r.patch('/'+type+'/:id',paramsId,validate(listing.extend({archived:z.boolean()}).partial()),c.editListing(type));
    r.delete('/'+type+'/:id',paramsId,c.archiveListing(type));
  }
  for (const type of ['venues','halls','schedules','reservations','bookings','payments','wallet-transactions','users','audit-logs'])
    r.get('/'+type,offset,c.list(type));
  r.post('/venues',validate(z.object({name:label,city:label,address:z.string().trim().min(1).max(250)})),c.createVenue);
  r.post('/halls',validate(z.object({venueId:id,name:label})),c.createHall);
  r.post('/halls/:id/seats',paramsId,validate(z.object({row:z.string().regex(/^[A-Z0-9]{1,6}$/),count:id.max(100),first:id.max(500).default(1)})),c.createSeats);
  r.post('/schedules',validate(timing.extend({listingId:id,hallId:id})),c.createSchedule);
  r.patch('/schedules/:id',paramsId,validate(timing),c.editSchedule(events));
  r.patch('/users/:id/status',paramsId,validate(z.object({active:z.boolean()})),c.userStatus);
  r.post('/tickets/validate',validate(z.object({token:z.uuid()})),c.validateTicket);
  return r;
}
