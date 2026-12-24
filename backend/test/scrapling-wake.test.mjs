import {test} from 'node:test';
import assert from 'node:assert/strict';
import {wakeScrapling,resetScraplingWake} from '../src/scrapling.js';

// The fallback service sleeps after a quiet spell and takes 12 s or more to start, while a page read gives it about 6 s.
// On 22 to 24 Dec 2026 eight company lists called it 24 times and none was answered in time.
const env={SCRAPLING_SERVICE_URL:'https://scrapling.example/api/scrapling',SCRAPLING_SERVICE_TOKEN:'secret'};
const withFetch=async(handler,run)=>{const original=globalThis.fetch;globalThis.fetch=handler;try{return await run();}finally{globalThis.fetch=original;}};

test('research wakes the fallback service at its health address, without the service token',async()=>{
  resetScraplingWake();const calls=[];
  await withFetch(async(url,init)=>{calls.push({url:String(url),init});return new Response('{"status":"ok"}');},()=>wakeScrapling(env,{now:1_000_000}));
  assert.equal(calls.length,1);
  assert.equal(calls[0].url,'https://scrapling.example/health');
  assert.equal(calls[0].init.method,'GET');
  assert.equal(calls[0].init.headers.Authorization,undefined);
});

test('the service is woken at most once in five minutes',async()=>{
  resetScraplingWake();let calls=0;
  await withFetch(async()=>{calls++;return new Response('{}');},async()=>{
    await wakeScrapling(env,{now:1_000_000});
    assert.equal(wakeScrapling(env,{now:1_000_000+299_000}),null);
    await wakeScrapling(env,{now:1_000_000+301_000});
  });
  assert.equal(calls,2);
});

test('a service that is not set up is never called, and a failing wake changes nothing',async()=>{
  resetScraplingWake();let calls=0;
  await withFetch(async()=>{calls++;throw new Error('connection refused');},async()=>{
    assert.equal(wakeScrapling({},{now:1_000_000}),null);
    assert.equal(wakeScrapling({SCRAPLING_SERVICE_URL:'http://insecure.example/api'},{now:1_000_000}),null);
    await wakeScrapling(env,{now:1_000_000});
  });
  assert.equal(calls,1);
});
