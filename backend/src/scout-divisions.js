import '../../customer/discovery-engine.js';
const D=globalThis.LeadIntelDiscovery;
const usable=(p,c)=>p.sourceRead===true&&!p.archived&&!p.navigationOnly&&!p.scoutHold&&p.evidenceKind!=='search_excerpt'&&/^https:\/\//i.test(p.url)&&D.canonicalDomain(p.url)===c.domain;
export function divisionLinks(pages,c){
 const found=new Set();
 for(const p of pages){
  if(!usable(p,c))continue;
  for(const [,href] of String(p.markdown||'').matchAll(/\[(?:key (?:persons?|people|contacts?)|department contacts?|nøglepersoner|kontaktpersoner)\b[^\]\n]{0,80}\]\(([^\s)]+)\)/gi)){
   let u;try{u=new URL(href,p.url)}catch{continue}
   u.hash='';
   if(u.origin!==new URL(p.url).origin||u.username||u.password||u.href===p.url||!/\/(?:contact|kontakt|team|people|staff)(?:[\/_-]|$)/i.test(u.pathname))continue;
   found.add(u.href);if(found.size===3)return [...found];
  }
 }
 return [...found];
}
export function divisionCards(pages,c,known=[]){
 const extra=[],seen=new Set(known.map(p=>(p.publicName||p.name||'').toLowerCase()));
 for(const p of pages){
  if(!usable(p,c)||!p.markdown||/^(?:#{1,6}\s*)?(?:former|retired|archive|history|previous|tidligere)\b/im.test(p.markdown))continue;
  const cards=[...p.markdown.matchAll(/^[ \t]*[-*]?[ \t]*#{3,6}[ \t]+([\p{L} ,&/-]{3,76})\r?\n\s*(?:\* \* \*|---)\s*\n(\p{Lu}[\p{L}’'.-]+(?: \p{Lu}[\p{L}’'.-]+){1,3})\r?\n(\+[\d ()-]{9,24})\r?\n([\w.+-]+@[\w.-]+)[ \t]*$/gmu)];
  if(new Set(cards.map(m=>m[2])).size<2)continue;
  const body=p.markdown.toLowerCase();
  for(const [markdown,title,name,phone,mail] of cards){
   if(extra.length>=60)return extra;
   if(!/\b(?:director|manager|chief|head of|ceo|coo|cfo)\b/i.test(title)||/former|retired|previous|assistant to|deputy to|vacan/i.test(title)||
    seen.has(name.toLowerCase())||!D.hasFullBuyerName(name)||!mail.toLowerCase().endsWith('@'+c.domain)||
    [name,phone,mail].some(value=>body.split(value.toLowerCase()).length!==2))continue;
   const person={name,publicName:name,title,organization:c.company,publicNameUrl:p.url,identitySource:'public',companyContactSource:'official_staff'};
   if(!D.isIndependentContactPerson(person))continue;
   const [r]=D.matchPublicBuyerDetails([person],[{...p,markdown}],c.domain,c.company);
   if(r?.identityStatus!=='confirmed'||r.publicPhone!==phone||r.publicEmail&&r.publicEmail.toLowerCase()!==mail.toLowerCase())continue;
   extra.push(r);seen.add(name.toLowerCase());
  }
 }
 return extra;
}
