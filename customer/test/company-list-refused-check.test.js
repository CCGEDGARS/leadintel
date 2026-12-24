const test=require('node:test'),assert=require('node:assert/strict'),M=require('../company-lists.js');
const now=Date.parse('2026-12-01T12:00:00Z');
// Read on 1 Dec 2026: in 19 company lists of one workspace 385 answers the model had given in full were refused by the
// evidence check, and every one of them was recorded with the same sentence ("Identity, market, selected signal or
// commercial-fit evidence is incomplete"). Which check refused an answer could only be found by replaying it by hand.
// The check that refuses an answer names itself, so a finished list shows where its companies were lost.
// Every name below is invented.
function workspace(){return {website:'https://seller.example/',targetMarkets:['Denmark'],answers:{priority_offers:'Workforce and steel manufacturing',ideal_customer:'Steel manufacturing companies',exclusions:'Food and Pharma industries'},market:{icps:[{id:'icp-core',type:'core',name:'Core',active:true,description:'Steel manufacturing companies'}],signals:[],opportunities:[]}};}
const config=()=>M.configuration({profileIds:['icp-core'],profileMode:'any',signalMode:'off',count:10,markets:['Denmark']},M.options(workspace()));
const url='https://eksempel-industries.example/',sentence='Eksempel Industries is a Danish heavy steel manufacturing company based in Hobro, Denmark.';
const page={url,text:'Eksempel Industries A/S | Heavy Steel Fabrication\n'+sentence+'\nWe produce complex steel structures.\nVaerksvej 5\nDK-9500 Hobro',readAt:'2026-12-01T10:00:00Z'};
const listing={url:'https://katalog.example/staal',text:'Steel companies in Jutland.\nA fabricator has its works in Hobro, Denmark.',readAt:'2026-12-01T10:00:00Z'};
const answer=(change={})=>({company:'Eksempel Industries',website:url,identity:{url,quote:sentence},location:{market:'Denmark',label:'Hobro',url,quote:sentence},commercialFit:{status:'supported',url,quote:sentence,reason:'Heavy steel fabrication at its own works.'},profileMatches:[{profileId:'icp-core',url,quote:sentence,strength:85,reason:'A steel manufacturing company.'}],...change});
const check=(change,pages=[page,listing])=>M.refusedCheck(answer(change),config(),pages,now);

test('an answer that passes has no refused check',()=>{
 assert.ok(M.assess(answer(),config(),[page],now));
 assert.equal(check({}),'');
});

test('the check that refuses an answer names itself',()=>{
 const cases={
  company_or_website_missing:{company:''},
  own_or_reference_site:{website:'https://seller.example/'},
  excluded:{excluded:true},
  identity_page_not_read:{identity:{url:'https://eksempel-industries.example/om-os',quote:'Eksempel Industries was founded in Hobro in 1962.'}},
  identity_quote_too_short:{identity:{url,quote:'Eksempel'}},
  identity_quote_not_on_page:{identity:{url,quote:'Eksempel Industries is a Danish steel company.'}},
  identity_other_domain:{identity:{url:listing.url,quote:'A fabricator has its works in Hobro, Denmark.'}},
  identity_not_named:{company:'Eksempel Holding',identity:{url,quote:'We produce complex steel structures.'}},
  location_page_not_read:{location:{market:'Denmark',label:'Hobro',url:'https://eksempel-industries.example/kontakt',quote:'Visit the works at Hobro harbour.'}},
  location_quote_too_short:{location:{market:'Denmark',label:'Hobro',url,quote:'Hobro'}},
  location_quote_not_on_page:{location:{market:'Denmark',label:'Hobro',url,quote:'The works are in Hobro, Denmark.'}},
  location_not_attributed:{location:{market:'Denmark',label:'Hobro',url:listing.url,quote:'A fabricator has its works in Hobro, Denmark.'}},
  market_not_selected:{location:{market:'Sweden',label:'Hobro',url,quote:sentence}},
  location_label_missing:{location:{market:'Denmark',label:'',url,quote:sentence}},
  location_label_not_in_quote:{location:{market:'Denmark',label:'Aalborg',url,quote:sentence}},
  commercial_quote_not_on_page:{commercialFit:{status:'supported',url,quote:'We build offshore foundations in steel.',reason:'Steel.'}},
  commercial_not_supported:{commercialFit:{status:'unclear',url,quote:sentence,reason:'Steel.'}},
  commercial_reason_missing:{commercialFit:{status:'supported',url,quote:sentence,reason:''}},
  profile_no_answer:{profileMatches:[]},
  profile_quote_not_on_page:{profileMatches:[{profileId:'icp-core',url,quote:'A steel manufacturing company in Denmark.',strength:85,reason:'Steel.'}]},
  profile_not_attributed:{profileMatches:[{profileId:'icp-core',url:listing.url,quote:'A fabricator has its works in Hobro, Denmark.',strength:85,reason:'Steel.'}]},
  profile_reason_missing:{profileMatches:[{profileId:'icp-core',url,quote:sentence,strength:85,reason:''}]},
  profile_strength_invalid:{profileMatches:[{profileId:'icp-core',url,quote:sentence,strength:0,reason:'Steel.'}]},
 };
 for(const [expected,change] of Object.entries(cases)){
  assert.equal(M.assess(answer(change),config(),[page,listing],now),null,expected+' is refused');
  assert.equal(check(change),expected);
 }
});

test('naming the check changes no verdict and leaves the answer as it was',()=>{
 const raw=answer({company:'Eksempel Holding',identity:{url,quote:'We produce complex steel structures.'}}),before=JSON.stringify(raw);
 assert.equal(M.refusedCheck(raw,config(),[page],now),'identity_not_named');
 assert.equal(JSON.stringify(raw),before);
 assert.equal(M.refusedCheck(null,config(),[page],now),'company_or_website_missing','no answer at all');
});

// Denmark trials 2 and 3 (22-23 Dec 2026): the grader attached a true quote to another page of the same site, and the
// answer was refused as "page not read" or "quote not on page". The proof moves to the read page that holds the quote.
test('a true quote attached to the wrong page of the same site counts on the page that holds it',()=>{
 const moved=M.assess(answer({identity:{url:'https://eksempel-industries.example/om-os',quote:sentence},location:{market:'Denmark',label:'Hobro',url:'https://eksempel-industries.example/kontakt',quote:'DK-9500 Hobro'}}),config(),[page,listing],now);
 assert.ok(moved);assert.equal(moved.identity.url,url);assert.equal(moved.identity.quote,sentence);
 const about={url:'https://eksempel-industries.example/om-os',text:'About us. Founded in 1962.',readAt:page.readAt};
 assert.ok(M.assess(answer({identity:{url:about.url,quote:sentence}}),config(),[about,page],now),'quote not on the cited read page, on another read page of the site');
 // A quote that only another site's page holds does not move to the company, and no read page means no proof.
 assert.equal(check({identity:{url:'https://eksempel-industries.example/om-os',quote:'A fabricator has its works in Hobro, Denmark.'}}),'identity_page_not_read');
 assert.equal(check({location:{market:'Denmark',label:'Hobro',url:'https://other.example/x',quote:'DK-9500 Hobro'}}),'location_page_not_read');
});

// Denmark test 8 (24 Dec 2026) kept a company on its own postal address as the proof that it fits. Names are invented.
test('a postal address or a phone number is no proof of what a company does',()=>{
 const text='Eksempel Industries A/S ⋅ Tolderlundsvej 106 ⋅ 5000 Odense C\nTlf. +45 66 12 34 56 | CVR-nr. 12 34 56 78 | info@eksempel-industries.example\nVærkstedsvej 5 9500 Hobro\nFremstilling\nHovedentreprenør\n– Stålkonstruktioner, 5000 Odense C\nByggeri siden 1987\nVi har 120 medarbejdere, 9500 Hobro\n'+sentence;
 const pages=[{...page,text}],fit=quote=>({commercialFit:{status:'supported',url,quote,reason:'Steel.'}});
 const contacts=['Eksempel Industries A/S ⋅ Tolderlundsvej 106 ⋅ 5000 Odense C','Tlf. +45 66 12 34 56 | CVR-nr. 12 34 56 78 | info@eksempel-industries.example','Værkstedsvej 5 9500 Hobro'];
 for(const quote of contacts){
  const kept=M.assess(answer(fit(quote)),config(),pages,now);
  assert.equal(kept?.commercialFit.quote,sentence,'the activity quoted in the same answer is the proof: '+quote);
  const profileMatches=[{profileId:'icp-core',url,quote,strength:85,reason:'Steel.'}];
  assert.equal(check({...fit(quote),profileMatches},pages),'commercial_contact_only',quote);
  assert.equal(check({profileMatches},pages),'profile_contact_only',quote);
 }
 for(const quote of ['Hovedentreprenør','– Stålkonstruktioner, 5000 Odense C','Byggeri siden 1987','Vi har 120 medarbejdere, 9500 Hobro'])
  assert.equal(M.assess(answer(fit(quote)),config(),pages,now)?.commercialFit.quote,quote.replace(/\s+/g,' '),'a quote that says anything else stays: '+quote);
});

test('the same holds for a company that is no producer',()=>{
 const site='https://eksempel-advokater.example/',about='Eksempel Advokater rådgiver virksomheder om entrepriseret i Danmark.';
 const pages=[{url:site,text:'Eksempel Advokater\nBredgade 12, 1260 København K\n'+about,readAt:page.readAt}],at={url:site,quote:about};
 const raw=answer({company:'Eksempel Advokater',website:site,identity:at,location:{market:'Denmark',label:'Danmark',...at},commercialFit:{status:'supported',url:site,quote:'Bredgade 12, 1260 København K',reason:'Law firm.'},profileMatches:[{profileId:'icp-core',...at,strength:85,reason:'Law firm.'}]});
 assert.equal(M.assess(raw,config(),pages,now)?.commercialFit.quote,about);
});
