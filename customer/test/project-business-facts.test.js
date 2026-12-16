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
test('size remains reference only, including mandatory wording and verified mismatches',()=>{
 for(const mandatory of [true,false]){
  const brief=(mandatory?'Must have':'Prefer')+' 30–250 employees',profile={projectFactRules:D.projectFactRules(brief)};
  for(const [text,status] of [['','unknown'],['Employees: 30','match'],['Employees: 250','match'],['Employees: 251','mismatch']]){
   const item={...candidate,evidence:[{...record,text:intro+text}]};
   const q=D.assessCompanyQualification(item,profile);
   assert.equal(q.projectChecks[0].status,status);
   assert.equal(q.gaps.some(g=>/Headcount/.test(g)),false);
   assert.equal(D.companyEvidencePlan(item,profile).hardFailure,false);
   assert.equal(q.preferenceMatches,0);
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
  assert.equal(D.evaluateExclusions(big,text,rules).status,'clear',text);
  const check=D.assessCompanyQualification(big,profile).projectChecks[0];
  assert.equal(check.status,'mismatch',text);
  assert.match(check.detail,/(?:preferred|avoided) (?:for|except) .* · Outside preference$/,text);
  // Ercon, 15 Dec 2026: "For these second-priority companies…" rendered as "(only for For these…)";
  // 16 Dec: the scope now reads as part of the rule, never as a bracketed afterthought.
  assert.doesNotMatch(check.detail,/only for|for for\b|for these\b|\(/i,text);
 }
 for(const text of ['Companies with over 250 employees','Exclude fewer than 30 employees','Company size: over 250 employees']){
  const rules=D.projectFactRules('',{exclusions:text});
  assert.equal(rules[0].mandatory,true,text);assert.equal(rules[0].scoped,undefined,text);
 }
});
test('preserve the recorded requirement but never enforce a size threshold',()=>{
 for(const text of ['Non-negotiable: must have at most 250 employees','Employee count: must have at most 250 employees','Hard requirements: must have at most 250 employees','Target companies: must have at most 250 employees']){
  const rules=D.projectFactRules('',{ideal_customer:text});
  assert.equal(rules[0].mandatory,true,text);assert.equal(rules[0].scoped,undefined,text);
  const big={...candidate,evidence:[{...record,text:intro+'Employees: 900'}]};
  assert.equal(D.companyEvidencePlan(big,{projectFactRules:rules}).hardFailure,false,text);
 }
});

test('third-person, approximate and Danish headcount statements on the company site are read (Nordisk Staal, 16 Dec 2026)',()=>{
 const answers={ideal_customer:'Second priority: Metalworking companies. For these second-priority companies: mid-size, more than 30 and less than 250 employees, more than 3 million and less than 150 million turnover.',exclusions:'Companies with less than 30 employees. Companies with less than 3 million turnover.'};
 const profile={projectFactRules:D.projectFactRules('',answers)};
 const site=(company,text,url='https://example.dk/en/about-us/')=>D.projectFactChecks({company,domain:'example.dk',market:'Denmark',evidence:[{url,title:company,text,sourceRead:true}]},profile);
 const nordisk=site('Nordisk Staal','Nordisk Staal A/S on April 1, 2003 started up with 20 employees. Today, Nordisk Staal has grown and there are approximately 50-55 employees.');
 const heads=nordisk.filter(c=>c.label==='Headcount');
 assert.deepEqual(heads.map(c=>c.status),['match','match']);
 assert.match(heads[0].evidence.quote,/approximately 50-55 employees/);
 // The two headcount checks are two different rules and say so.
 assert.deepEqual(nordisk.map(c=>c.detail),[
  'Headcount · Reference only · more than 30 and fewer than 250 preferred for second-priority companies · Matches project brief',
  'Turnover · Reference only · more than 3 million and less than 150 million preferred for second-priority companies · Unknown',
  'Headcount · Reference only · fewer than 30 avoided · Matches project brief',
  'Turnover · Reference only · less than 3 million avoided · Unknown']);
 for(const [company,text,min,max] of [
  ['Acme Steel','Acme Steel employs about 120 people.',120,120],
  ['Acme Steel','Founded in 1990, Acme Steel is family owned and the company has over 300 employees.',301,Infinity],
  ['Acme Steel','Vi er i dag ca. 45 medarbejdere.',45,45],
  ['Acme Steel','Acme Steel beskæftiger omkring 80 ansatte.',80,80],
  ['Acme Steel','I dag er der 25 ansatte i alt, og der er 40-45 medarbejdere hos Acme Steel.',40,45]]){
  const head=site(company,text).find(c=>c.label==='Headcount'&&c.rule.includes('avoided'));
  assert.ok(head.evidence,text);
  assert.equal(head.status,min>=30?'match':'mismatch',text);
 }
 // Counts of customers, a department or a shift, or another company's staff, are never company size.
 // Codex P2, 16 Dec 2026: "nearly/almost 30" is fewer than 30, "godt 50" is more than 50.
 for(const [text,status] of [['We have nearly 30 employees.','mismatch'],['We have almost 30 employees.','mismatch'],['Vi er knap 30 medarbejdere.','mismatch'],['Vi er godt 29 medarbejdere.','match'],['We have around 30 employees.','match'],['We have 45 employees in total.','match'],['Vi er 45 medarbejdere hos Acme Steel.','match']]){
  assert.equal(site('Acme Steel',text).find(c=>c.label==='Headcount'&&c.rule.includes('avoided')).status,status==='mismatch'?'mismatch':'match',text);
 }
 for(const text of ['We have over 400 customers and there are 2,000 projects.','In the welding department there are 12 employees.','There are 4 employees on each shift.','Ramboll has 18,000 employees worldwide and is one of our clients.','Acme Steel has 12 employees in the welding department.','We have 8 people in our sales team.','Vi er 6 medarbejdere i salgsafdelingen.','Acme Steel employs 9 people on the night shift.','Our supplier is Beta Manufacturing. The company has 12 employees.','Acme Steel has 25 employees in Denmark and 80 in Sweden.','We employ 15 people at our Odense plant.']){
  assert.equal(site('Acme Steel',text).find(c=>c.label==='Headcount').evidence,null,text);
 }
});

test('second-priority ranges preserve exclusive ends and never rank an unclassified company',()=>{
 const answers={ideal_customer:'Second priority: Metalworking companies. For these second-priority companies: mid-size, more than 30 and less than 250 employees, more than 3 million and less than 150 million turnover.',exclusions:'Companies with less than 30 employees. Companies with less than 3 million turnover.'};
 const rules=D.projectFactRules('',answers);
 assert.deepEqual(rules.slice(0,2).map(r=>[r.min,r.max,r.openMin,r.openMax,r.mandatory]),[
  [30,250,true,true,false],[3000000,150000000,true,true,false]
 ]);
 for(const count of [undefined,20,30,31,249,250,1680]){
  const checks=D.projectFactChecks({company:'Contractor',domain:'contractor.dk',market:'Denmark',register:{status:'found',employees:{count}}},{projectFactRules:rules});
  assert.equal(checks[0].status,count===undefined?'unknown':count>30&&count<250?'match':'mismatch');
  assert.equal(checks[2].status,count===undefined?'unknown':count<30?'mismatch':'match');
  assert.equal(D.preferenceMatches(checks),0);
 }
 assert.equal(D.preferenceMatches([{label:'Ownership',status:'match',mandatory:false}]),1);
 const M=require('../company-lists.js');
 const lines=M.understoodCriteria({profile:{projectFactRules:rules}});
 assert.match(lines[0],/more than 30 and under 250.*second-priority companies/i);
 assert.match(lines[1],/currency unspecified/i);
 assert.doesNotMatch(lines[0],/counts toward fit/);
});

test('scoped turnover requires comparable currency and both strict bounds',()=>{
 const candidate={company:'Factory',domain:'factory.dk',market:'Denmark'};
 for(const [amount,status] of [['EUR 3 million','mismatch'],['EUR 4 million','match'],['EUR 150 million','mismatch'],['DKK 4 million','unknown']]){
  const evidence=[{url:'https://factory.dk/',text:'Annual turnover 2025: '+amount+'.',sourceRead:true}];
  for(const currency of ['EUR','']){
   const rules=D.projectFactRules('For these second-priority companies: more than 3 million and less than 150 million '+currency+' turnover.');
   const checks=D.projectFactChecks({...candidate,evidence},{projectFactRules:rules});
   assert.equal(checks[0].status,currency?status:'unknown',amount);
   assert.equal(D.preferenceMatches(checks),0);
  }
 }
});

test('saved mandatory size checks remain advisory alongside a real ownership requirement',()=>{
 const rules=D.projectFactRules('Must have 30–250 employees. Must have EUR 3–150 million turnover. Must be family owned.');
 assert.deepEqual(rules.map(r=>r.field),['employees','turnover','ownership']);
 const item={...candidate,evidence:[{...record,text:intro+'Employees: 3. Turnover 2025: EUR 1 million.'}]};
 const result=D.assessCompanyQualification(item,{projectFactRules:rules});
 assert.deepEqual(result.projectChecks.map(c=>[c.status,c.mandatory]),[['mismatch',false],['mismatch',false],['unknown',true]]);
 assert.ok(result.gaps.some(g=>/Ownership/.test(g)));
 assert.ok(!result.gaps.some(g=>/Headcount|Turnover/.test(g)));
 assert.equal(result.preferenceMatches,0);
});

test('raw size references do not hide unrelated requirements in the same exclusion',()=>{
 for(const exclusions of ['Employee count and turnover','No turnover data','Turnover <€3m','Headcount < 30','Companies must have 30+ employees','Exclude companies with <30 employees','Companies with less than 30 employees']){
  assert.equal(D.evaluateExclusions(candidate,exclusions).status,'clear',exclusions);
 }
 for(const exclusions of ['Less than 30 employees and no Danish presence','Less than 30 employees and ISO 9001 required']){
  const rules=D.projectFactRules('',{exclusions});
  assert.equal(D.evaluateExclusions(candidate,exclusions,rules).status,'unverified',exclusions);
 }
});
