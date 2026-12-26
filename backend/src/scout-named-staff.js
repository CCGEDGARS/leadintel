import '../../customer/discovery-engine.js';
import {namedCompanyProfile} from './public-profile-people.js';
const D=globalThis.LeadIntelDiscovery;
const key=s=>String(s||'').trim().normalize('NFKC').toLowerCase();
const profile=u=>key(D.normalizeLinkedInUrl(u)).split('/in/')[1]?.split(/[/?#]/)[0];
const active=p=>!p.scoutHold&&!p.archived&&!p.navigationOnly;
const titleName=p=>key(String(p.title||'').split(/\s+[–—-]\s+|\s*\|/)[0]);
// Only existing selected people. No roster-wide outbound fan-out.
export async function namedStaff(candidate,pages,{lookup,guard,now=Date.now()}){
 const people=candidate.people||[],used=new Set(people.flatMap(p=>[p.publicLinkedinUrl,p.linkedin_url,p.linkedinConfirmedUrl,p.public_linkedin_url]).map(profile).filter(Boolean));
 const sources=pages.filter(p=>active(p)&&p.sourceRead===true&&D.canonicalDomain(p.url)===candidate.domain);
 const indexed=pages.filter(p=>active(p)&&profile(p.url)&&p.markdown&&
  (p.sourceRead===true||p.searchProvider==='perplexity')&&now>=Date.parse(p.extractedAt)&&now-Date.parse(p.extractedAt)<30*86400000);
 const eligible=people.filter(p=>!p.publicLinkedinUrl&&!p.linkedin_url&&!p.public_linkedin_url&&!p.linkedinProfileReview&&!p.linkedinConfirmedUrl&&
  D.hasFullBuyerName(p.publicName||p.name)&&sources.some(page=>page.url===p.publicNameUrl)).slice(0,10);
 const updates=new Map(),pending=[];
 function accept(p,rows){
  const match=namedCompanyProfile(p,[...sources,...rows],candidate,{D,now:new Date(now).toISOString()});
  const id=profile(match?.publicLinkedinUrl);
  if(!id||used.has(id))return false;
  updates.set(p,match);used.add(id);return true;
 }
 for(const [position,p] of eligible.entries()){
  const name=p.publicName||p.name;
  const saved=indexed.filter(r=>titleName(r)===key(name)).map(r=>({...r,sourceRead:true}));
  if(!accept(p,saved)&&position<4)pending.push({p,name,saved});
 }
 for(let i=0;i<pending.length;i+=2){
  await guard();
  const pair=pending.slice(i,i+2);
  const responses=await Promise.allSettled(pair.map(({name})=>lookup(name)));
  for(const [j,result] of responses.entries()){
   if(result.status==='rejected')throw result.reason;
   const {p,saved}=pair[j];
   accept(p,[...saved,...result.value]);
  }
 }
 return eligible.flatMap(p=>updates.has(p)?[updates.get(p)]:[]);
}
