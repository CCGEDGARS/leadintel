#!/usr/bin/env node
// Foreign word library: list job titles that the ranking gives no buyer role (docs/word-library/README.md).
//
// Input: a JSON array of {title, domains?, language?} rows, or plain text with one title per line, from a file or
// stdin. The rows come from saved buyer runs (titles only; the query is in the README) or from a mistake someone
// reports. Output: the titles that get no role with the given buyer roles and are not yet a case in the library,
// most widespread first. Nothing is added automatically: a person decides which candidates are real buyers.
//
//   node scripts/word-library-harvest.mjs titles.json
//   node scripts/word-library-harvest.mjs --roles "General Counsel; CFO" titles.txt
import {createRequire} from 'node:module';
import {readFileSync} from 'node:fs';
const require=createRequire(import.meta.url);
const D=require('../customer/discovery-engine.js'),library=require('../docs/word-library/cases.json');
const args=process.argv.slice(2),at=args.indexOf('--roles');
const roles=at>=0?args.splice(at,2)[1]:library.profileRoles;
const text=readFileSync(args[0]||0,'utf8').trim();
const rows=text.startsWith('[')?JSON.parse(text):text.split(/\r?\n/).map(title=>({title}));
const profile={decisionMakers:roles};
const role=title=>D.selectDecisionMakers([{id:'p',name:'Anna Eksempel',title}],profile,20)[0]?.matchedBuyerRole||'';
const known=new Set(library.cases.flatMap(entry=>entry.examples).map(example=>example.toLowerCase()));
// A title that still carries a phone number, an e-mail or a web address is a reader fault, not a word: report it apart.
const leaked=/@|\d{4,}|https?:|www\./i;
const seen=new Map();
for(const row of rows){
  const title=String(row.title||'').replace(/\s+/g,' ').replace(/^[\s–—-]+/,'').trim();
  if(title.length<2||title.length>90)continue;
  const key=title.toLowerCase(),entry=seen.get(key)||{title,domains:0,language:row.language||row.tld||''};
  entry.domains+=Number(row.domains)||1;seen.set(key,entry);
}
const all=[...seen.values()],dirty=all.filter(row=>leaked.test(row.title)),clean=all.filter(row=>!leaked.test(row.title));
const missed=clean.filter(row=>!role(row.title)&&!known.has(row.title.toLowerCase())).sort((a,b)=>b.domains-a.domains||a.title.localeCompare(b.title));
console.log(JSON.stringify({roles,checked:clean.length,withRole:clean.filter(row=>role(row.title)).length,alreadyInLibrary:clean.filter(row=>!role(row.title)&&known.has(row.title.toLowerCase())).length,
  titlesCarryingContactDetails:dirty.length,candidates:missed},null,1));
