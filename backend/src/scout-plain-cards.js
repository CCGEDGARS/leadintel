import '../../customer/discovery-engine.js';
const D=globalThis.LeadIntelDiscovery;
const key=value=>String(value||'').trim().normalize('NFC').toLowerCase();
const digits=value=>String(value||'').replace(/\D/g,'');
// A plain export may lose bold names between adjacent staff cards. Retain the
// original extraction and use the shared reader again only on missing cards.
// No replacement or reassignment of an already known identity or channel.
export function recoverPlainCards(pages,candidate,contacts){
 const seen=new Set(),emails=new Set(),phones=new Set();
 const remember=p=>{
  seen.add(key(p.publicName||p.name));
  if(p.publicEmail)emails.add(key(p.publicEmail));
  if(p.publicPhone)phones.add(digits(p.publicPhone));
 };
 contacts.forEach(remember);
 const extra=[];
 for(const page of pages){
  if(page.sourceRead!==true||page.scoutHold||page.archived||page.navigationOnly||page.evidenceKind==='search_excerpt'||
   D.canonicalDomain(page.url)!==candidate.domain||typeof page.markdown!=='string')continue;
  const path=new URL(page.url).pathname;
  if(!/\/(?:contact(?:s|-us)?|kontakt(?:-os|-oss)?|team|staff|employees|medarbejdere)\/?$/i.test(path))continue;
  const lines=page.markdown.split(/\r?\n/),missing=new Map();
  let cards=0;
  for(let i=0;i<lines.length-3;i++){
   const [name,title,phone,email]=lines.slice(i,i+4).map(s=>s.trim());
   if(!/^\p{Lu}[\p{L}’'.-]+(?: \p{Lu}[\p{L}’'.-]+){1,3}$/u.test(name)||!D.hasFullBuyerName(name)||
    !/^(?:mobile|mobil|tel|phone)\s*:?\s*\+[\d ()-]+$/i.test(phone)||digits(phone).length<9||
    !/^[\w.+-]+@[\w.-]+$/i.test(email)||!key(email).endsWith('@'+candidate.domain))continue;
   cards++;
   if(seen.has(key(name))||emails.has(key(email))||phones.has(digits(phone))||
    !/\b(?:foreman|manager|director|engineer|officer|ceo|coo|head|chief|supervisor)\b|(?:leder|chef|direktør)$/i.test(title)||
    /former|previous|retired|tidligere|assistant to|vacan|histor/i.test(title))continue;
   missing.set(key(name),{name,title,phone:digits(phone),email:key(email),i});
  }
  if(cards<2||missing.size>40||!missing.size||/^(?:#{1,6}\s*)?(?:former|past|previous|retired|archive|history|tidligere|vacancies|careers)\b/im.test(page.markdown))continue;
  const text=key(page.markdown);
  for(const [k,m] of missing){
   if(text.split(k).length!==2||text.split(m.email).length!==2||text.split(key(lines[m.i+2])).length!==2){missing.delete(k);continue;}
   lines[m.i]='**'+m.name+'**';
  }
  if(!missing.size)continue;
  const marked={...page,markdown:lines.join('\n')};
  for(const p of D.discoverCompanyContacts([marked],candidate,[])){
   const k=key(p.publicName||p.name),m=missing.get(k);
   if(!m||seen.has(k)||p.identityStatus!=='confirmed'||p.publicNameUrl!==page.url||p.title!==m.title||
    key(p.publicEmail)!==m.email||digits(p.publicPhone)!==m.phone||emails.has(m.email)||phones.has(m.phone))continue;
   extra.push(p);remember(p);
  }
 }
 return extra;
}
