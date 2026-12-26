import '../../customer/discovery-engine.js';
import {readPublicProfilePeople} from './public-profile-people.js';
const D=globalThis.LeadIntelDiscovery;
const identity=url=>D.normalizeLinkedInUrl(url).toLowerCase().replace(/^https?:\/\/(?:[a-z]{2,3}\.)?linkedin\.com/,'');
const norm=value=>String(value||'').trim().normalize('NFC').replace(/\s+/gu,' ').toLowerCase();
const ascii=value=>value.replace(/ø/g,'o').replace(/Ø/g,'O').replace(/å/g,'a').replace(/Å/g,'A').replace(/æ/g,'ae').replace(/Æ/g,'Ae');
const initial=word=>/^\p{L}\.$/u.test(word);
export function namedVariants(name){
 const parts=name.split(' ');
 if(parts.length!==3)return [name];
 return [...new Set([name,ascii(name),...(initial(parts[1])?[parts[0]+' '+parts[2]]:[])])];
}
// No additional requests. Only use an indexed heading corroborated by the
// title and the employer printed in that same header. An expanded initial
// remains a suggestion and must never carry verified identity evidence.
export function attachNamedVariants(candidate,rows,now){
 const company=norm(candidate.company);
 if(!/^(?:.{4,}) (?:a\/s|aps|asa|ab|as)$/.test(company))return;
 const pages=rows.filter(p=>p.sourceRead&&!p.scoutHold&&!p.archived&&!p.navigationOnly&&
  D.canonicalDomain(p.url)===candidate.domain);
 const profiles=rows.filter(p=>p.evidenceKind==='search_excerpt'&&typeof p.markdown==='string'&&/^https:\/\/(?:[a-z]{2,3}\.)?linkedin\.com\/in\/[^/?#\s]+\/?(?:[?#].*)?$/i.test(p.url));
 if(!profiles.length)return;
 const people=candidate.people||[];
 for(const person of people.slice(0,10)){
  if(person.publicLinkedinUrl||person.linkedin_url||person.public_linkedin_url||person.linkedinIdentityEvidence||
     person.linkedinProfileReview||person.linkedinConfirmedUrl||person.identityStatus!=='confirmed')continue;
  const name=person.publicName||person.name,parts=norm(name).split(' ');
  if(parts.length!==3||!D.hasFullBuyerName(name)||namedVariants(name).length===1)continue;
  const sameEnds=value=>{
   const words=norm(value).split(' ');
   return ascii(words[0])===ascii(parts[0])&&ascii(words.at(-1))===ascii(parts[2]);
  };
  if(people.some(other=>other!==person&&sameEnds(other.publicName||other.name)))continue;
  const page=pages.find(p=>p.url===person.publicNameUrl);
  const lines=String(page?.markdown||'').split(/\r?\n/).map(s=>norm(s.replace(/^#{1,6}\s+/,''))).filter(Boolean);
  const i=lines.indexOf(norm(name));
  if(i<0||norm(person.title)!==lines[i+1]||lines.filter(sameEnds).length!==1)continue;
  const matches=new Map(),conflicts=new Set();
  for(const row of profiles){
   const url=D.normalizeLinkedInUrl(row.url),body=row.markdown.replace(/\r/g,'');
   const [display,employer,...extra]=norm(row.title).replace(/\s*\|\s*linkedin$/,'').split(/ [–—-] /);
   if(!sameEnds(display))continue;
   if(readPublicProfilePeople([row],candidate,{D}).former.length||
      /(?:19|20)\d\d\s*[-–—]\s*(?:present|current|now|nu|heute|heden|nå)\b/iu.test(body)){
    conflicts.add(identity(url));continue;
   }
   if(extra.length||employer!==company)continue;
   const headings=[...body.matchAll(/^# ([^\n]{3,100})$/gm)].filter(m=>!m[1].endsWith('...'));
   if(headings.length!==1||norm(headings[0][1])!==display)continue;
   const header=body.slice(headings[0].index+headings[0][0].length).replace(/^## Se fælles forbindelser med [^\n]+$/gim,'').split(/^#{1,6}[ \t]+\S/m)[0];
   if(header.length>900||!header.split('\n').some(s=>norm(s)===company)||/\b(?:former|tidligere|retired)\b/i.test(header))continue;
   matches.set(url,display);
  }
  if(matches.size!==1)continue;
  const [url,display]=matches.entries().next().value;
  if(conflicts.has(identity(url))||people.some(p=>[p.publicLinkedinUrl,p.linkedin_url].some(u=>u&&identity(u)===identity(url))))continue;
  const words=display.split(' ');
  if(words.length!==3||words.some(w=>w.length<2||initial(w)))continue;
  const partial=initial(parts[1]);
  if(partial?parts[1][0]!==words[1][0]:ascii(norm(name))!==display)continue;
  person.publicLinkedinUrl=url;
  if(!partial)person.linkedinIdentityEvidence={name,url,organization:candidate.company,checkedAt:new Date(now).toISOString()};
 }
}
