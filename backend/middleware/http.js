import { findSession } from '../services/auth.js';
import { HttpError } from '../services/errors.js';
import { config } from '../config.js';

export function readToken(header = '') {
  return /(?:^|;\s*)seatbooking=([a-f0-9]{64})(?:;|$)/.exec(header)?.[1];
}
export const cookie = {httpOnly:true,secure:new URL(config.PUBLIC_ORIGIN).protocol === 'https:',sameSite:'lax',path:'/'};
export async function auth(req,_res,next) {
  req.token = readToken(req.headers.cookie);
  req.user = await findSession(req.token);
  if (!req.user) throw new HttpError(401,'Sign in to continue');
  next();
}
export function admin(req,_res,next) {
  if (req.user.role !== 'admin') throw new HttpError(403,'Administrator access required');
  next();
}
export function sameOrigin(req,_res,next) {
  if (['POST','PATCH','DELETE'].includes(req.method) && req.get('origin') !== config.PUBLIC_ORIGIN)
    throw new HttpError(403,'Request origin is not allowed');
  next();
}
export const validate = (schema,source = 'body') => (req,_res,next) => {
  const result = schema.safeParse(req[source]);
  if (!result.success) throw new HttpError(400,result.error.issues.map(i => i.path.join('.') + ' ' + i.message).join('; '));
  req.input ??= {};
  req.input[source] = result.data;
  next();
};
const rateScript = `local count=redis.call('INCR',KEYS[1]); if count == 1 then redis.call('EXPIRE',KEYS[1],ARGV[1]); end; return count`;
export const limit = (redis,group,maximum) => {
  let minute = 0;
  let reads = 0;
  return async (req,res,next) => {
    let count;
    try {
      count = await redis.eval(rateScript,{keys:[`rate:${group}:${req.ip}`],arguments:['60']});
    } catch {
      if (req.method !== 'GET' || group !== 'api') throw new HttpError(503,'Please try again shortly');
      const now = Math.floor(Date.now()/60000);
      if (now !== minute) {
        minute = now;
        reads = 0;
      }
      count = ++reads > 60 ? maximum+1 : reads;
    }
    if (count > maximum) {
      res.set('Retry-After','60');
      throw new HttpError(429,'Too many requests. Try again in a minute.');
    }
    next();
  };
};
export function errors(error,req,res,next) {
  if (res.headersSent) return next(error);
  const status = error instanceof HttpError ? error.status :
    ['ER_DUP_ENTRY','ER_NO_REFERENCED_ROW_2'].includes(error.code) ? 409 :
    [400,413].includes(error.status) ? error.status : 500;
  if (status === 500) console.error(JSON.stringify({requestId:req.id,error:error.code ?? error.name}));
  res.status(status).json({error:status === 500 ? 'Unexpected server error' :
    status === 409 && !(error instanceof HttpError) ? 'Conflicting record or missing reference' : error.message,requestId:req.id});
}
