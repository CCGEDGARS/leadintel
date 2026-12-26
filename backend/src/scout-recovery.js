import {transferWeight} from './scout-transfer.js';
import {scoutEmployerPage,retainScoutBuyers,relevantScoutCount} from './scout-buyer-evidence.js';
import {directoryRoutes} from './scout-directory.js';
import '../../customer/discovery-engine.js';
const D=globalThis.LeadIntelDiscovery;

const key=s=>String(s||'').trim().normalize('NFKC').toLowerCase();
const roleSet=value=>[...new Set((Array.isArray(value)?value:typeof value==='string'?value.split(/[;,]/):[]).map(key).filter(Boolean))].sort();
const sameRoles=(a,b)=>roleSet(a).length>0&&JSON.stringify(roleSet(a))===JSON.stringify(roleSet(b));
export const recoveryTarget=3; // Existing coverageWindow stopping point, not a company fit score.
export function routeKind(url){
 const path=new URL(url).pathname;
 if(/\/(?:einkauf|beschaffung|purchasing|procurement|inkop|innkjop|indkob|inkoop|hankinta)\/?$/i.test(path))return 'procurement';
 if(/\/(?:ansprechpartner|ansprechpersonen|team(?:-[a-zäöü]+)?|unser-team|b(?:ü|ue)ro|contact-persons?|mitarbeiter|employees|staff|medarbejdere|medarbetare|ansatte|medewerkers|henkilosto|medarbeidere|tilsette|kontaktpersoner|kontaktpersonar)(?:\.php|\.html?)?\/?$/i.test(path)||D.localStaffPath(path,{last:true}))return 'staff';
 if(/\/(?:yhteystiedot|kontakt(?:-neu|-oss|-os|a-oss)?|contact(?:-us)?)(?:\.php|\.html?)?\/?$/i.test(path)||D.localContactPath(path,{last:true}))return 'contact';
 return '';
}

// Read newest observations first. No remote text, person or URL enters the
// policy. A failed strategy is demoted, never a permanent exclusion.
export function learnOutcome(memory,candidate,prior,diagnostics,successful){
 if(!sameRoles(candidate.buyerRoles,prior.buyerRoles)||!Array.isArray(diagnostics))return;
 const event=diagnostics.find(d=>d?.code==='scout_recovery_v1');
 if(!event||!Number.isSafeInteger(event.before)||!Number.isSafeInteger(event.after)||event.before<0||event.before>=recoveryTarget||event.after<0||event.after>10||!['staff','procurement','contact'].includes(event.kind)||memory.has(event.kind))return;
 const supported=(prior.people||[]).some(p=>p.identityStatus==='confirmed'&&successful.has(p.publicNameUrl)&&
  scoutEmployerPage(p.publicNameUrl,candidate.domain)&&routeKind(p.publicNameUrl)===event.kind);
 if(!event.read||![...successful].some(u=>scoutEmployerPage(u,candidate.domain)&&routeKind(u)===event.kind))return;
 if(event.after>event.before&&supported)memory.set(event.kind,1);
 else if(event.after===event.before&&!supported&&event.read===true)memory.set(event.kind,-1);
}

export function recoveryRoute(candidate,pages,attempted,memory,hints){
 // A read slot is a first-party page read. Live 23 Dec 2026 (rsb-stahl.de): two policies.google.com links from a
 // cookie banner took two of the three slots, so the linked /kontakt/ansprechpartner/ page was never read.
 const ownReads=attempted.filter(u=>{try{return scoutEmployerPage(u,candidate.domain);}catch{return false;}});
 if(ownReads.length>=3||pages.some(p=>p.scoutHold==='publisher_refused'))return;
 // The navigation projection keeps four links. Apply the history and role
 // filters before that cut so visited links cannot hide the next useful URL.
 const seen=new Set([...attempted,...pages.map(p=>p.url)]);
 const purchasing=/procure|purchas|einkauf|innkjøp|inköp|indkøb|inkoop|hankinta|sourcing|buyer/i.test(String(candidate.buyerRoles));
 const allowed=u=>!seen.has(u)&&scoutEmployerPage(u,candidate.domain)&&!/[?#]/.test(u)&&
  Boolean(routeKind(u))&&(purchasing||routeKind(u)!=='procurement');
 const rank=u=>transferWeight(hints,u,routeKind(u))*1.25+(memory.get(routeKind(u))||0)*4+({procurement:3,staff:2,contact:1}[routeKind(u)]||0);
 const routes=pages.flatMap(p=>p.navigationOnly||p.scoutFirstParty&&p.sourceRead?directoryRoutes(p,allowed):[]);
 return [...new Set(routes)].sort((a,b)=>rank(b)-rank(a))[0];
}

// Reserve the first slot for a published buying page. Reorder only
// existing eligible entries and serialize it to avoid a dispatch race.
export function learningWindow(pending,size,candidate,memory,hints){
 if(!size||!pending.length)return size;
 // Let the official Norwegian contact roster complete before the less
 // specific about page can overwrite its card attribution in the shared pool.
 if(/^(norway|norge|noreg|no)$/i.test(candidate.market)&&routeKind(pending[0].url)==='contact')return 1;
 if(!memory.size&&!hints?.size&&!/^(?:germany|deutschland|de)$/i.test(candidate.market))return size;
 const procurement=/procure|purchas|einkauf|innkjøp|inköp|indkøb|inkoop|hankinta|sourcing|buyer/i.test(String(candidate.buyerRoles));
 const weight=entry=>{
  const kind=routeKind(entry.url);
  return transferWeight(hints,entry.url,kind)*0.4+(memory.get(kind)||0)*3+Number(procurement&&kind==='procurement');
 };
 pending.sort((a,b)=>weight(b)-weight(a));
 return weight(pending[0])>0.5?1:size;
}

// Only literal role-before-name rows in a current first-party directory.
// Do not turn a regional heading into a title, or copy a department mailbox.
export function recoverCards(candidate,pages){
 if(!/^(germany|deutschland|de)$/i.test(candidate.market)||relevantScoutCount(candidate,pages)>=recoveryTarget)return [];
 const roles=String(candidate.buyerRoles||'');
 const selected=[
  [/procure|purchas|einkauf|sourcing/i,/^(?:Zentraler Einkauf|Einkauf|Einkaufsleiter(?:in)?|Einkaufsleitung)$/i],
  [/production|produktion/i,/^Produktionsleit(?:ung|er(?:in)?)$/i],
  [/project|projekt/i,/^Projektleit(?:ung|er(?:in)?)$/i],
  [/workshop|werkstatt/i,/^Werkstattleit(?:ung|er(?:in)?)$/i],
  [/installation|montage/i,/^Montageleit(?:ung|er(?:in)?)$/i]
 ].filter(([rx])=>rx.test(roles)).map(([,rx])=>rx);
 const entries=[];
 for(const page of pages){
  if(!page.scoutFirstParty||!page.sourceRead||page.scoutHold||!scoutEmployerPage(page.url,candidate.domain)||!routeKind(page.url))continue;
  const lines=page.markdown.split(/\r?\n/).map(x=>x.trim()).filter(Boolean);
  if(lines.some(l=>/\b(?:ehemalig\w*|früher\w*|ausgeschieden|stellenangebote|vakanz|unbesetzt)\b/iu.test(l)&&/^#/.test(l)))continue;
  let section=false;
  for(let i=0;i<lines.length-1;i++){
   if(/^#/.test(lines[i]))section=/^#{1,6} (?:Ihre? )?(?:Ansprechpartner(?:innen)?|Ansprechpersonen|Kontaktpersonen)(?: im Einkauf)?$/iu.test(lines[i]);
   if(!section)continue;
   const title=lines[i].match(/^\*\*([^*]{3,48})\*\*$/)?.[1],name=lines[i+1];
   if(!title||!selected.some(rx=>rx.test(title))||!/^\p{Lu}[\p{Ll}’'-]+(?: \p{Lu}[\p{L}’'-]+){1,3}$/u.test(name)||
      !globalThis.LeadIntelDiscovery.hasFullBuyerName(name)||/kontakt|service|team|leitung|büro|zentrale|direktion|abteilung|verwaltung|personal|einkauf|standort|information/i.test(name))continue;
   entries.push({name,publicName:name,title,organization:candidate.company,publicNameUrl:page.url,
    identitySource:'public',identityStatus:'confirmed',nameVerification:'confirmed',companyContactSource:'official_staff'});
  }
 }
 // Equivalent localized URLs often publish the same roster. Recheck
 // uniqueness inside each page and discard conflicting titles across pages.
 const checked={...candidate,buyerDiscovery:null,people:entries.filter(p=>!entries.some(q=>key(q.name)===key(p.name)&&key(p.title)!==key(q.title)))};

 retainScoutBuyers(checked,pages);
 return checked.people.filter((p,i,all)=>all.findIndex(q=>key(q.name)===key(p.name))===i&&!(candidate.people||[]).some(q=>key(q.publicName||q.name)===key(p.name))).slice(0,Math.max(0,10-(candidate.people||[]).length));
}

// Compute the outcome from the job checkpoint, never from an intermediate
// extraction or a later paid enrichment. The event holds no personal fields.
export function finishRecovery(event,candidate,pages){
 if(!event)return;
 const eligible=pages.filter(p=>p.scoutFirstParty&&p.sourceRead);
 const scoped={...candidate,people:(candidate.people||[]).filter(p=>eligible.some(r=>r.url===p.publicNameUrl))};
 const after=relevantScoutCount(scoped,eligible);
 event.after=after;
 event.reason='Published role coverage '+event.before+' → '+after+' of '+event.target+'.';
}

// Called only for a matched same-workspace, same-employer, current-reader
// receipt. Never slide the original extraction time on repeated jobs.
export function recentDirectory(page,input,now=Date.now()){
 const age=now-Date.parse(page.extractedAt);
 return age>=0&&age<300000&&!input.refresh&&!input.recheck&&!input.paidResearch&&
  !input.websiteScanId&&!input.sourceShortlistId&&!page.scoutHold&&!page.navigationOnly&&
  page.sourceRead===true&&!!routeKind(page.url);
}
