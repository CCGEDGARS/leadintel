#!/usr/bin/env node
// Multi-tenant isolation ratchet (security review, 5 Dec 2026). Lists every SQL
// statement in backend/src that touches a workspace-scoped table WITHOUT
// workspace_id in its visible window. The audited snapshot lives in
// backend/workspace-scope-allowlist.json: each entry was reviewed and is one of
// the safe idioms (claim-then-id lease runners, server-generated ids, signed
// webhooks). The test fails when a file:table pair gains NEW unscoped
// statements, so every addition gets reviewed. --update rewrites the snapshot.
import fs from 'node:fs';
import path from 'node:path';
const root=path.join(path.dirname(new URL(import.meta.url).pathname),'..');
const allowPath=path.join(root,'backend','workspace-scope-allowlist.json');
export function scan(){
 const tenant=new Set();
 for(const file of fs.readdirSync(path.join(root,'backend','migrations')).filter(f=>f.endsWith('.sql'))){
  const sql=fs.readFileSync(path.join(root,'backend','migrations',file),'utf8');
  for(const m of sql.matchAll(/CREATE TABLE (?:IF NOT EXISTS )?(\w+)[^;]*?workspace_id/gis))tenant.add(m[1]);
 }
 const skip=new Set(['workspace_members','sessions','users','audit_events']);
 const counts={};
 for(const file of fs.readdirSync(path.join(root,'backend','src')).filter(f=>f.endsWith('.js'))){
  const src=fs.readFileSync(path.join(root,'backend','src',file),'utf8');
  for(const m of src.matchAll(/\b(?:FROM|UPDATE|INTO|DELETE FROM)\s+(\w+)/g)){
   const table=m[1];
   if(!tenant.has(table)||skip.has(table))continue;
   const window=src.slice(m.index,m.index+600);
   if(window.includes('workspace_id'))continue;
   const back=src.slice(Math.max(0,m.index-300),m.index);
   if(back.split('prepare').pop().includes('workspace_id'))continue;
   const key=file+'::'+table;
   counts[key]=(counts[key]||0)+1;
  }
 }
 return counts;
}
const counts=scan();
if(process.argv.includes('--update')){
 fs.writeFileSync(allowPath,JSON.stringify({reviewedAt:new Date().toISOString(),note:'Audited unscoped-statement counts per file::table. Every entry is a reviewed safe idiom; a NEW statement must be reviewed, then --update.',counts},null,1)+'\n');
 console.log('Allowlist rewritten:',Object.keys(counts).length,'file::table pairs.');
 process.exit(0);
}
const allow=fs.existsSync(allowPath)?JSON.parse(fs.readFileSync(allowPath,'utf8')).counts:{};
const grown=Object.entries(counts).filter(([k,n])=>n>(allow[k]||0)).map(([k,n])=>`${k}: ${n} unscoped statements (reviewed: ${allow[k]||0})`);
const shrunk=Object.entries(allow).filter(([k,n])=>(counts[k]||0)<n).map(([k])=>k);
if(shrunk.length)console.log('Shrunk (tighten the allowlist with --update):\n'+shrunk.join('\n'));
if(grown.length){console.error('NEW unscoped statements on tenant tables — review them, then --update:\n'+grown.join('\n'));process.exit(1);}
console.log('No new unscoped statements beyond the reviewed snapshot ('+Object.keys(counts).length+' known pairs).');
