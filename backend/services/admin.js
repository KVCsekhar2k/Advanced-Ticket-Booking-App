import * as repo from '../repositories/admin.js';
import { HttpError, requireFound } from './errors.js';

export function mutate(actor,action,data,operation) {
  return repo.mutate(actor,action,data,async q => {
    const result = await operation(q,data,actor);
    if (result?.affectedRows === 0) requireFound(null);
    return {ok:true,id:result?.insertId || (typeof result === 'number' ? result : data.id)};
  });
}
function showDates(data) {
  const start = new Date(data.startsAt);
  const end = new Date(data.endsAt ?? start.getTime()+7200000);
  if (start.getTime() <= Date.now()) throw new HttpError(400,'Choose a future start time');
  if (end <= start) throw new HttpError(400,'End time must be after the start');
  const sql = date => date.toISOString().slice(0,23).replace('T',' ');
  return {...data,startsAt:sql(start),endsAt:sql(end)};
}
export const schedule = (q,data) => repo.createSchedule(q,showDates(data));
export const reschedule = (q,data) => repo.updateSchedule(q,showDates(data));
export function userStatus(q,data,actor) {
  if (data.id === actor) throw new HttpError(400,'You cannot disable your own account');
  return repo.updateCustomerStatus(q,data);
}
