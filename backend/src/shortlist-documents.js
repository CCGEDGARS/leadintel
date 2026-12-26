import '../../customer/discovery-engine.js';
import '../../customer/contact-confirmation-policy.js';

const D=globalThis.LeadIntelDiscovery;
function documentLines(body){
 return body.replace(/<br\s*\/?\s*>|<\/?(?:tr|td|th)(?:\s[^>]*)?>/gi,'\n').split(/\r?\n/);
}

const documentPath=/\.pdf$|(?:catalog(?:ue)?|price[-_]?list|dealer[-_](?:guide|contact)|trade[-_]contact)/i;

// Reserve the two speculative link slots for plausible staff documents.
// Never veto a targeted search hit or discard an already captured page.
function technicalOnly(url){
 const file=new URL(url).pathname.split('/').pop().replace(/[-_]+/g,' ');
 return /^(?:(?:product|technical|safety) )?(?:data ?sheet|installation manual|dimension drawing|wiring diagram|technical specifications)(?: [0-9. ]+)?\.pdf$/i.test(file);
}

export function officialBuyerPdf(url,domain){
 return Boolean(domain&&D.canonicalDomain(url)===domain&&/\.pdf$/i.test(new URL(url).pathname));
}

function documentUrl(value,base,domain){
 try{
  const url=new URL(value,base);
  if(url.protocol==='https:'&&D.canonicalDomain(url.href)===domain&&documentPath.test(url.pathname)){
   url.hash='';
   return url.href;
  }
 }catch{}
 return '';
}

// Preserve contact rows even when the catalogue is longer than a stored page.
export function documentReceiptText(url,body){
 if(body.length<=60000||!documentPath.test(new URL(url).pathname))return body.slice(0,60000);
 const lines=documentLines(body).filter(line=>line.includes('@')&&line.length<=1200);
 return [...new Set(lines)].join('\n').slice(0,20000)+'\n\n'+body.slice(0,39000);
}

export async function reviewShortlistDocuments(candidate,{rows,search,read,interrupted}){
 const people=[...new Map([...(candidate.buyerDiscovery?.pool||[]),...(candidate.people||[])].map(p=>[p.id,p])).values()];
 const targets=people.filter(p=>p.identityStatus==='pending'||p.roleReview?.reason)
   .filter(p=>p.companyContactSource==='official_staff'||D.canonicalDomain(p.publicNameUrl)===candidate.domain)
   .filter(p=>/manager|director|head|chief|president|founder|lead/i.test(p.title)).slice(0,4);
 if(!targets.length)return 0;
 const documents=new Map(),urls=new Set();
 const offer=(value,base)=>{const url=documentUrl(value,base,candidate.domain);if(url)urls.add(url);};
 for(const row of rows){
  if(D.canonicalDomain(row.url)!==candidate.domain)continue;
  offer(row.url,row.url);
  if(!row.sourceRead)continue;
  if(documentUrl(row.url,row.url,candidate.domain))documents.set(row.url,row);
  for(const link of row.links||[])if(typeof link==='string')offer(link,row.url);
 }
 const names=[...new Set(targets.map(p=>(p.publicName||p.name).split(' ')[0]))];
 const ranked=new Set();
 if(search){
  // Some company indexes return no documents for an OR query. A published
  // title and first name can locate a signed bulletin even without an email.
  const specific=[...targets].sort((a,b)=>b.title.length-a.title.length)[0];
  const queries=['site:'+candidate.domain+' filetype:pdf ('+names.map(name=>'"'+name.replace(/"/g,'')+'"').join(' OR ')+') contact',
   'site:'+candidate.domain+' "'+specific.title.replace(/"/g,'')+'" '+(specific.publicName||specific.name).split(' ')[0]];
  for(const query of queries){
   try{
    for(const hit of await search(query)){
     const url=documentUrl(hit.url,hit.url,candidate.domain);
     if(url)ranked.add(url);
    }
   }catch(error){if(interrupted(error))throw error;}
   if(ranked.size||urls.size)break;
  }
 }
 for(const url of [...new Set([...ranked,...[...urls].filter(url=>!technicalOnly(url))])].filter(url=>!documents.has(url)).slice(0,2)){
  try{
   const page=await read(url);
   if(page?.sourceRead&&D.canonicalDomain(page.url)===candidate.domain)documents.set(page.url,page);
  }catch(error){if(interrupted(error))throw error;}
 }
 const claims=[];
 for(const page of documents.values()){
  const lines=documentLines(String(page.markdown||'')).map(line=>line.replace(/\*\*/g,'').trim()).filter(Boolean);
  for(const [index,line] of lines.entries()){
   let record=D.documentContactLine(line,candidate.domain);
   if(!record&&/^[\p{Lu}][\p{L}’'.-]+(?: [\p{Lu}][\p{L}’'.-]+){1,3}$/u.test(line)&&D.hasFullBuyerName(line)){
    const titles=(lines[index+1]||'').split(/\s+(?:&|and)\s+/i);
    const target=targets.find(person=>line.split(' ')[0].toLowerCase()===(person.publicName||person.name).toLowerCase()&&titles.some(t=>t.toLowerCase()===person.title.toLowerCase()));
    if(target)record={name:line,title:target.title};
   }
   if(record)claims.push({...record,url:page.url,checkedAt:page.extractedAt||new Date().toISOString()});
  }
 }
 const updates=new Map();
 for(const person of people){
  if((candidate.publicResearch?.conflicts||[]).some(c=>String(c.person_id)===String(person.id)))continue;
  if(person.opportunityScope?.status==='review_required'||person.linkedinProfileReview?.status==='review_required'||person.publicEmailSourceCheck?.status==='failed')continue;
  const name=(person.publicName||person.name||'').toLowerCase(),partial=!D.hasFullBuyerName(name);
  if(partial&&!targets.includes(person))continue;
  const matches=claims.filter(c=>partial?c.name.split(' ')[0].toLowerCase()===name&&c.title.toLowerCase()===person.title.toLowerCase():c.name.toLowerCase()===name);
  if(!matches.length||new Set(matches.map(c=>c.name.toLowerCase())).size!==1)continue;
  const emails=matches.filter(c=>c.email);
  if(new Set(emails.map(c=>c.email)).size>1)continue;
  const claim=emails[0]||matches[0];
  if(!partial&&!claim.email)continue;
  if(people.some(p=>p.id!==person.id&&((p.publicName||p.name||'').toLowerCase()===claim.name.toLowerCase()||partial&&(p.publicName||p.name||'').toLowerCase()===name&&p.title===person.title)))continue;
  const update={...person};
  if(partial)Object.assign(update,{name:claim.name,publicName:claim.name,publicNameUrl:claim.url,identityStatus:'confirmed',nameVerification:'confirmed',identitySource:'public'});
  if(claim.email){
   if(person.publicEmail&&person.publicEmail.toLowerCase()!==claim.email||globalThis.LeadIntelContactPolicy.rejectedListing(claim.email,claim.url,person))continue;
   Object.assign(update,{publicEmail:claim.email,publicEmailUrl:claim.url,publicEmailEvidence:{version:2,url:claim.url,quote:claim.quote,sourceKind:'official',sourceRead:true,checkedAt:claim.checkedAt}});
   if(!D.acceptedOfficialBuyerEmail(candidate,update))continue;
   update.publicEmailSourceCheck={version:2,status:'confirmed',email:claim.email,url:claim.url,checkedAt:claim.checkedAt};
  }
  updates.set(person.id,update);
 }
 candidate.buyerDiscovery.pool=(candidate.buyerDiscovery.pool||[]).map(p=>updates.get(p.id)||p);
 candidate.people=(candidate.people||[]).map(p=>updates.get(p.id)||p);
 return updates.size;
}
