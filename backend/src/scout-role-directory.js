import '../../customer/discovery-engine.js';
const D=globalThis.LeadIntelDiscovery;
const key=s=>String(s||'').trim().normalize('NFC').toLowerCase();
const digits=s=>String(s||'').replace(/\D/g,'');
// Read repeated title / name, mailbox / phone blocks without reordering
// the source. Never combine fields across department or office boundaries.
export function roleDirectory(pages,candidate,existing=[]){
 const cards=[],seen=new Set(existing.map(p=>key(p.publicName||p.name)));
 const emails=new Set(existing.map(p=>key(p.publicEmail))),phones=new Set(existing.map(p=>digits(p.publicPhone)));
 for(const page of pages){
  if(page.sourceRead!==true||page.archived||page.navigationOnly||page.scoutHold||page.evidenceKind==='search_excerpt'||
    !/^https:\/\//i.test(page.url)||D.canonicalDomain(page.url)!==candidate.domain||typeof page.markdown!=='string')continue;
  const lines=page.markdown.split(/\r?\n/).map(s=>s.trim());
  if(lines.some(s=>/^(?:#{1,6}\s*)?(?:former|archive|retired|previous|history|vacancies|tidligere|historik|ledig[e]? stilling)/i.test(s)))continue;
  const local=[];
  for(let i=1;i<lines.length-1;i++){
   const m=lines[i].match(/^(\p{Lu}[\p{L}’'.-]+(?: \p{Lu}[\p{L}’'.-]+){1,3}),\s+([\w.+-]+@[\w.-]+)$/u);
   if(!m||!key(m[2]).endsWith('@'+candidate.domain)||!/^\+[\d ()-]{9,24}$/.test(lines[i+1])||digits(lines[i+1]).length<9)continue;
   const title=lines[i-1],name=m[1];
   if(!/^[\p{L} &/-]{1,60}(?:chef|leder|direktør|manager|director|indkøber)(?:, [\p{L} ,&/-]{2,65})?$/iu.test(title)||
     /former|previous|retired|tidligere|assistant to|deputy to/i.test(title)||!D.hasFullBuyerName(name))continue;
   local.push({page,name,title,email:key(m[2]),phone:digits(lines[i+1]),markdown:lines.slice(i-1,i+2).join('\n')});
  }
  if(new Set(local.map(c=>key(c.name))).size>=2)cards.push(...local);
 }
 const extra=[];
 for(const c of cards){
  if(extra.length>=80)break;
  const {name,title,email,phone,page,markdown}=c;
  if(seen.has(key(name))||emails.has(email)||phones.has(phone)||cards.some(other=>
   (key(other.name)===key(name)||email===other.email||phone===other.phone)&&other.markdown!==markdown))continue;
  const person={name,publicName:name,title,organization:candidate.company,publicNameUrl:page.url,identitySource:'public',companyContactSource:'official_staff'};
  if(!D.isIndependentContactPerson(person))continue;
  const [p]=D.matchPublicBuyerDetails([person],[{...page,markdown}],candidate.domain,candidate.company);
  if(p?.identityStatus!=='confirmed'||key(p.publicEmail)!==email||digits(p.publicPhone)!==phone)continue;
  seen.add(key(name));extra.push(p);
 }
 return extra;
}
