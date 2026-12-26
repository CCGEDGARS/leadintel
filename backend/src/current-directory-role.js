// A project page may republish an old team card. Only prefer a different
// directory title when both named cards bind the very same work mailbox.
const norm=v=>String(v||'').trim().replace(/\s+/g,' ').toLowerCase();
function card(page,entry,email,archived){
 const lines=page.markdown.split(/\r?\n/).map(line=>norm(line.replace(/\*\*/g,'')));
 return lines.some((line,i)=>{
  if(line!==norm(entry.name)||lines[i+1]!==norm(entry.title))return false;
  for(const next of lines.slice(i+2,i+6)){
   if(!next||/^(?:mobile|phone|tel|telefon|mobil)\b/i.test(next))continue;
   const link=next.match(/^\[([^\]]+)\]\((https?:\/\/web\.archive\.org\/web\/\d{14}\/)?mailto:([^)?]+)\)$/);
   return Boolean(link&&Boolean(link[2])===archived&&link[1]===email&&link[3]===email);
  }
  return false;
 });
}
function currentDirectoryRoles(pool,candidate,pages,D){
 const roster=candidate.buyerDiscovery?.officialStaffRoster||[];
 const own=new Map(pages.filter(p=>p.sourceRead&&p.markdown&&D.canonicalDomain(p.url)===candidate.domain).map(p=>[p.url,p]));
 if(![...own.values()].some(p=>/web\.archive\.org\/web\/\d{14}\/mailto:/i.test(p.markdown)))return pool;
 return pool.map(person=>{
  const name=norm(person.publicName||person.name),email=norm(person.publicEmail);
  if(person.companyContactSource!=='official_staff'||person.kept||person.identitySource==='manual'||!D.hasFullBuyerName(name)||!email.endsWith('@'+candidate.domain))return person;
  const entries=roster.filter(r=>norm(r.name)===name&&own.has(r.url));
  const historical=entries.filter(r=>norm(r.title)===norm(person.title)&&card(own.get(r.url),r,email,true));
  if(!historical.length)return person;
  const current=entries.filter(r=>!historical.some(old=>old.url===r.url)&&/\/(?:contact(?:-us)?|team|staff|management|kontakt|medarbejdere)(?:\/|$)/i.test(new URL(r.url).pathname)&&card(own.get(r.url),r,email,false));
  if(new Set(current.map(r=>norm(r.title))).size!==1||norm(current[0].title)===norm(person.title))return person;
  const {title,url}=current[0];
  return {...person,title,matchedBuyerRole:'',buyerQualification:null,buyerRelevanceScore:0,sourceTitle:title,directoryTitle:title,publicNameUrl:url};
 });
}

export function reconcileDirectoryRoles(candidate,pages,profile,D){
 const current=currentDirectoryRoles(candidate.people,candidate,pages,D);
 if(!current.some((p,i)=>p!==candidate.people[i]))return;
 const pool=currentDirectoryRoles(candidate.buyerDiscovery.pool||[],candidate,pages,D);
 const ids=new Set(current.map(p=>p.id));
 const merged=[...current,...pool.filter(p=>!ids.has(p.id))];
 candidate.people=D.retainBuyerIdentities(merged,profile,candidate);
 candidate.buyerDiscovery.pool=pool;
}
