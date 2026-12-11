import { createServer } from 'node:http';
import { randomUUID, timingSafeEqual } from 'node:crypto';
import express from 'express';
import helmet from 'helmet';
import { createClient } from 'redis';
import { Server } from 'socket.io';
import { createAdapter } from '@socket.io/redis-adapter';
import { Counter, collectDefaultMetrics, register } from 'prom-client';
import { config } from './config.js';
import { db, query } from './repositories/db.js';
import { expiring } from './repositories/booking.js';
import { release } from './services/booking.js';
import { reconcile } from './services/payments.js';
import { findSession } from './services/auth.js';
import { realtime } from './controllers/api.js';
import { api } from './routes/api.js';
import { adminRoutes } from './routes/admin.js';
import { errors, limit, readToken, sameOrigin } from './middleware/http.js';

const redis = createClient({url:config.REDIS_URL,disableOfflineQueue:true,socket:{connectTimeout:5000}});
const subscriber = redis.duplicate();
for (const client of [redis,subscriber]) client.on('error',error => console.error('Redis',error.code ?? error.name));
await Promise.all([redis.connect(),subscriber.connect(),query('SELECT 1')]);

const app = express();
app.set('trust proxy',config.TRUST_PROXY);
app.disable('x-powered-by');
const server = createServer(app);
const io = new Server(server,{
  transports:['websocket'], adapter:createAdapter(redis,subscriber),
  maxHttpBufferSize:4096, allowRequest:(req,cb) => cb(null,req.headers.origin === config.PUBLIC_ORIGIN)
});
const events = realtime(io);
io.use(async (socket,next) => {
  try {
    const token = readToken(socket.request.headers.cookie);
    if (token) socket.data.user = await findSession(token);
    next();
  } catch {
    next(new Error('Session lookup failed'));
  }
});
io.on('connection', socket => {
  if (socket.data.user) socket.join('user:'+socket.data.user.id);
  let room;
  socket.on('schedule:join', async (id, acknowledge) => {
    if (!Number.isSafeInteger(id) || id <= 0 || id > 2147483647) return;
    if (room) await socket.leave(room);
    room = 'schedule:'+id;
    await socket.join(room);
    if (typeof acknowledge === 'function') acknowledge();
  });
  socket.on('schedule:leave', () => {
    if (room) socket.leave(room);
    room = undefined;
  });
});
const requests = new Counter({name:'seatbooking_http_requests_total',help:'Completed HTTP requests',labelNames:['method','status']});
collectDefaultMetrics();
app.use(helmet(),(req,res,next) => {
  req.id = randomUUID();
  res.set({'x-request-id':req.id,'cache-control':'no-store'});
  const start = performance.now();
  res.on('finish',() => {
    requests.inc({method:req.method,status:res.statusCode});
    if (config.NODE_ENV !== 'test') console.log(JSON.stringify({requestId:req.id,method:req.method,status:res.statusCode,ms:Math.round(performance.now()-start)}));
  });
  next();
});
const health = async (_req,res) => {
  const checks = await Promise.allSettled([query('SELECT 1'),redis.ping()]);
  const ok = checks.every(check => check.status === 'fulfilled') && subscriber.isReady;
  res.status(ok ? 200 : 503).json({ok,mysql:checks[0].status === 'fulfilled',redis:checks[1].status === 'fulfilled' && subscriber.isReady});
};
app.get('/health/live',(_req,res) => res.json({ok:true}));
app.get('/health/ready',health);
app.get('/metrics',async (req,res) => {
  const secret = config.METRICS_TOKEN;
  const header = Buffer.from(req.get('authorization') ?? '');
  const expected = Buffer.from('Bearer '+secret);
  if (!secret || header.length !== expected.length || !timingSafeEqual(header,expected)) return res.sendStatus(404);
  res.set('Content-Type',register.contentType).send(await register.metrics());
});
app.post('/api/payments/webhook',express.raw({type:'application/json',limit:'128kb'}),events.webhook);
app.use('/api',limit(redis,'api',180),sameOrigin,express.json({limit:'64kb'}));
app.use('/api/admin',adminRoutes(health));
app.use('/api',api(redis,events));
app.use((_req,res) => res.status(404).json({error:'Endpoint not found'}));
app.use(errors);

let sweeping = false;
const timer = setInterval(async () => {
  if (sweeping) return;
  sweeping = true;
  try {
    for (const row of await expiring()) {
      const expired = await release(row);
      if (expired) events.expired(expired);
    }
    await query('DELETE FROM sessions WHERE expires_at <= UTC_TIMESTAMP(3) LIMIT 100');
  } catch (error) {
    console.error('Reservation sweep',error.code ?? error.name);
  } finally {
    sweeping = false;
  }
}, 3000);
server.listen(config.API_PORT,'127.0.0.1',() => console.log('SeatBooking API on port '+config.API_PORT));
const paymentTimer = setInterval(async () => {
  try {
    // A lease avoids redundant provider calls across replicas. Settlement is independently idempotent.
    if (await redis.set('jobs:reconcile', 'active', {NX:true, EX:120})) await reconcile(events.settled);
  } catch (error) {
    console.error('Reconciliation job',error.code ?? error.name);
  }
},30000);
let stopping = false;
async function stop() {
  if (stopping) return;
  stopping = true;
  clearInterval(timer);
  clearInterval(paymentTimer);
  const deadline = setTimeout(() => process.exit(1),10000);
  deadline.unref();
  await io.close();
  await Promise.allSettled([db.end(),redis.close(),subscriber.close()]);
}
process.on('SIGTERM',stop);
process.on('SIGINT',stop);
