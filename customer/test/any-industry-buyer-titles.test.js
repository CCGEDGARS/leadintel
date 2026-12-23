const test=require('node:test'),assert=require('node:assert/strict'),D=require('../discovery-engine.js');
// Buyers of a seller outside production and construction (owner request 23 Dec 2026: a law firm and others must be
// able to use the product). Before the legal, finance, HR, IT, marketing and compliance families a fixed check of ten
// such titles per language kept 2 in Danish, 1 in German and 1 in Swedish; industrial titles kept 9, 10 and 8.
const services={decisionMakers:'General Counsel; Chief Financial Officer; HR Director; IT Director; Marketing Director; Head of Compliance'};
const industrial={decisionMakers:'Procurement Manager; Production Manager; Project Manager; Technical Director'};
const role=(title,profile)=>D.selectDecisionMakers([{id:'p',name:'Anna Eksempel',title}],profile,20)[0]?.matchedBuyerRole||'';
const families={Legal:/General Counsel/,Finance:/Chief Financial Officer/,People:/HR Director/,IT:/IT Director/,Marketing:/Marketing Director/,Compliance:/Head of Compliance/};
const titles={
  English:{Legal:['General Counsel','Head of Legal','Legal Director','Chief Legal Officer'],Finance:['Chief Financial Officer','CFO','Finance Director','Head of Finance'],People:['HR Director','Head of People','Chief People Officer','Human Resources Manager'],IT:['IT Director','Chief Information Officer','CIO','Head of IT'],Marketing:['Marketing Director','CMO','Head of Marketing'],Compliance:['Chief Compliance Officer','Head of Compliance','Data Protection Officer']},
  Danish:{Legal:['Chefjurist','Juridisk direktør','Koncernjurist'],Finance:['Økonomidirektør','Økonomichef','Finansdirektør','CFO'],People:['HR-chef','Personalechef','HR-direktør'],IT:['IT-chef','IT-direktør'],Marketing:['Marketingchef','Marketingdirektør','Kommunikationschef'],Compliance:['Compliancechef','Databeskyttelsesrådgiver']},
  Norwegian:{Legal:['Juridisk direktør','Jurist'],Finance:['Økonomidirektør','Økonomisjef','Finansdirektør'],People:['HR-sjef','Personalsjef'],IT:['IT-sjef','IT-direktør'],Marketing:['Markedssjef','Markedsdirektør'],Compliance:['Compliance-sjef','Personvernombud']},
  Swedish:{Legal:['Chefsjurist','Bolagsjurist'],Finance:['Ekonomichef','Finansdirektör','Ekonomidirektör'],People:['HR-chef','Personalchef','Personaldirektör'],IT:['IT-chef','IT-direktör'],Marketing:['Marknadschef','Marknadsdirektör'],Compliance:['Compliancechef','Dataskyddsombud']},
  German:{Legal:['Leiter Recht','Syndikusrechtsanwalt','Leiter Rechtsabteilung','Justiziar'],Finance:['Kaufmännischer Leiter','Leiter Finanzen','Finanzleiter','Kaufmännische Leitung'],People:['Personalleiter','Leiterin Personal','Personalleitung'],IT:['IT-Leiter','Leiter IT','IT-Leitung'],Marketing:['Marketingleiter','Leiterin Marketing'],Compliance:['Leiter Compliance','Datenschutzbeauftragter']},
  Dutch:{Legal:['Bedrijfsjurist','Hoofd Juridische Zaken'],Finance:['Financieel directeur','Hoofd Financiën'],People:['HR-manager','Hoofd P&O'],IT:['IT-manager','Hoofd ICT'],Marketing:['Marketingmanager','Hoofd Marketing'],Compliance:['Compliance Officer']},
  Finnish:{Legal:['Lakiasiainjohtaja','Päälakimies'],Finance:['Talousjohtaja','Talouspäällikkö'],People:['Henkilöstöjohtaja','Henkilöstöpäällikkö'],IT:['Tietohallintojohtaja','IT-päällikkö'],Marketing:['Markkinointijohtaja','Markkinointipäällikkö'],Compliance:['Tietosuojavastaava']},
  French:{Legal:['Directeur juridique','Responsable juridique'],Finance:['Directeur financier','DAF'],People:['DRH','Directrice des ressources humaines'],IT:['Directeur informatique','DSI'],Marketing:['Directeur marketing'],Compliance:['Responsable conformité']},
  Polish:{Legal:['Dyrektor prawny','Radca prawny'],Finance:['Dyrektor finansowy','Główny księgowy'],People:['Dyrektor personalny','Dyrektor HR'],IT:['Dyrektor IT','Kierownik IT'],Marketing:['Dyrektor marketingu'],Compliance:['Dyrektor ds. zgodności']},
  Latvian:{Legal:['Juridiskais direktors','Jurists'],Finance:['Finanšu direktors'],People:['Personāla vadītājs'],IT:['IT vadītājs'],Marketing:['Mārketinga vadītājs'],Compliance:['Atbilstības vadītājs']}
};
for(const [language,groups] of Object.entries(titles))test(language+' legal, finance, HR, IT, marketing and compliance titles fill the roles a services profile asks for',()=>{
  for(const [family,list] of Object.entries(groups))for(const title of list)assert.match(role(title,services),families[family],language+': '+title);
});

test('the same titles fill no role when the profile asks for industrial buyers only',()=>{
  for(const groups of Object.values(titles))for(const list of Object.values(groups))for(const title of list)assert.equal(role(title,industrial),'',title);
});

// An English title that shares a word with the role ("Marketing Assistant" for "Marketing Director") still gets the
// older, lower word-overlap score, as "Production Assistant" does for an industrial profile; that rule is unchanged here.
test('assistants, specialists and support staff in those functions are not buyers',()=>{
  for(const title of ['Legal Assistant','Juridisk assistent','HR-medarbejder','HR-koordinator','HR Specialist','IT-supporter','IT-tekniker','IT-konsulent','Marketingkoordinator','Økonomimedarbejder','Bogholder','Buchhalter','Praktikant Recht'])
    assert.equal(role(title,services),'',title);
});

test('words that only look like a function are not read as one',()=>{
  // "Italien" starts with "it", "Counsellor" with "counsel", "Christian" holds "hr".
  for(const title of ['Salgschef Italien','School Counsellor','Chauffør','Lagerchef','Sælger','Receptionist'])assert.equal(role(title,services),'',title);
});

test('a search for a services buyer asks for the local title too',()=>{
  assert.ok(D.localBuyerRoleAliases('General Counsel','Denmark').includes('Chefjurist'));
  assert.ok(D.localBuyerRoleAliases('Chief Financial Officer','Germany').includes('Kaufmännischer Leiter'));
  assert.ok(D.localBuyerRoleAliases('IT Director','Finland').includes('Tietohallintojohtaja'));
  assert.deepEqual(D.localBuyerRoleAliases('Procurement Manager','Denmark'),['Procurement Manager','Indkøbschef','Indkøber','Indkøbsansvarlig']);
});

// A purchasing lead is searched for by default. A seller whose own buyer list names only functions outside
// production and construction does not get one added; any industrial role, or no role at all, keeps it.
test('a purchasing role is added unless the profile names only non-industrial buyers',()=>{
  assert.deepEqual(D.buyerSelectionRoles(services),['Executive leadership','General Counsel','Chief Financial Officer','HR Director','IT Director','Marketing Director','Head of Compliance']);
  for(const decisionMakers of ['','CEO; Owner','Procurement Manager; HR Director','Production Manager; Project Manager; HR Director','Marketing Director; Facility Manager',
    'Small dealers: the owner decides. Retailers: the purchasing, merchandise or category manager selects.',['Executive leadership','Procurement Director','HR Director']])
    assert.ok(D.buyerSelectionRoles({decisionMakers}).includes('Procurement Director'),JSON.stringify(decisionMakers));
  // The list a run saved is read back unchanged.
  const saved=D.buyerSelectionRoles(services);assert.deepEqual(D.buyerSelectionRoles({decisionMakers:saved}),saved);
});

test('the website scan fallback names service sectors and roles, and reads an industrial site as before',()=>{
  const engine=require('../company-research-engine.js');
  const law=engine.buildEvidenceDraft({sources:[{id:'S1',type:'website',url:'https://example-law.example/',title:'Example Law | Employment and corporate law',
    text:'We advise banking and insurance companies, software companies and municipalities. Our clients are the General Counsel, the CFO and the HR director.'}],targetMarkets:['Denmark']});
  assert.match(law.ideal_customer.value,/Financial services/);assert.match(law.ideal_customer.value,/Technology and software/);assert.match(law.ideal_customer.value,/Public sector/);
  assert.match(law.buyer_roles.value,/General Counsel/);assert.match(law.buyer_roles.value,/CFO/);assert.match(law.buyer_roles.value,/HR Director/);
  const steel=engine.buildEvidenceDraft({sources:[{id:'S1',type:'website',url:'https://acme-industrial.example/',title:'Acme Industrial | Industrial flooring and concrete repair',
    text:'Industrial flooring systems for factories, warehouses and food production facilities. Legal notice. Contact our production manager or procurement manager.'}],targetMarkets:['Sweden']});
  assert.equal(steel.ideal_customer.value,'Factories; Warehouses; Food production');
  assert.equal(steel.buyer_roles.value,'Procurement Manager; Production Manager');
});

test('the website scan fallback names the customer groups of export producers',()=>{
  const engine=require('../company-research-engine.js');
  const draft=text=>engine.buildEvidenceDraft({sources:[{id:'S1',type:'website',url:'https://example-maker.example/',title:'Example Maker',text}],targetMarkets:['Germany']}).ideal_customer.value;
  assert.equal(draft('Handmade truffles for importers and wholesalers, supermarkets, restaurants and pharmacies.'),'Wholesale and distribution; Grocery and retail chains; Food service; Pharmacies');
  assert.equal(draft('Timber frame houses for architects, tour operators and publishers. Components for the defence and aerospace sectors, medical devices and beauty salons.'),'Beauty and cosmetics; Medical technology; Defence and security; Aerospace; Architects and designers');
  // The older labels still come first and the five places are not exceeded.
  assert.equal(draft('We supply factories, warehouses, logistics, construction and energy companies, and distributors.'),'Factories; Warehouses; Logistics; Construction; Energy');
});
