const test=require('node:test'),assert=require('node:assert/strict');
const D=require('../discovery-engine.js');

// Live 30 Nov 2026: a workspace described its buyers in prose. Cutting it at commas gave fragments such as
// "the CEO approves. At distributors the VP Sales is also a valid entry point" as roles, no title matched, and
// Find buyers recommended nobody.
const prose='Small and medium size dealers and garden centers: the owner decides. Retailers and online stores: the purchasing, merchandise or category manager selects, the owner or finance approves. Importers, distributors and private-label brands: the head of sourcing or product development selects, a quality or technical lead checks specifications and US requirements, operations owns freight and inventory, the CEO approves. At distributors the VP Sales is also a valid entry point. Target the owner in small firms, otherwise the buyer for outdoor products.';

test('a prose buyer description yields role titles, not sentence fragments',()=>{
 const roles=D.buyerSelectionRoles({decisionMakers:prose});
 for(const role of ['Owner','Purchasing Manager','Category Manager','CFO','Head of Sourcing','CEO','VP Sales','Buyer'])assert.ok(roles.includes(role),role+' in '+roles.join(' | '));
 assert.ok(roles.every(role=>!/[.:]|\b(?:selects|approves|decides|owns)\b/i.test(role)),roles.join(' | '));
});

test('a plain role list is kept exactly as written, in any language',()=>{
 assert.deepEqual(D.buyerSelectionRoles({decisionMakers:'Head of Procurement; Indkøbschef; Head of the Purchasing Department; Plant Manager'}),
  ['Executive leadership','Procurement Director','Head of Procurement','Indkøbschef','Head of the Purchasing Department','Plant Manager']);
});

test('a small company General Manager and its founders count as leadership; former and assistant roles do not',()=>{
 for(const title of ['General Manager','General Manager, Exaco','GM','Founder','Co-founder','Founder & CEO','Proprietor'])assert.equal(D.isExecutiveBuyer({title}),true,title);
 for(const title of ['Past President','Former General Manager','Assistant General Manager','Regional Sales Manager','Executive Assistant'])assert.equal(D.isExecutiveBuyer({title}),false,title);
});

test('with a prose description the General Manager is ranked and recommended',()=>{
 const candidate={company:'EXACO',domain:'exaco.com'};
 const person=(name,title)=>({id:name,name,publicName:name,title,organization:'EXACO',publicNameUrl:'https://exaco.com/meet-our-staff/',identityStatus:'confirmed',companyContactSource:'official_staff'});
 const ranked=D.rankedBuyerShortlist([person('Claudia Hausken','Customer Service Manager'),person('Kim Cook','Past President'),person('Andrew Cook','Founder'),person('Scott Richey','General Manager')],{decisionMakers:prose},candidate);
 assert.equal(ranked.people[0].name,'Scott Richey');
 assert.ok(ranked.priorityIds.includes('Scott Richey')&&ranked.priorityIds.includes('Andrew Cook'),JSON.stringify(ranked.priorityIds));
 assert.ok(!ranked.priorityIds.includes('Kim Cook'));
});
