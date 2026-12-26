// node scripts/scout-shadow/replay-direct.mjs < private-export.json
// One workspace per invocation. Input {workspace, cases:[{domain,company,
// market,buyerRoles,pages,searches:[{query,rows}],expected:[profileURL]}]}.
// Supply direct page receipts and original Perplexity search rows only.
// Compare reports locally. Digests are sensitive too. Never commit exports.
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {officialStaffRoster} from '../../backend/src/website-contact-staff.js';
import {peopleRows,profileSearchParts} from '../../backend/src/linkedin-people-search.js';
import {readPublicProfilePeople} from '../../backend/src/public-profile-people.js';
const D=globalThis.LeadIntelDiscovery;
const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const slug=url=>String(url).match(/^https:\/\/(?:[a-z]{2,3}\.)?linkedin\.com\/in\/([^/?#\s]+)\/?(?:[?#].*)?$/i)?.[1]?.toLowerCase();
const count=(rows,field)=>rows.filter(p=>p[field]).length;

export function replayDirect({workspace,cases}){
 if(!workspace||!Array.isArray(cases)||!cases.length)throw Error('Missing replay scope');
 return cases.map(({domain,company,market,buyerRoles,pages=[],searches=[],expected=[]})=>{
  const candidate={domain,company,market,buyerRoles};
  if(!domain||!company||new Set(pages.map(p=>p.url)).size!==pages.length||pages.some(p=>p.sourceRead!==true||p.metadata?.source!=='direct-fallback'||
    p.scoutHold||p.navigationOnly||p.searchProvider||p.buyerSource==='firecrawl'||D.canonicalDomain(p.url)!==domain||!p.markdown||!Number.isFinite(Date.parse(p.extractedAt))))
   throw Error('Require dated direct employer receipts');
  const scope=hash(['direct-v1',workspace,candidate,'offline-buyer-comparison']);
  const contacts=D.discoverCompanyContacts(pages,candidate,[]);
  const roster=officialStaffRoster(pages,candidate,[],contacts);
  const versions=pages.map(p=>hash([scope,p.url,p.readerVersion,p.markdown,p.links]));
  const facts=[];
  for(const p of contacts){
   const source=pages.findIndex(page=>page.url===p.publicNameUrl);
   if(source<0)throw Error('Unbound source');
   for(const field of ['title','publicEmail','publicPhone','publicLinkedinUrl']){
    if(p[field])facts.push({field,source,observed:pages[source].extractedAt,id:hash([scope,p.publicNameUrl,p.publicName||p.name,field,p[field]])});
   }
  }
  const found=new Set(),past=new Set(),seen=new Set();
  for(const {query,rows} of searches){
   const parts=profileSearchParts(query);
   if(parts?.company!==company||!Array.isArray(rows)||rows.some(r=>r.searchProvider!=='perplexity'||r.buyerSource&&r.buyerSource!=='perplexity'||r.sourceRead||r.evidenceKind!=='search_excerpt'))
    throw Error('Require matching Perplexity excerpts');
   for(const row of rows)if(slug(row.url))seen.add(slug(row.url));
   const checked=readPublicProfilePeople([...pages,...peopleRows(rows,parts)],candidate);
   for(const person of checked.people)if(slug(person.publicLinkedinUrl))found.add(slug(person.publicLinkedinUrl));
   for(const person of checked.former)if(/\d{4}/.test(person.until))past.add(slug(person.url));
  }
  const keys=expected.map(slug);
  if(keys.some(k=>!k)||new Set(keys).size!==keys.length)throw Error('Provide distinct personal URLs');
  // Labels never enter extraction. A missing result is not a negative example.
  const comparisons=keys.map(k=>found.has(k)&&past.has(k)?'unresolved_conflict':found.has(k)?'matched':
   past.has(k)?'rejected_former':seen.has(k)?'unresolved':searches.length?'absent_from_index_results':'not_processed');
  return {domain,scope,versions,searchVersion:hash([scope,searches]),facts,
   roster:roster.map(p=>hash([scope,p.url,p.name,p.title])).sort(),contacts:contacts.length,
   emails:count(contacts,'publicEmail'),phones:count(contacts,'publicPhone'),linkedIn:count(contacts,'publicLinkedinUrl'),
   savedSearches:searches.length,currentProfiles:found.size,comparisons,networkSearches:0,firecrawlReads:0};
 });
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 console.log(JSON.stringify(replayDirect(JSON.parse(readFileSync(0,'utf8')))));
}
