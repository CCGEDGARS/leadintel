import '../../customer/discovery-engine.js';
import {readPublicProfilePeople} from './public-profile-people.js';
const D=globalThis.LeadIntelDiscovery;
const key=v=>String(v||'').trim().normalize('NFC').replace(/\s+/g,' ').toLowerCase();
const id=u=>key(D.normalizeLinkedInUrl(u)).split('/in/')[1]?.split(/[/?#]/)[0];
const active=r=>!r.scoutHold&&!r.archived&&!r.navigationOnly;
// A two-part name and an employer in the result heading can suggest a link
// for an existing staff card. They cannot establish employment or a role.
export function suggestStaffProfiles(candidate,rows,now){
 const company=key(candidate.company),people=candidate.people||[];
 if(!company.includes(' ')||company.length<5||!candidate.domain)return;
 const pages=rows.filter(r=>active(r)&&r.sourceRead===true&&r.evidenceKind!=='search_excerpt'&&
  /^https:\/\//i.test(r.url)&&D.canonicalDomain(r.url)===candidate.domain&&
  now>=Date.parse(r.extractedAt)&&now-Date.parse(r.extractedAt)<30*86400000);
 const profiles=rows.filter(r=>active(r)&&/^https:\/\/(?:[a-z]{2,3}\.)?linkedin\.com\/in\/[^/?#\s]+\/?(?:[?#].*)?$/i.test(r.url));
 if(!profiles.length)return;
 for(const p of people.slice(0,10)){
  if(p.identityStatus!=='confirmed'||!p.title||p.publicLinkedinUrl||p.linkedin_url||p.public_linkedin_url||
     p.linkedinIdentityEvidence||p.linkedinConfirmedUrl||p.linkedinProfileReview)continue;
  const name=key(p.publicName||p.name);
  if(!/^\p{L}[\p{L}'’-]+ \p{L}[\p{L}'’-]+$/u.test(name)||!D.hasFullBuyerName(p.publicName||p.name)||
     people.some(q=>q!==p&&key(q.publicName||q.name)===name))continue;
  const page=pages.find(r=>r.url===p.publicNameUrl);
  const lines=String(page?.markdown||'').split(/\r?\n/).map(s=>key(s.replace(/^#{1,6}\s+/,''))).filter(Boolean);
  if(lines.filter(s=>s===name).length!==1||lines[lines.indexOf(name)+1]!==key(p.title))continue;
  const heading=name+' - '+company;
  const matches=profiles.filter(r=>r.evidenceKind==='search_excerpt'&&key(r.title).replace(/\s*\|\s*linkedin$/,'').replace(/ [–—] /g,' - ')===heading);
  const ids=new Set(matches.map(r=>id(r.url)));
  if(ids.size!==1)continue;
  const [slug]=ids;
  if(!slug||people.some(q=>[q.publicLinkedinUrl,q.linkedin_url,q.linkedinConfirmedUrl,q.public_linkedin_url].some(u=>u&&id(u)===slug)))continue;
  const related=profiles.filter(r=>id(r.url)===slug);
  if(related.some(r=>/\b(?:former|tidligere|retired|previously)\b/i.test([r.title,r.description,r.markdown].join(' '))||
    readPublicProfilePeople([r],candidate,{D}).former.length||r.title&&!matches.includes(r)))continue;
  const url=D.normalizeLinkedInUrl(matches[0].url);
  // The explicit conflict flag hides even independently sourced phones.
  // A URL without identity evidence is a suggestion under the shared policy.
  const next={...p,publicLinkedinUrl:url};
  if(D.linkedInVerification(next,candidate).status!=='review_required')continue;
  const before=D.confirmedBuyerContactData(candidate,p,{now});
  const after=D.confirmedBuyerContactData(candidate,next,{now});
  if(before.email!==after.email||before.phone!==after.phone||after.linkedin)continue;
  p.publicLinkedinUrl=url;
 }
}
