// Only these small enums and counts may cross an employer boundary.
// These hints break ranking ties. They are never identity or channel evidence.
const families={
 buying:/procure|purchas|buyer|sourcing|einkauf|einkäuf|innkjøp|inköp|indkøb|inkoop|inkoper|hankinta|ostaja/i,
 project:/project|projekt|prosjekt/i,
 production:/production|manufactur|produktion|produksjon|productie|tuotanto/i,
 workshop:/workshop|werkstatt|verkstad|verksmester|værkfører|werkplaats|korjaamo/i,
 installation:/installation|assembly|montage|montasje|asennus/i
};
const matches=value=>Object.keys(families).filter(k=>families[k].test(String(value||'')));
export function structure(url){
 const parts=new URL(url).pathname.split('/').filter(Boolean);
 if(parts.length<2)return 'flat';
 return /^[a-z]{2}(?:-[a-z]{2})?$/i.test(parts[0])?'localized':'nested';
}
const kinds=['contact','staff','procurement'];
// Input comes from the final first-party verification gate. Count only
// roles actually requested. Do not treat unreadable pages as failed tactics.
export function routeObservations(candidate,pages,kindOf){
 const wanted=matches(candidate.buyerRoles),signals=new Map();
 for(const p of pages){
  if(!p.scoutFirstParty||!p.sourceRead||p.scoutHold||p.navigationOnly||p.reused||!p.url)continue;
  const kind=kindOf(p.url);
  if(!kinds.includes(kind))continue;
  const shape=structure(p.url);
  for(const family of wanted){
   const key=[family,kind,shape].join('/');
   const hit=(candidate.people||[]).some(t=>t.identityStatus==='confirmed'&&t.publicNameUrl===p.url&&families[family].test(t.title));
   signals.set(key,Number(hit||signals.get(key)||0));
  }
 }
 return [...signals].slice(0,30);
}

export async function transferHints(db,row,candidate){
 const wanted=matches(candidate.buyerRoles),hints=new Map();
 if(!wanted.length||!row.workspace_id||!candidate.crmId||candidate.domain!==row.domain)return hints;
 // One latest vote per other domain and strategy. Only aggregate counts
 // leave SQLite. A host cannot create consensus by repeating the same job.
 const {results}=await db.prepare(`WITH recent AS (
  SELECT id,domain,diagnostic_json,updated_at FROM buyer_research_jobs
  WHERE workspace_id=? AND domain<>? AND domain<>'' AND status IN ('complete','needs_review')
  AND updated_at BETWEEN datetime('now','-30 days') AND CURRENT_TIMESTAMP
  ORDER BY updated_at DESC,id DESC LIMIT 60
 ), votes AS (
 SELECT domain, json_extract(v.value,'$[0]') strategy,json_extract(v.value,'$[1]') hit,
 row_number() OVER (PARTITION BY domain,json_extract(v.value,'$[0]') ORDER BY updated_at DESC,recent.id DESC) n
 FROM recent,json_each(CASE WHEN json_valid(diagnostic_json) THEN diagnostic_json ELSE '[]' END) d,
 json_each(d.value,'$.signals') v WHERE d.type='object' AND json_extract(d.value,'$.code')='scout_transfer_v1' AND v.type='array'
 ) SELECT strategy,count(*) samples,sum(hit) wins FROM votes WHERE n=1 AND hit IN (0,1)
 GROUP BY strategy HAVING count(*)>=2`).bind(row.workspace_id,row.domain).all();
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
