import '../../customer/discovery-engine.js';
import '../../customer/contact-confirmation-policy.js';
const D=globalThis.LeadIntelDiscovery;
const norm=value=>String(value||'').normalize('NFC').trim().replace(/\s+/g,' ').toLowerCase();
const digits=value=>String(value||'').replace(/\D/g,'');
const email=/[\w.%+-]+@[\w.-]+\.[a-z]{2,}/ig;
function agrees(short,full){
 const a=norm(short).split(' '),b=norm(full).split(' ');
 return a.length===b.length&&a.length>=2&&a.every((part,i)=>part===b[i]||
  i>0&&i<a.length-1&&part===b[i][0]+'.');
}
// A directory card sometimes shows a second person's mailbox in parentheses.
// Never select by position. Require separate first-party attribution for BOTH
// addresses, including a different phone for the other person. Titles stay
// with the directory, even when the document was printed before a promotion.
export function resolveDirectoryMail(candidate,pages,now){
 if(!pages.some(p=>/\.pdf(?:$|[?#])/i.test(p.url)))return;
 const own=pages.filter(p=>{
  const age=now-Date.parse(p.extractedAt);
  return p.sourceRead===true&&p.evidenceKind!=='search_excerpt'&&!p.archived&&!p.navigationOnly&&!p.scoutHold&&age>=0&&age<30*86400000&&
   /^https:\/\//i.test(p.url)&&D.canonicalDomain(p.url)===candidate.domain&&typeof p.markdown==='string';
 });
 const docs=own.filter(p=>/\.pdf(?:$|[?#])/i.test(p.url));
 if(!docs.length)return;
 const records=new Map();
 for(const doc of docs)for(const line of doc.markdown.split(/\r?\n/)){
  if(line.length>500||!line.includes('@'))continue;
  const parts=line.replace(/^\s*[-•]\s+/,'').trim().split(/\s+[—–|]\s+/);
  const addresses=line.match(email)||[];
  for(const address of addresses){
   const key=norm(address);
   if(!records.has(key))records.set(key,[]);
   records.get(key).push(parts.length===4&&norm(parts[2])===key&&D.hasFullBuyerName(parts[0])&&
    /^\+[\d ()-]+$/.test(parts[3])?{name:parts[0],phone:digits(parts[3]),url:doc.url,quote:line.trim(),checkedAt:doc.extractedAt}:null);
  }
 }
 function update(person){
  const name=person.publicName||person.name,phone=digits(person.publicPhone);
  if(person.identityStatus!=='confirmed'||person.publicEmail||person.email||person.waterfallEmail||person.publicEmailEvidence||person.publicEmailSourceCheck?.status==='failed'||
    !D.hasFullBuyerName(name)||phone.length<9||person.publicPhoneUrl!==person.publicNameUrl)return person;
  const page=own.find(p=>p.url===person.publicNameUrl&&!docs.includes(p));
  if(!page)return person;
  const confirmed=D.confirmedBuyerContactData(candidate,person,{now});
  if(confirmed.email||!confirmed.phone)return person;
  const lines=page.markdown.split(/\r?\n/).map(s=>s.trim()).filter(Boolean);
  const i=lines.findIndex(s=>norm(s)===norm(name));
  if(i<0||lines.some((s,j)=>j!==i&&norm(s)===norm(name))||norm(lines[i+1])!==norm(person.title)||digits(lines[i+2])!==phone||
     !/^(?:mobile|mobil|tel|phone)\s*:?\s*\+[\d ()-]+$/i.test(lines[i+2]))return person;
  const pair=lines[i+3]?.match(/^([\w.%+-]+@[\w.-]+)\s+\(([\w.%+-]+@[\w.-]+)\)$/i);
  if(!pair)return person;
  const keys=pair.slice(1).map(norm);
  if(keys.some(key=>!key.endsWith('@'+candidate.domain)||!records.has(key)))return person;
  const groups=keys.map(key=>records.get(key));
  const ok=r=>r&&r.phone===phone&&agrees(r.name,name);
  // Use only an exact prefix of the printed card as listing evidence.
  // A corroborated parenthetical alone is not an eligible primary address.
  if(!groups[0].every(ok)||!groups[1].every(r=>r&&r.phone.length>=9&&r.phone!==phone&&!agrees(r.name,name)))return person;
  const proof=groups[0][0],address=keys[0];
  if(lines.some((line,j)=>j!==i+3&&norm(line).includes(address)))return person;
  if(!groups[1].some(r=>r.url===proof.url)||globalThis.LeadIntelContactPolicy.rejectedListing(address,page.url,person))return person;
  const card=lines.slice(i,i+4).join('\n');
  // The matcher sees only the corroborated mailbox. Preserve both originals
  // separately so a reviewer can reconstruct this decision after reload.
  const markdown=card.slice(0,card.lastIndexOf('(')).trimEnd();
  const [checked]=D.matchPublicBuyerDetails([person],[{...page,markdown}],candidate.domain,candidate.company);
  if(checked?.publicEmail!==address||!checked.publicEmailEvidence||
   D.confirmedBuyerContactData(candidate,checked,{now}).email!==address)return person;
  return {...person,publicEmail:address,publicEmailUrl:page.url,publicEmailEvidence:checked.publicEmailEvidence,
   directoryMailProof:{card,source:page.url,document:proof.url,quote:proof.quote,checkedAt:page.extractedAt,documentCheckedAt:proof.checkedAt,other:groups[1].find(r=>r.url===proof.url).quote}};
 }
 for(const owner of [candidate,candidate.buyerDiscovery]){
  const field=owner===candidate?'people':'pool';
  if(Array.isArray(owner?.[field]))owner[field]=owner[field].map(update);
 }
}
