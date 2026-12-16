const test=require('node:test'),assert=require('node:assert/strict'),D=require('../discovery-engine.js');
const rule='companies with less than 30 people';
const company=text=>({company:'Nordic Works',domain:'nordic.example',market:'Denmark',evidence:[{url:'https://nordic.example/about',text,sourceRead:true,verifiedAt:new Date().toISOString()}]});
function compareSize(candidate,rule){
 const [check]=D.projectFactChecks(candidate,{projectFactRules:D.projectFactRules('',{exclusions:rule})});
 assert.equal(check.referenceOnly,true);
 assert.equal(check.mandatory,false);
 assert.equal(D.evaluateExclusions(candidate,rule).status,'clear');
 return check.status;
}
const prose=text=>'Nordic Works manufactures steel components in Denmark for industrial equipment projects. '+text;
test('official first-person team counts and grouped thousands resolve the same headcount rule',()=>{
 for(const text of ['As of today, we are already a team of 2800 employees spread over 10 countries.','Our company is a team of 120 people.','We employ 2 400 employees.'])assert.equal(compareSize(company(prose(text)),rule),'match',text);
 for(const text of ['We are a team of 12 employees.','We employ 2 400 people. Our company is a team of 12 people.'])assert.equal(compareSize(company(prose(text)),rule),text.includes('2 400')?'unknown':'mismatch',text);
 for(const text of ['Our customers are a team of 2800 employees.','We are hiring a team of 2800 employees.','We are a team of 11–50 employees.'])assert.equal(compareSize(company(prose(text)),rule),'unknown',text);
});
test('official company-facts layouts and attributed team lower bounds resolve company size',()=>{
 for(const text of ['Key Figures\n787\nemployees worldwide','Key Figures\n+440\nemployees worldwide','450 Employees across our facilities','Our team of 70 employees operates our Danish production facility.'])assert.equal(compareSize(company(prose(text)),rule),'match',text);
 assert.equal(compareSize(company(prose('Company facts: 12 employees worldwide')),rule),'mismatch');
 for(const text of ['Our team of 12 employees supports one department.','Our customers report key figures: 787 employees worldwide.','Our client has 450 employees across our facilities.','A department has 70 employees.'])assert.equal(compareSize(company(prose(text)),rule),'unknown',text);
});
test('the owner headcount rule is resolved from attributed official operating evidence',()=>{
 for(const text of ['We employ 120 people.','Our company has 30 employees.','Number of employees: 51–200.','We have more than 100 employees.'])assert.equal(compareSize(company(prose(text)),rule),'match',text);
 for(const text of ['We employ 12 people.','Number of employees: 11–20.'])assert.equal(compareSize(company(prose(text)),rule),'mismatch',text);
});
test('headcount stays unconfirmed for missing, ambiguous, conflicting, third-party and unrelated numbers',()=>{
 for(const text of ['We manufacture 120 products.','Our customers employ 120 people.','Number of employees: 11–50.','We have 120 employees. We employ 12 people.'])assert.equal(compareSize(company(prose(text)),rule),'unknown',text);
 const c=company(prose('We employ 120 people.'));c.evidence[0].sourceRead=false;assert.equal(compareSize(c,rule),'unknown');
 c.evidence[0].sourceRead=true;c.evidence[0].url='https://other.example/about';assert.equal(compareSize(c,rule),'unknown');
});
test('combined sector exclusions reject direct producers without excluding their equipment suppliers',()=>{
 assert.equal(D.evaluateExclusions(company(prose('We manufacture pharmaceutical products.')),'businesses unrelated to industrial manufacturing, engineering/EPC or industrial asset ownership. Food and Pharma industries').status,'excluded');
 assert.equal(D.evaluateExclusions(company(prose('We produce food ingredients.')),'businesses unrelated to industrial manufacturing, engineering/EPC or industrial asset ownership. Food and Pharma industries').status,'excluded');
 assert.equal(D.evaluateExclusions(company(prose('We manufacture steel equipment for food and pharmaceutical customers.')),'Food and Pharma industries').status,'clear');
});
test('size alone neither blocks evidence review nor overrides other exclusions',()=>{
 for(const text of ['We employ 12 people.','Staff count unavailable.']){
  const c=company(prose(text));
  const plan=D.companyEvidencePlan(c,{priorityOffers:'steel manufacturing',targetMarkets:'Denmark',exclusions:rule},{},{});
  assert.equal(plan.hardFailure,false);
  assert.ok(!plan.assessment.gaps.some(g=>/exclusion|headcount/i.test(g)));
  assert.equal(D.evaluateExclusions(c,rule+'; ISO 9001 required').status,'unverified');
  assert.equal(D.evaluateExclusions(c,rule+' and ISO 9001 required').status,'unverified');
  assert.equal(D.evaluateExclusions(c,'companies with less than 3 million turnover').status,'clear');
 }
});
test('equipment suppliers are not excluded as food or pharmaceutical producers',()=>{
 for(const text of ['We manufacture food processing equipment.','We manufacture pharmaceutical packaging machinery.']){
  const c=company(prose(text));assert.equal(D.evaluateExclusions(c,'Food and Pharma industries').status,'clear',text);
 }
});
test('open-ended employee counts cannot prove a company is below the minimum',()=>{
 const rule='companies with less than 100 people';
 for(const text of ['Number of employees: 50+','We employ 50+ employees.'])assert.equal(compareSize(company(prose(text)),rule),'unknown',text);
 assert.equal(compareSize(company(prose('Number of employees: 150+')),rule),'match');
});

test('ordinary producer sentence continuations retain the explicit sector exclusion',()=>{
 for(const text of ['We manufacture food products worldwide.','We produce medicines daily.','We manufacture pharmaceutical products with certified production facilities.'])assert.equal(D.evaluateExclusions(company(prose(text)),'Food and Pharma industries').status,'excluded',text);
});
test('an explicit first-party employment statement counts professionals without transferring customer staff',()=>{
 assert.equal(compareSize(company(prose('We are proud to employ over 350 dedicated professionals.')),rule),'match');
 for(const text of ['Our customers are proud to employ over 350 dedicated professionals.','We help customers employ 350 professionals.'])assert.equal(compareSize(company(prose(text)),rule),'unknown');
});
