// Only these small enums and counts may cross an employer boundary.
// These hints break ranking ties. They are never identity or channel evidence.
const families={
 buying:/procure|purchas|buyer|sourcing|einkauf|einkäuf|innkjøp|inköp|indkøb|inkoop|inkoper|hankinta|ostaja/i,
 project:/project|projekt|prosjekt/i,
 production:/production|manufactur|produktion|produksjon|productie|tuotanto/i,
 workshop:/workshop|werkstatt|verkstad|verksmester|værkfører|werkplaats|korjaamo/i,
 installation:/installation|assembly|montage|montasje|asennus/i
};
// A role the profile asks for as "production" is held by a "Værkfører", "Driftsleder" or "Betriebsleiter" too. Without these
// words a staff page that named one was saved as a page where nobody was found (24 Dec 2026: 0 successes in 5 records).
const holds={...families,production:new RegExp([families.production,families.workshop,/fertigung|betriebsleit|(?<!\p{L})drift|operations|værksted|verksted|verkmästare/].map(rx=>rx.source).join('|'),'iu')};
const matches=value=>Object.keys(families).filter(k=>families[k].test(String(value||'')));
export function structure(url){
 const parts=new URL(url).pathname.split('/').filter(Boolean);
 if(parts.length<2)return 'flat';
 return /^[a-z]{2}(?:-[a-z]{2})?$/i.test(parts[0])?'localized':'nested';
}
// One page, however its address is written: people carry the cleaned form, pages the form that was read.
const samePage=(left,right)=>{const key=value=>{try{const url=new URL(value);return url.hostname.replace(/^www\./,'')+url.pathname.replace(/\/+$/,'')+url.search;}catch{return '';}};return Boolean(key(left))&&key(left)===key(right);};
const kinds=['contact','staff','procurement'];
// Input comes from the final first-party verification gate. Count only
// roles actually requested. Do not treat unreadable pages as failed tactics.
// An ordinary search marks no page as first party; its caller passes only the company's own read pages (ownPages). A saved
// copy counts there: a later company takes one vote per employer, so a repeated search never adds a second one.
// A company prints the same staff cards on several pages, and a person keeps the address of only one of them. The page that
// prints the full name gave that person too.
const words=value=>String(value||'').normalize('NFKC').toLocaleLowerCase('en').replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const printsName=(text,name)=>{const wanted=words(name);return wanted.includes(' ')&&(' '+text+' ').includes(' '+wanted+' ');};
export function routeObservations(candidate,pages,kindOf,{ownPages=false}={}){
 const wanted=matches(candidate.buyerRoles),signals=new Map();
 for(const p of pages){
  if(!(p.scoutFirstParty||ownPages)||!p.sourceRead||p.scoutHold||p.navigationOnly||p.reused&&!ownPages||!p.url)continue;
  const kind=kindOf(p.url);
  if(!kinds.includes(kind))continue;
  const shape=structure(p.url),text=ownPages?words(p.markdown):'';
  for(const family of wanted){
   const key=[family,kind,shape].join('/');
   const hit=(candidate.people||[]).some(t=>(ownPages?t.identityStatus!=='pending':t.identityStatus==='confirmed')&&(samePage(t.publicNameUrl,p.url)||ownPages&&printsName(text,t.publicName))&&holds[family].test(t.title));
   signals.set(key,Number(hit||signals.get(key)||0));
  }
 }
 return [...signals].slice(0,30);
}

export async function transferHints(db,row,candidate){
 const wanted=matches(candidate.buyerRoles),hints=new Map();
 if(!wanted.length||!row.workspace_id||!candidate.crmId||candidate.domain!==row.domain)return hints;
 // A useful route for one seller or offer can be a dead end for another.
 // Scope both sides to saved job input, including the legacy empty group.
 // Filter inside the existing sixty-job window to bound JSON decoding.
 let profile;
 try{profile=JSON.parse(row.input_json??'{}')?.profile;}catch{return hints;}
 const offer=profile?.priorityOffers??'',seller=profile?.website??'';
 if(typeof offer!=='string'||typeof seller!=='string')return hints;
 // One latest vote per other domain and strategy. Only aggregate counts
 // leave SQLite. A host cannot create consensus by repeating the same job.
 const {results}=await db.prepare(`WITH recent AS (
  SELECT id,domain,diagnostic_json,updated_at,input_json FROM buyer_research_jobs
  WHERE workspace_id=? AND domain<>? AND domain<>'' AND status IN ('complete','needs_review')
  AND updated_at BETWEEN datetime('now','-30 days') AND CURRENT_TIMESTAMP
  ORDER BY updated_at DESC,id DESC LIMIT 60
 ), scoped AS (
  SELECT id,domain,diagnostic_json,updated_at FROM recent
  WHERE CASE WHEN json_valid(input_json) THEN
   coalesce(json_extract(input_json,'$.profile.priorityOffers'),'')=?
   AND coalesce(json_extract(input_json,'$.profile.website'),'')=? ELSE 0 END
 ), votes AS (
 SELECT domain, json_extract(v.value,'$[0]') strategy,json_extract(v.value,'$[1]') hit,
 row_number() OVER (PARTITION BY domain,json_extract(v.value,'$[0]') ORDER BY updated_at DESC,scoped.id DESC) n
 FROM scoped,json_each(CASE WHEN json_valid(diagnostic_json) THEN diagnostic_json ELSE '[]' END) d,
 json_each(d.value,'$.signals') v WHERE d.type='object' AND json_extract(d.value,'$.code')='scout_transfer_v1' AND v.type='array'
 ) SELECT strategy,count(*) samples,sum(hit) wins FROM votes WHERE n=1 AND hit IN (0,1)
 GROUP BY strategy HAVING count(*)>=2`).bind(row.workspace_id,row.domain,offer,seller).all();
 for(const {strategy,samples,wins} of results){
  const [family,kind,shape,extra]=String(strategy).split('/');
  if(extra!==undefined||!wanted.includes(family)||!kinds.includes(kind)||!['flat','localized','nested'].includes(shape))continue;
  const score=wins>=2&&wins/samples>=0.67?1:!wins&&samples>=3?-1:0;
  if(score)hints.set(strategy,score);
 }
 return hints;
}
export function transferWeight(hints,url,kind){
 if(!hints?.size||!kind)return 0;
 let score=0;
 const shape=structure(url);
 for(const [strategy,weight] of hints){
  const [,category,layout]=strategy.split('/');
  if(kind===category)score+=weight*(shape===layout?2:1);
 }
 return Math.max(-1,Math.min(1,score/2));
}
