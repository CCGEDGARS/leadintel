import fs from 'node:fs/promises';
import {dirname} from 'node:path';
import {createRequire} from 'node:module';
import {randomBytes,createHash} from 'node:crypto';
import {Miniflare,convertV4MiniflareOptions} from 'miniflare';
import assert from 'node:assert/strict';
import {prove} from './proof.mjs';
const require=createRequire(import.meta.url);
const {unstable_splitSqlQuery:split}=require('wrangler');
const path=process.argv[2],sha=process.argv[3];
assert.match(sha||'',/^[0-9a-f]{40}$/);
const hex=()=>randomBytes(32).toString('hex'),hash=x=>createHash('sha256').update(x).digest('hex');
const migrationDir=new URL('../migrations/',import.meta.url);
const migrations=(await fs.readdir(migrationDir)).filter(x=>x.endsWith('.sql')).sort();
for(const mode of ['ordinary','scout_first']){
 const edge=hex(),seat=hex();let outbound=0;
 const mf=new Miniflare(convertV4MiniflareOptions({workers:[{name:'scout-acceptance',modules:true,modulesRoot:dirname(path),scriptPath:path,compatibilityDate:'2026-07-20',d1Databases:{FIXTURE_DB:'scout-fixture-only'},
  bindings:{ACCEPTANCE_EDGE_SHA256:hash(edge),ACCEPTANCE_SESSION_SHA256:hash(seat),ACCEPTANCE_SOURCE_SHA:sha,ACCEPTANCE_MODE:mode},
  outboundService:async()=>{outbound++;return new Response('Outbound disabled',{status:599});}}],cf:false,telemetry:{enabled:false}}));
 try{
  const db=await mf.getD1Database('FIXTURE_DB');
  for(const name of migrations){
   const raw=(await fs.readFile(new URL(name,migrationDir),'utf8')).replace(/^PRAGMA foreign_keys\s*=\s*(?:on|off);\s*$/gim,'');
   const parts=split(raw);
   if(parts.length)try{await db.batch(parts.map(p=>db.prepare(p)));}catch(cause){throw Error(name+': '+cause.message,{cause});}
  }
  const opts={fetch:async req=>mf.dispatchFetch(req.url,{method:req.method,headers:Object.fromEntries(req.headers),body:req.body?await req.arrayBuffer():undefined}),origin:'https://scout-acceptance.example',edge,seat,sha,mode};
  const before=await opts.fetch(new Request(opts.origin+'/_scout/init?workspace_id=scout-fictional-lab',
   {method:'POST',headers:{Authorization:'Bearer '+edge,Cookie:'leadintel_session='+seat}}));
  assert.equal(before.status,503,'An unmarked D1 may never receive seed writes');
  const beforeOwners=await db.prepare("SELECT count(*) n FROM users WHERE id='scout-fixture-owner'").first();
  assert.equal(beforeOwners.n,0);
  await db.batch(split(await fs.readFile(new URL('./fixture-marker.sql',import.meta.url),'utf8')).map(p=>db.prepare(p)));
  const result=await prove(opts);
  assert.equal(outbound,0);
  console.log(JSON.stringify({...result,environment:'local-workerd-D1',outbound}));
 }finally{await mf.dispose();}
}
