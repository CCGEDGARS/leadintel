const test=require('node:test');
const assert=require('node:assert/strict');
const D=require('../discovery-engine.js');
const P=require('../profile-engine.js');
const candidate={company:'Amber Metal',domain:'ambermetal.lv',market:'Latvia'};
const record={url:'https://www.firmas.lv/en/companies/amber-metal',title:'Amber Metal, SIA | Firmas.lv',sourceRead:true,verifiedAt:new Date().toISOString()};
const intro='Amber Metal produces and installs fabricated metal structures at its factory in Latvia. The registered company website is https://ambermetal.lv/. ';
const facts=(brief,text,overrides={})=>D.projectFactChecks({...candidate,evidence:[{...record,text:intro+text,...overrides}]},{projectFactRules:D.projectFactRules(brief)});
test('any of the twelve answers can request country sources, independent of the Setup brief',()=>{
 for(const field of P.QUESTION_IDS){
  const rules=D.projectFactRules('',{[field]:'Prefer 30–250 employees'});
  assert.equal(rules.length,1,field);assert.equal(rules[0].mandatory,false,field);
  const queries=D.buildCandidateVerificationQueries([candidate],{projectFactRules:rules});
  assert.match(queries.at(-1).query,/firmas\.lv.*lursoft\.lv/);
  assert.match(D.localBusinessQuery('Other Company','Denmark',rules),/virk\.dk/);
  assert.match(D.localBusinessQuery('Other Company','Peru',rules),/Peru.*national business register/);
 }
 assert.match(D.buildCandidateVerificationQueries([candidate],{}).at(-1).query,/business news/);
 assert.deepEqual(D.projectFactRules('We employ 45 people.'),[]);
});
test('missing preferred figures are neutral, mandatory gaps need verification, and only an established hard mismatch disqualifies',()=>{
 for(const mandatory of [true,false]){
  const brief=(mandatory?'Must have':'Prefer')+' 30–250 employees',profile={projectFactRules:D.projectFactRules(brief)};
  for(const [text,status] of [['','unknown'],['Employees: 30','match'],['Employees: 250','match'],['Employees: 251','mismatch']]){
   const item={...candidate,evidence:[{...record,text:intro+text}]};
   const q=D.assessCompanyQualification(item,profile);
   assert.equal(q.projectChecks[0].status,status);
   assert.equal(q.gaps.some(g=>/Headcount/.test(g)),mandatory&&status!=='match');
   assert.equal(D.companyEvidencePlan(item,profile).hardFailure,mandatory&&status==='mismatch');
   assert.equal(q.preferenceMatches,Number(!mandatory&&status==='match'));
  }
 }
 const profile={projectFactRules:D.projectFactRules('',{exclusions:'Exclude fewer than 30 employees'}),exclusions:'Exclude fewer than 30 employees'};
 const item={...candidate,evidence:[{...record,text:intro+'Employees: 50'}]};
 assert.equal(D.evaluateExclusions(item,profile.exclusions,profile.projectFactRules).status,'clear');
 assert.equal(D.assessCompanyQualification(item,profile).projectChecks[0].status,'match');
});
test('local record must be read and match both the entity and website, and turnover needs a year and comparable currency',()=>{
 const brief='Prefer EUR 10–100 million turnover';
 for(const text of ['Revenue 2025: EUR 24 million.','Turnover: EUR 24 million (2025).','Annual turnover 2025: 24,000,000 EUR.']){
  const [check]=facts(brief,text);assert.equal(check.status,'match',text);assert.equal(check.evidence.url,record.url);assert.match(check.evidence.quote,/2025/);
 }
 for(const [text,changes] of [['Turnover: EUR 24 million.',{}],['Turnover 2025: DKK 24 million.',{}],['Forecast turnover 2025: EUR 24 million.',{}],['Turnover 2025: EUR 24 million.',{title:'Amber Metal Coating SIA | Firmas.lv'}],['Turnover 2025: EUR 24 million.',{sourceRead:false}],['Turnover 2025: EUR 24 million.',{url:'https://another.example'}]]){
  assert.equal(facts(brief,text,changes)[0].status,'unknown');
 }
 const conflict='Turnover 2025: EUR 12 million. Turnover 2025: EUR 150 million.';
 assert.equal(facts(brief,conflict)[0].status,'unknown');
});
test('a matching directory page survives search normalization and merging and a saved match avoids another directory query',()=>{
 const profile={projectFactRules:D.projectFactRules('Prefer 30–250 employees')};
 const [query]=D.buildCandidateVerificationQueries([{...candidate,verificationFocus:'business-facts'}],profile);
 const hits=D.normalizeCompanySearchResults({data:[{...record,markdown:intro+' Employees: 52.'}]},query);
 assert.equal(hits.length,1);
 const [merged]=D.buildPotentialCompanyCandidates(hits,profile,{});
 assert.ok(merged);
 assert.equal(D.projectFactChecks(merged,profile)[0].status,'match');
 assert.ok(!D.buildCandidateVerificationQueries([merged],profile).some(q=>q.businessFacts));
});
test('discovery searches for the commercial audience before verifying size, including in saving mode',()=>{
 const idealCustomer='industrial fabricators with 30–250 employees';
 const profile={idealCustomer,targetMarkets:'Latvia',projectFactRules:D.projectFactRules(idealCustomer)};
 const initial=D.buildDiscoveryQueries(profile,{},3);
 assert.ok(initial.length);assert.ok(initial.some(q=>/fabricators/i.test(q.query)));
 assert.ok(initial.every(q=>!/\b(?:250|employees)\b/i.test(q.query)));
 assert.ok(D.buildCandidateVerificationQueries([candidate],profile,{},1,{includeIndependent:false}).some(q=>q.businessFacts));
});
test('ambiguous ranges, foreign-group figures and estimates cannot prove a mandatory mismatch',()=>{
 const brief='Must have EUR 10–100 million turnover';
 assert.equal(facts(brief,'Turnover 2025: EUR 8–40 million.')[0].status,'unknown');
 const employeeBrief='Must have 30–250 employees';
 assert.equal(facts(employeeBrief,'Employees: 20–60.')[0].status,'unknown');
 assert.equal(facts(employeeBrief,'Our client headcount: 5.',{url:'https://ambermetal.lv/about'})[0].status,'unknown');
 assert.equal(facts(employeeBrief,'Our group has 400 employees.',{url:'https://ambermetal.lv/about'})[0].status,'unknown');
});
test('verified preference breaks a fit-score tie without displacing a stronger company with an unknown figure',()=>{
 const row=(domain,score,preferenceMatches)=>({domain,company:domain,qualification:{score,preferenceMatches,commercial:{},eligible:true}});
 const candidates=[row('aaa.lv',80,0),row('bbb.lv',80,1),row('ccc.lv',91,0)];
 assert.deepEqual(D.rankCompanyResults({candidates}).rows.map(r=>r.key),['ccc.lv','bbb.lv','aaa.lv']);
});
test('year-column register tables survive the normal search, merge and reload path',()=>{
 const profile={projectFactRules:D.projectFactRules('Prefer 30–250 employees')};
 const [query]=D.buildCandidateVerificationQueries([{...candidate,verificationFocus:'business-facts'}],profile);
 const header='| 2025 | 2024 | 2023 |',row='Average employees count | 255 | 245 | 250';
 const markdown=['General information',intro,header,'--- | --- | --- | ---',row].join('\n');
 const hits=D.normalizeCompanySearchResults({data:[{...record,markdown}]},query);
 const [merged]=D.buildPotentialCompanyCandidates(hits,profile,{});
 const q=D.projectFactChecks(D.normalizeDiscoveryState({potentialMatches:[merged]}).potentialMatches[0],profile);
 assert.equal(q[0].status,'mismatch');assert.match(q[0].evidence.quote,/2025.*255/);
 const [missing]=facts('Prefer 30–250 employees','\n'+markdown.replace(row,'Average employees count | — | 245 | 250'));
 assert.equal(missing.status,'unknown');
});
test('a size limit scoped to a subset of companies never becomes a hard rule for every company',()=>{
 // Ercon Denmark, 12 Dec 2026: "Non-contractor companies with over 250 employees" in the exclusions rejected NCC and Aarsleff.
 for(const text of ['Non-contractor companies with over 250 employees','Exclude companies with over 250 employees, except contractors','Fabricators: over 250 employees','For these second-priority companies: more than 250 employees']){
  const rules=D.projectFactRules('',{exclusions:text});
  assert.equal(rules.length,1,text);
  assert.equal(rules[0].mandatory,false,text);
  assert.ok(rules[0].scoped,text);
  const profile={projectFactRules:rules,exclusions:text};
  const big={...candidate,evidence:[{...record,text:intro+'Employees: 900'}]};
  assert.equal(D.companyEvidencePlan(big,profile).hardFailure,false,text);
  assert.equal(D.evaluateExclusions(big,text,rules).violations.length,0,text);
  const check=D.assessCompanyQualification(big,profile).projectChecks[0];
  assert.equal(check.status,'mismatch',text);
  assert.match(check.detail,/Outside preference \(only for /,text);
  // Ercon, 15 Dec 2026: "For these second-priority companies…" rendered as "(only for For these…)".
  assert.doesNotMatch(check.detail,/only for for\b/i,text);
 }
 for(const text of ['Companies with over 250 employees','Exclude fewer than 30 employees','Company size: over 250 employees']){
  const rules=D.projectFactRules('',{exclusions:text});
  assert.equal(rules[0].mandatory,true,text);assert.equal(rules[0].scoped,undefined,text);
 }
});
test('emphasis and requirement headings keep a size rule mandatory',()=>{
 for(const text of ['Non-negotiable: must have at most 250 employees','Employee count: must have at most 250 employees','Hard requirements: must have at most 250 employees','Target companies: must have at most 250 employees']){
  const rules=D.projectFactRules('',{ideal_customer:text});
  assert.equal(rules[0].mandatory,true,text);assert.equal(rules[0].scoped,undefined,text);
  const big={...candidate,evidence:[{...record,text:intro+'Employees: 900'}]};
  assert.equal(D.companyEvidencePlan(big,{projectFactRules:rules}).hardFailure,true,text);
 }
});
