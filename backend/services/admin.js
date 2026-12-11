import * as repo from '../repositories/admin.js';
import { HttpError, requireFound } from './errors.js';

export function mutate(actor,action,data,operation) {
  return repo.mutate(actor,action,data,async q => {
    const result = await operation(q,data,actor);
    if (result?.affectedRows === 0) requireFound(null);
    return {ok:true,id:result?.insertId || (typeof result === 'number' ? result : data.id)};
  });
}
export function schedule(q,data) {
  const date = new Date(data.startsAt);
  if (date.getTime() <= Date.now()) throw new HttpError(400,'Choose a future start time');
  return repo.createSchedule(q,{...data,startsAt:date.toISOString().slice(0,23).replace('T',' ')});
}
export function userStatus(q,data,actor) {
  if (data.id === actor) throw new HttpError(400,'You cannot disable your own account');
  return repo.updateCustomerStatus(q,data);
}
