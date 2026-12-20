import assert from 'node:assert/strict';
import {prove} from './proof.mjs';
const origin='https://leadintel-scout-acceptance.edgars-7e7.workers.dev';
const {SCOUT_ACCEPTANCE_EDGE:edge,SCOUT_ACCEPTANCE_SESSION:seat,SCOUT_ACCEPTANCE_SHA:sha}=process.env;
for(const value of [edge,seat])assert.match(value||'',/^[0-9a-f]{64}$/,'Use distinct generated secrets from the local deployment environment.');
assert.notEqual(edge,seat);
assert.match(sha||'',/^[0-9a-f]{40}$/);
const lockedFetch=req=>{
 assert.equal(new URL(req.url).origin,origin);
 return fetch(req,{redirect:'error',signal:AbortSignal.timeout(35000)});
};
const result=await prove({fetch:lockedFetch,origin,edge,seat,sha,mode:'scout_first'});
console.log(JSON.stringify({...result,environment:'protected Cloudflare acceptance'}));
