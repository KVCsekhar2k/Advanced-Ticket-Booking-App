import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { once } from 'node:events';
import { test } from 'node:test';
import { io } from 'socket.io-client';

const origin = process.env.PUBLIC_ORIGIN ?? 'http://localhost:3000';
const apiRoot = process.env.TEST_API_URL ?? origin;
const peers = (process.env.TEST_API_PEERS ?? apiRoot).split(',');
const enabled = process.env.RUN_INTEGRATION === '1';
function client(base = apiRoot) {
  let cookie;
  return async (path,method = 'GET',body,expected = 200) => {
    const raw = Buffer.isBuffer(body);
    const response = await fetch(base+'/api'+path,{
      method,headers:{origin,...(cookie ? {cookie} : {}),...(body ? {'content-type':raw ? 'image/jpeg' : 'application/json'} : {})},
      body:raw ? body : body ? JSON.stringify(body) : undefined,signal:AbortSignal.timeout(10000)
    });
    const payload = await response.json();
    if (response.headers.get('set-cookie')) cookie = response.headers.get('set-cookie').split(';')[0];
    if (expected !== null) assert.equal(response.status,expected,JSON.stringify(payload));
    return {status:response.status,payload};
  };
}

test('reservations, realtime, payments, refunds and admin authorization',{skip:!enabled,timeout:45000},async () => {
  const {db,query} = await import('../backend/repositories/db.js');
  const {createAccount} = await import('../backend/repositories/accounts.js');
  const {hashPassword} = await import('../backend/services/auth.js');
  const suffix = randomUUID().slice(0,8);
  const password = 'isolated-test-password-'+suffix;
  const staffEmail = 'admin-'+suffix+'@example.com';
  const admin = client();
  const a = client(peers[0]);
  const b = client(peers[1] ?? peers[0]);
  const socket = io(peers[1] ?? peers[0],{transports:['websocket'],extraHeaders:{origin},autoConnect:false});
  const socketTimer = () => AbortSignal.timeout(8000);
  try {
    await createAccount({name:'Test staff',email:staffEmail,passwordHash:await hashPassword(password),role:'admin'});
    await admin('/auth/login','POST',{email:staffEmail,password});
    await a('/auth/register','POST',{name:'Customer A',email:'a-'+suffix+'@example.com',password},201);
    await b('/auth/register','POST',{name:'Customer B',email:'b-'+suffix+'@example.com',password},201);
    await a('/admin/dashboard','GET',null,403);
    const venue = (await admin('/admin/venues','POST',{name:'Venue '+suffix,city:'Hyderabad',address:'Test street'})).payload.id;
    const hall = (await admin('/admin/halls','POST',{name:'Hall 1',venueId:venue})).payload.id;
    await admin('/admin/halls/'+hall+'/seats','POST',{row:'A',count:5});
    const image = await readFile(new URL('../customer/public/images/movies.jpg',import.meta.url));
    await a('/admin/posters','POST',image,403);
    await admin('/admin/posters','POST',Buffer.from('not a poster'),422);
    const {payload:{url:imageUrl}} = await admin('/admin/posters','POST',image);
    const poster = await fetch(apiRoot+imageUrl);
    assert.equal(poster.status,200);
    assert.equal(poster.headers.get('content-type'),'image/webp');
    assert.ok((await poster.arrayBuffer()).byteLength > 0);
    const listing = (await admin('/admin/movies','POST',{title:'Movie '+suffix,description:'Test listing',imageUrl})).payload.id;
    assert.equal((await a('/movies/'+listing)).payload.image_url,imageUrl);
    await admin('/admin/movies/'+listing,'PATCH',{title:'Edited Movie '+suffix});
    const times = {startsAt:new Date(Date.now()+86400000).toISOString(),endsAt:new Date(Date.now()+93600000).toISOString()};
    const show = (await admin('/admin/schedules','POST',{listingId:listing,hallId:hall,...times,price:40000,seatCount:4})).payload.id;
    await admin('/admin/schedules','POST',{listingId:listing,hallId:hall,...times,price:50000},409);
    assert.equal((await a('/schedules/'+show+'/seats')).payload.length,4);
    await admin('/admin/schedules/'+show,'PATCH',{...times,price:50000,seatCount:5});
    assert.equal((await a('/search?search=Edited+Movie+'+suffix+'&city=Hyderabad')).payload[0].id,listing);
    const seats = (await a('/schedules/'+show+'/adjacent?count=5')).payload;
    assert.equal(seats.length,5);
    assert.equal(seats[0].price,50000);
    const connected = once(socket,'connect',{signal:socketTimer()});
    socket.connect();
    await connected;
    await new Promise((resolve,reject) => socket.timeout(5000).emit('schedule:join',show,error => error ? reject(error) : resolve()));
    const broadcast = once(socket,'seats:locked',{signal:socketTimer()});
    const contest = await Promise.all([a,b].map(request => request('/reservations','POST',{scheduleId:show,seatIds:[seats[0].id]},null)));
    assert.deepEqual(contest.map(result => result.status).sort(),[200,409]);
    assert.equal((await broadcast)[0].scheduleId,show);
    const index = contest.findIndex(result => result.status === 200);
    const winner = [a,b][index];
    const loser = [b,a][index];
    const hold = contest[index].payload;
    await loser('/reservations/'+hold.id,'GET',null,404);
    await winner('/bookings/wallet-payment','POST',{reservationId:hold.id},409);

    await admin('/admin/schedules/'+show,'PATCH',{...times,price:10000},409);
    const topup = {amount:70000,requestId:randomUUID()};
    await Promise.all([1,2].map(() => winner('/wallet/topups','POST',topup)));
    assert.equal((await winner('/wallet')).payload.balance,70000);

    const secondHold = (await winner('/reservations','POST',{scheduleId:show,seatIds:[seats[1].id]})).payload;
    const debits = await Promise.all([hold,secondHold].map(row => winner('/bookings/wallet-payment','POST',{reservationId:row.id},null)));
    assert.deepEqual(debits.map(result => result.status).sort(),[200,409]);
    const booking = debits.find(result => result.status === 200).payload;
    const retried = await winner('/bookings/wallet-payment','POST',{reservationId:booking.id === debits[0].payload.id ? hold.id : secondHold.id});
    assert.equal(retried.payload.id,booking.id);
    assert.equal((await winner('/wallet')).payload.balance,20000);
    const ticket = (await winner('/bookings/'+booking.id+'/ticket')).payload;
    assert.match(ticket.qr,/^data:image\/png/);
    assert.equal((await admin('/admin/tickets/validate','POST',{token:ticket.token})).payload.id,booking.id);
    await Promise.all([1,2].map(() => winner('/bookings/'+booking.id+'/cancel','POST')));
    assert.equal((await winner('/wallet')).payload.balance,70000);
    assert.equal((await winner('/wallet/transactions')).payload.length,3);
    await winner('/bookings/'+booking.id+'/ticket','GET',null,409);
    const expiring = (await winner('/reservations','POST',{scheduleId:show,seatIds:[seats[4].id]})).payload;
    await query('UPDATE reservations SET expires_at=UTC_TIMESTAMP(3)-INTERVAL 1 SECOND WHERE id=?',[expiring.id]);
    await winner('/bookings/demo-payment','POST',{reservationId:expiring.id},409);
    assert.equal((await winner('/wallet')).payload.balance,70000);
    const direct = (await winner('/reservations','POST',{scheduleId:show,seatIds:[seats[3].id]})).payload;
    const demo = await winner('/bookings/demo-payment','POST',{reservationId:direct.id});
    const retry = await winner('/bookings/demo-payment','POST',{reservationId:direct.id});
    assert.equal(demo.payload.id,retry.payload.id);
    assert.equal((await winner('/wallet')).payload.balance,70000);
    const released = (await loser('/reservations','POST',{scheduleId:show,seatIds:[seats[4].id]})).payload;
    assert.notEqual(released.id,expiring.id);
    await loser('/reservations/'+released.id,'DELETE');
    const invalidOrigin = await fetch(apiRoot+'/api/auth/login',{method:'POST',headers:{origin:'https://foreign.example'}});
    assert.equal(invalidOrigin.status,403);
    assert.equal((await admin('/admin/reports/occupancy')).payload.find(row => row.id === show).capacity,5);
    assert.ok((await winner('/users/notifications')).payload.some(row => row.title === 'Booking confirmed'));
    await admin('/admin/settings','PATCH',{maxSeats:1});
    try {
      await winner('/reservations','POST',{scheduleId:show,seatIds:[seats[2].id,seats[4].id]},400);
    } finally {
      await admin('/admin/settings','PATCH',{maxSeats:8});
    }
    await admin('/admin/movies/'+listing,'DELETE');
    await a('/movies/'+listing,'GET',null,404);
  } finally {
    socket.disconnect();
    await db.end();
  }
});
