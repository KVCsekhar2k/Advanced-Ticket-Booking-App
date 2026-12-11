import { send } from './api.js';
import * as repo from '../repositories/admin.js';
import * as admin from '../services/admin.js';
import { uploadPoster } from '../services/posters.js';
import { requireFound } from '../services/errors.js';

export const list = table => send(req => repo.list(table,req.input.query.offset));
export const catalog = category => send(req => repo.listings(category,req.input.query.offset));
export const dashboard = send(repo.dashboard);
export const reports = send(repo.reports);
export const occupancy = send(repo.occupancy);
export const settings = send(repo.settings);

const update = (action,operation) => send(req => admin.mutate(req.user.id,action,{
  ...req.input.body,id:req.input.params?.id
},operation));
export const createListing = category => update('listing.create',(q,data) => repo.insertListing(q,category,data));
export const editListing = category => update('listing.update',(q,data) => repo.patchListing(q,category,data));
export const archiveListing = category => update('listing.archive',(q,data) => repo.patchListing(q,category,{...data,archived:true}));
export const createVenue = update('venue.create',repo.insertVenue);
export const createHall = update('hall.create',repo.insertHall);
export const createSeats = update('seats.create',repo.insertSeats);
export const createSchedule = update('schedule.create',admin.schedule);
export const userStatus = update('user.status',admin.userStatus);
export const setSettings = update('settings.update',repo.updateSettings);
export const validateTicket = send(async req =>
  requireFound(await repo.ticketByToken(req.input.body.token),'Ticket not found'));

export const posterUpload = send(req => uploadPoster(req.body));
export const showOptions = send(repo.showOptions);
export const editSchedule = events => send(async req => {
  const id = req.input.params.id;
  const result = await admin.mutate(req.user.id,'schedule.update',{...req.input.body,id},admin.reschedule);
  events.inventoryChanged(id);
  return result;
});
