const test=require('node:test'),assert=require('node:assert/strict');
const D=require('../discovery-engine.js'),P=require('../additional-contact-policy.js'),fixture=require('./fixtures/manual-paid-company.cjs');

// A company-list row as the list hands it to Buyers ("Find buyers →"). Field shape recorded from a live
// workspace on 30 November 2026 (reviewed list row, score 82); company and quotes replaced with the
// controlled fixture company.
const NOW=Date.now(),day=86400000,iso=offset=>new Date(NOW+offset).toISOString(),REVIEWED=iso(-5*day);
const listRow=(over={})=>({company:'Nordic',website:'https://nordic.se/',domain:'nordic.se',location:'Västerås',market:'Sweden',
 identity:{url:'https://nordic.se/',quote:'Nordic is your partner for the production of steel structures.',readAt:REVIEWED},
 locationEvidence:{url:'https://nordic.se/',quote:'Industrigatan 6 SE-721 30 Västerås',readAt:REVIEWED},
 commercialFit:{url:'https://nordic.se/',quote:'We have modern production facilities and manufacture custom steel components.',status:'supported',buyingIntent:'unconfirmed'},
 checkedAt:iso(-5*day-6000),buyingIntent:'unconfirmed',fitScore:82,score:82,
 quality:{version:'20261119-profiles-signals-v3',status:'reviewed',checkedAt:REVIEWED,checks:['identity','market','selected_profiles','commercial_fit'],sourceCount:1},...over});
// What discovery-ui.js builds from a list row: no qualification, the match quote as an excerpt, the row itself.
const fromList=(row=listRow())=>{const {candidate,profile}=fixture();delete candidate.researchedAt;delete candidate.qualification;
 candidate.qualified=false;candidate.qualificationGaps=['List relevance is not confirmed buying intent'];
 candidate.evidence=[{url:'https://nordic.se/',excerpt:'We manufacture steel structures.',sourceRead:true}];candidate.companyListEvidence=row;
 return {candidate,profile};};
const assess=(candidate,profile)=>D.assessCompanyQualification(candidate,profile,{},{},NOW);
const LIST_GAPS=['Verify company identity with readable official evidence','Verify target-market presence','Verify commercial fit to the confirmed offers','Refresh company verification'];

test('a reviewed company-list row is the company verification Buyers uses',()=>{
 const {candidate,profile}=fromList(),q=assess(candidate,profile);
 for(const gap of LIST_GAPS)assert.equal(q.gaps.includes(gap),false,gap);
 assert.deepEqual(q.gaps,['Verify a specific purchasing application for a confirmed offer']);
 assert.equal(q.eligible,false);assert.equal(q.automaticEligible,false);
 assert.equal(q.researchedAt,REVIEWED);assert.equal(q.companyScore,82);
 assert.deepEqual(q.companyListReview,{score:82,checkedAt:REVIEWED,version:'20261119-profiles-signals-v3'});
});

test('without a list review the same candidate keeps every company gap',()=>{
 const {candidate,profile}=fromList();delete candidate.companyListEvidence;const q=assess(candidate,profile);
 for(const gap of LIST_GAPS)assert.equal(q.gaps.includes(gap),true,gap);
 assert.equal(q.companyListReview,undefined);assert.equal(q.companyScore,null);
});

test('only a fresh, reviewed row of the same company and market counts',()=>{
 const refused=[
  row=>row.quality.status='incomplete',
  row=>row.quality.checks=['identity','selected_profiles','commercial_fit'],
  row=>row.quality.checks=['identity','market','selected_profiles'],
  row=>row.identity.url='https://directory.example/nordic',
  row=>row.identity.quote='',
  row=>delete row.locationEvidence,
  row=>row.commercialFit.status='unsupported',
  row=>{row.fitScore=79;row.score=79;},
  row=>row.quality.checkedAt=iso(-31*day),
  row=>row.quality.checkedAt=iso(5*day),
  row=>{row.domain='other.se';row.website='https://other.se/';},
  row=>row.market='Norway'
 ];
 for(const mutate of refused){
  const row=listRow();mutate(row);const {candidate,profile}=fromList(row),q=assess(candidate,profile);
  assert.equal(D.companyListReview(candidate,NOW),null,String(mutate));
  assert.equal(q.gaps.includes('Verify company identity with readable official evidence'),true,String(mutate));
  assert.equal(q.companyListReview,undefined,String(mutate));
 }
 assert.deepEqual(D.companyListReview(fromList().candidate,NOW),{score:82,checkedAt:REVIEWED,version:'20261119-profiles-signals-v3'});
});

test('known exclusions and other company rules still apply to a list-reviewed company',()=>{
 const {candidate,profile}=fromList();
 assert.equal(assess({...candidate,lifecycle_status:'customer'},profile).automaticGaps.includes('CRM lifecycle blocks automatic prospecting'),true);
 const reference=assess(candidate,{...profile,referenceDomains:['nordic.se']});
 assert.equal(reference.gaps.includes('Seller or reference customer cannot be a new prospect'),true);
 const outside=assess(candidate,{...profile,targetMarkets:'Norway'});
 assert.equal(outside.gaps.includes('Company market is outside the selected target markets'),true);
});

test('the list review survives saving and reloading the Buyers selection; the raw row does not',()=>{
 const {candidate}=fromList(),saved=D.normalizeDiscoveryState({selectedProspects:[candidate]}).selectedProspects[0];
 assert.equal(saved.companyListEvidence,undefined);
 assert.deepEqual(Object.keys(saved.companyListReview).sort(),['checkedAt','checks','commercialFit','domain','identity','locationEvidence','market','score','status','version']);
 assert.deepEqual(D.companyListReview(saved,NOW),{score:82,checkedAt:REVIEWED,version:'20261119-profiles-signals-v3'});
 const again=D.normalizeDiscoveryState({selectedProspects:[saved]}).selectedProspects[0];
 assert.deepEqual(again.companyListReview,saved.companyListReview);
 assert.equal(D.normalizeDiscoveryState({selectedProspects:[{...candidate,companyListEvidence:undefined}]}).selectedProspects[0].companyListReview,undefined);
});

test('an explicit manual paid lookup may start for a list-reviewed company; automatic paid search may not',()=>{
 const {candidate,profile}=fromList();candidate.qualification=assess(candidate,profile);
 const person=candidate.people[0],options={provider:'treg'};
 const manual=P.readiness(candidate,person,options);
 assert.equal(manual.eligible,true,manual.reason);assert.equal(manual.manualFitPending,true);
 assert.equal(P.readiness(candidate,person,{...options,automatic:true}).eligible,false);
 // The discovery-version recheck flag belongs to the discovery run; the list review carries its own date.
 candidate.needsRecheck=true;assert.equal(P.readiness(candidate,person,options).eligible,true);
 assert.equal(P.readiness(candidate,person,{...options,automatic:true}).eligible,false);
 // Buyer-level rules are untouched.
 for(const mutate of [c=>c.people[0].emailResearch.status='partial',c=>c.people[0].contactResearch.checks.direct_email.status='pending',c=>c.people[0].organization='Different Employer',c=>c.lifecycle_status='suppressed',c=>c.qualification.gaps.push('Company excluded by approved rules: prohibited industry')]){
  const next=fromList();next.candidate.qualification=assess(next.candidate,next.profile);mutate(next.candidate);
  assert.equal(P.readiness(next.candidate,next.candidate.people[0],options).eligible,false,String(mutate));
 }
});

test('a recheck flag still blocks a company without a list review',()=>{
 const {candidate}=fixture();candidate.needsRecheck=true;
 assert.equal(P.readiness(candidate,candidate.people[0],{provider:'treg'}).eligible,false);
});

test('legacy size exclusions add no Buyers gate and leave required purchasing evidence open',()=>{
 const {candidate,profile}=fromList(),before=assess(candidate,profile);
 const exclusions='Companies with less than 30 employees. Companies with less than EUR 3 million turnover.';
 const after=assess(candidate,{...profile,exclusions,projectFactRules:D.projectFactRules('',{exclusions})});
 for(const key of ['companyScore','gaps','eligible','automaticEligible'])assert.deepEqual(after[key],before[key],key);
 assert.equal(after.eligible,false);
});
