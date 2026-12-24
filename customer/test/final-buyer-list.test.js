// The ten people a customer sees, checked from page to final list.
//
// Vesti Olsen lost two real people on 24 Dec 2026: a heading ("Mød ...") and a second copy of the managing director
// took their places. Every earlier check compared new code with old code, so a fault in both looked like "no change".
// This one compares with a list a person has checked. It fails when a company loses a real person, an address or a
// phone, or shows a heading, a stranger or one person twice.
//
// The pages were read from real Danish and German sites; every name, address, number and domain in them is invented.
// If a change makes a list better, check each new name against the page, then correct `expected` by hand.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import '../discovery-engine.js';
import {websiteStaffCards} from '../../backend/src/website-contact-staff.js';

const D=globalThis.LeadIntelDiscovery;
const companies=JSON.parse(fs.readFileSync(new URL('./fixtures/final-buyer-list.json',import.meta.url),'utf8'));
const profile={
 priorityOffers:'Workforce rental and steel manufacturing.',
 idealCustomer:'Main contractors, steel builders and industrial manufacturers that hire in skilled workers or buy steel work.',
 targetMarkets:'Denmark, Germany',
 decisionMakers:'Executive leadership; Procurement Director; CEO; Managing Director; Operations Director; Production Manager; HR Director; Procurement Manager; Project Manager; Technical Manager'
};

// The same steps, in the same order, as acquirePeople in backend/src/buyer-research-runner.js.
function finalBuyers(company){
 const candidate={company:company.company,domain:company.domain,website:'https://'+company.domain+'/',market:company.market,people:[],buyerDiscovery:{}};
 const pages=company.pages.map(page=>({...page,sourceRead:true,markdown:page.markdown.join('\n')})),read=[];
 for(const phase of new Set(pages.map(page=>page.phase))){
  const fresh=pages.filter(page=>page.phase===phase),found=candidate.buyerDiscovery;read.push(...fresh);
  found.companyContacts=D.discoverCompanyContacts(fresh,candidate,found.companyContacts||[]);
  candidate.people=D.matchPublicBuyerDetails(candidate.people,read,candidate.domain,candidate.company);
  const cards=fresh.filter(page=>D.canonicalDomain(page.url)===candidate.domain).flatMap(page=>websiteStaffCards(page,candidate,{includePartial:false}));
  const merged=D.mergeBuyerPool([...(found.pool||[]),...candidate.people],[...found.companyContacts,...cards],profile);
  const settled=D.reconcileBuyerEvidence({...candidate,people:merged},{trustedAgentSources:true});
  candidate.people=D.retainBuyerIdentities(settled.people,profile,candidate).slice(0,10);
  candidate.buyerDiscovery={...settled.buyerDiscovery,pool:settled.people.slice(0,30)};
 }
 return D.matchPublicBuyerDetails(candidate.people,read,candidate.domain,candidate.company)
  .map(person=>({name:person.publicName||person.name,title:person.title,email:person.publicEmail||'',phone:person.publicPhone||''}));
}
const digits=value=>String(value).replace(/\D/g,'');

for(const company of companies)test(`final list of buyers · ${company.id}`,()=>{
 const shown=finalBuyers(company),byName=new Map(shown.map(person=>[person.name,person])),faults=[];
 const text=company.pages.flatMap(page=>page.markdown).join('\n'),numbers=digits(text);
 for(const person of company.expected){
  const now=byName.get(person.name);
  if(!now){faults.push(`lost a real person: ${person.name} (${person.title})`);continue;}
  if(person.email&&now.email!==person.email)faults.push(`${person.name}: e-mail ${person.email} became ${now.email||'empty'}`);
  if(person.phone&&digits(now.phone)!==digits(person.phone))faults.push(`${person.name}: phone ${person.phone} became ${now.phone||'empty'}`);
 }
 for(const person of shown){
  if(!company.expected.some(known=>known.name===person.name))faults.push(`shows someone who is not on the checked list: ${person.name} (${person.title})`);
  if(person.email&&!text.toLowerCase().includes(person.email.toLowerCase()))faults.push(`${person.name}: e-mail is not printed on the page: ${person.email}`);
  if(person.phone&&!numbers.includes(digits(person.phone)))faults.push(`${person.name}: phone is not printed on the page: ${person.phone}`);
 }
 if(byName.size!==shown.length)faults.push('shows one name twice');
 const mails=shown.map(person=>person.email.toLowerCase()).filter(Boolean);
 if(new Set(mails).size!==mails.length)faults.push('shows one mailbox twice');
 assert.deepEqual(faults,[],company.why);
});

test('the checked lists cover Danish and German companies and hold no unchecked blanks',()=>{
 assert.ok(companies.filter(company=>company.market==='Denmark').length>=8);
 assert.ok(companies.filter(company=>company.market==='Germany').length>=6);
 for(const company of companies)assert.ok(company.expected.length>0&&company.expected.every(person=>person.name&&person.title),company.id);
});
