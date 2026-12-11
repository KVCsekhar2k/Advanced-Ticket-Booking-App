import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';

const base = new URL(process.env.TEST_API_URL ?? 'http://localhost:3000');
const samples = Array.from({length:120},(_,index) => index);
const times = [];
let unexpected = 0;
for (let offset = 0; offset < samples.length; offset += 12) {
  await Promise.all(samples.slice(offset,offset+12).map(async () => {
    const start = performance.now();
    const response = await fetch(new URL('/api/search',base),{signal:AbortSignal.timeout(3000)});
    await response.text();
    if (!response.ok) unexpected++;
    times.push(performance.now()-start);
  }));
}
times.sort((a,b) => a-b);
console.log(JSON.stringify({requests:times.length,concurrency:12,p95Ms:Math.round(times[Math.ceil(times.length*.95)-1]),unexpected}));
assert.equal(unexpected,0);
