// Who a food producer, a law firm and a machine builder see at Danish, Swedish and German companies.
//
// The other fixed lists (final-buyer-list.test.js) hold one seller, a steel company, in two countries. On 24 Dec 2026
// fifteen real staff pages were read for three other kinds of seller, and six faults showed up that no steel list could
// show: a labelled title lost behind its department, a group's managing director without a role, "Säljchef" unknown.
// Each site below prints its people the way one of those pages did. Every name, address, number and domain is invented;
// the titles are the ones such pages print. `wanted` was set by hand: the titles that seller would write to, and nobody
// from it may be missing, stand without a role, or stand below someone who fills none.
import test from 'node:test';
import assert from 'node:assert/strict';
import '../discovery-engine.js';
import {websiteStaffCards} from '../../backend/src/website-contact-staff.js';

const D=globalThis.LeadIntelDiscovery;
const sellers={
 food:{priorityOffers:'Smoked fish and ready meals under own and private label.',idealCustomer:'Food wholesalers, foodservice distributors and retail chains that buy chilled food.',targetMarkets:'Denmark, Germany, Sweden',decisionMakers:'Purchasing Manager; Category Manager; CEO; Sales Director; Buyer'},
 law:{priorityOffers:'Employment and commercial law advice.',idealCustomer:'Mid-sized companies with own staff and contracts abroad.',targetMarkets:'Denmark, Germany, Sweden',decisionMakers:'General Counsel; Chief Financial Officer; HR Director; CEO; Head of Compliance'},
 machine:{priorityOffers:'Packaging machines and spare parts.',idealCustomer:'Food and consumer goods factories with their own packing lines.',targetMarkets:'Denmark, Germany, Sweden',decisionMakers:'Production Director; Technical Director; Maintenance Manager; Plant Manager; CEO; Procurement Manager'}
};
const NAMES={
 Denmark:['Asger Fiktivsen','Birthe Opdigtet','Carl Prøvegaard','Ditte Mønsterby','Emil Testrup','Freja Skabelund','Gorm Eksempelsen','Helle Øvelund','Ivan Attrapsen','Jytte Papirsen','Kaj Modelbo','Lone Tænktved'],
 Sweden:['Alva Påhittson','Bertil Exempelgren','Cilla Provström','Douglas Mallberg','Edla Övningsson','Folke Testlund','Greta Skisslind','Hampus Modellby','Iris Låtsasdal','Jerker Attrapsson','Klara Fantasholm','Lennart Prototyp'],
 Germany:['Anke Musterfeld','Bernd Beispielmann','Clara Probstein','Dieter Entwurfer','Elke Erfundner','Falk Vorlagner','Gisela Testheim','Holger Fiktivius','Ines Modellhoff','Jochen Übungsmeier','Karin Attrappner','Lutz Skizzenbach']
};
const MAIL_WORD=/[^a-z]/g,mailName=name=>name.toLowerCase().replace(/å|ä/g,'a').replace(/ø|ö/g,'o').replace(/ü/g,'u').replace(/æ/g,'ae').split(' ').map(part=>part.replace(MAIL_WORD,'')).join('.');
const link=address=>`[${address}](mailto:${address})`;
// One layout per real page read. Each gets the person, the department and the title.
const layouts={
 labelled:p=>[p.name,p.unit,`Stilling: ${p.title}`,`[Telefon: ${p.phone}](tel:${p.phone})`,`Mobil: ${p.phone}`],
 bold:p=>[`**${p.name}**`,p.title,`Telefon: ${p.phone}`,link(p.mail)],
 headingOffices:p=>[`#### ${p.name}`,p.title,'Aalborg','København',`Tlf. (DK): [${p.phone}](tel:${p.phone})`,`E-mail: ${link(p.mail)}`],
 twoHeadings:p=>[`#### ${p.name}`,`##### ${p.title}`,`Telefon: ${p.phone}`,`E-post: ${link(p.mail)}`],
 headingMail:p=>[`### ${p.name}`,p.title,link(p.mail)],
 boldInline:p=>[`**${p.name}** ${p.title}`,`Tel. ${p.phone}`,`E-Mail: ${link(p.mail)}`],
 cells:p=>['|',p.name,p.title,`Fon [${p.phone}](tel:${p.phone})`,`[» E-Mail senden «](mailto:${p.mail})`],
 titleAbove:p=>[`##### **${p.title}:**`,`**${p.name}**`,`Tel.: ${p.phone}`,`E-Mail: ${link(p.mail)}`]
};
const sites=[
 {id:'DK bakery',market:'Denmark',path:'/medarbejdere/',layout:'labelled',people:[['Direktion','Administrerende Direktør'],['Direktion','Salgs- & Marketing Direktør'],['Produktion','Produktionschef'],['Salg og Marketing','Marketingchef'],['Kvalitet & Udvikling','Kvalitetskoordinator'],['Indkøb og Planlægning','Disponent råvare & emballage'],['Indkøb og Planlægning','Indkøber'],['Teknik og Vedligeholdelse','Drifts- & Vedligeholdelseschef'],['Teknik og Vedligeholdelse','Teknisk Chef'],['Økonomi','Økonomichef'],['Lager og Logistik','Lagermedarbejder']],
  wanted:{food:['Administrerende Direktør','Salgs- & Marketing Direktør','Disponent råvare & emballage, Indkøb og Planlægning','Indkøber'],law:['Administrerende Direktør','Økonomichef'],machine:['Administrerende Direktør','Produktionschef','Drifts- & Vedligeholdelseschef','Teknisk Chef','Indkøber']}},
 {id:'DK foodservice wholesaler',market:'Denmark',path:'/kontakt/',layout:'bold',people:[['','Direktør'],['','Indkøbschef'],['','Indkøber'],['','Salgschef'],['','Key Account Manager'],['','Økonomichef'],['','HR Ansvarlig'],['','Produktionschef'],['','Teknisk chef'],['','Køkkenleder']],
  wanted:{food:['Direktør','Indkøbschef','Indkøber','Salgschef'],law:['Direktør','Økonomichef','HR Ansvarlig'],machine:['Direktør','Indkøbschef','Produktionschef','Teknisk chef']}},
 {id:'DK importer with several offices',market:'Denmark',path:'/kontakt',layout:'headingOffices',people:[['','Lagerchef'],['','Key Account Manager'],['','Salgsdirektør'],['','Indkøbschef'],['','CFO'],['','CEO'],['','Strategisk indkøber'],['','Supply Chain Manager']],
  wanted:{food:['CEO','Salgsdirektør','Indkøbschef','Strategisk indkøber','Supply Chain Manager'],law:['CEO','CFO'],machine:['CEO','Indkøbschef','Supply Chain Manager']}},
 {id:'SE wholesaler',market:'Sweden',path:'/kontakt',layout:'twoHeadings',people:[['','VD'],['','Försäljningsdirektör'],['','Operativ Säljchef'],['','Produktchef'],['','Inköpschef'],['','Inköpare'],['','Ekonomi/HR chef'],['','Kundtjänst'],['','Lagerarbetare']],
  wanted:{food:['VD','Försäljningsdirektör','Operativ Säljchef','Produktchef','Inköpschef','Inköpare'],law:['VD','Ekonomi/HR chef'],machine:['VD','Inköpschef']}},
 {id:'SE care group',market:'Sweden',path:'/om-oss/kontakt/huvudkontoret/',layout:'headingMail',people:[['','Verkställande direktör'],['','Ekonomichef'],['','HR-chef'],['','Sälj- och marknadschef'],['','Kvalitetschef'],['','Chefsjurist'],['','Säljchef Hemtjänst'],['','HR Administratör']],
  wanted:{food:['Verkställande direktör','Sälj- och marknadschef','Säljchef Hemtjänst'],law:['Verkställande direktör','Ekonomichef','HR-chef','Chefsjurist'],machine:['Verkställande direktör']}},
 {id:'SE trading group',market:'Sweden',path:'/kontakt',layout:'headingMail',people:[['','VD, Exempel Group Holding'],['','Vice VD, Exempel Group Holding'],['','Ekonomichef'],['','HR Chef'],['','IT Chef'],['','Fabrikschef, Exempel Choklad AB'],['','Fastighetschef'],['','Bolagsjurist']],
  wanted:{food:['VD, Exempel Group Holding'],law:['VD, Exempel Group Holding','Ekonomichef','HR Chef','Bolagsjurist'],machine:['VD, Exempel Group Holding','Fabrikschef, Exempel Choklad AB']}},
 {id:'DE machine shop',market:'Germany',path:'/kontakt/',layout:'boldInline',before:['### Geschäftsführung'],people:[['','Gesellschafter'],['','Geschäftsführender Gesellschafter'],['','Technischer Leiter'],['','Projektleiter'],['','Leiter Verwaltung und HR'],['','Produktionsleitung'],['','Instandhaltungsleiter'],['','Auftragsverwaltung']],
  wanted:{food:['Geschäftsführender Gesellschafter'],law:['Geschäftsführender Gesellschafter','Leiter Verwaltung und HR'],machine:['Geschäftsführender Gesellschafter','Technischer Leiter','Produktionsleitung','Instandhaltungsleiter']}},
 {id:'DE plant builder',market:'Germany',path:'/de/Kontakt',layout:'cells',people:[['','Geschäftsführer / Gesellschafter'],['','Leitung Buchhaltung / Controlling / Personal'],['','Leitung Vertrieb'],['','Einkaufsleiterin / Handlungsbevollmächtigte'],['','Technischer Einkauf'],['','Rohstoffeinkauf'],['','Arbeitsvorbereitung'],['','Konstruktion']],
  wanted:{food:['Geschäftsführer / Gesellschafter','Leitung Vertrieb','Einkaufsleiterin / Handlungsbevollmächtigte','Rohstoffeinkauf'],law:['Geschäftsführer / Gesellschafter','Leitung Buchhaltung / Controlling / Personal'],machine:['Geschäftsführer / Gesellschafter','Einkaufsleiterin / Handlungsbevollmächtigte','Arbeitsvorbereitung']}},
 {id:'DE supplier, title above the name',market:'Germany',path:'/de/kontakt/ansprechpartner.html',layout:'titleAbove',people:[['','Geschäftsleitung'],['','Technischer Leiter'],['','Produktionsleiter'],['','Personalleiter'],['','Einkauf']],
  wanted:{food:['Geschäftsleitung','Einkauf'],law:['Geschäftsleitung','Personalleiter'],machine:['Geschäftsleitung','Technischer Leiter','Produktionsleiter','Einkauf']}}
];
const plainTitle=title=>String(title).replace(/\s*:$/,'');

function pageOf(site,number){
 const domain=`eksempel-${number+1}.${{Denmark:'dk',Sweden:'se',Germany:'de'}[site.market]}`;
 const people=site.people.map(([unit,title],index)=>({unit,title,name:NAMES[site.market][index],mail:mailName(NAMES[site.market][index])+'@'+domain,phone:({Denmark:'+45 70',Sweden:'+46 8 70',Germany:'+49 30 70'}[site.market])+` 00 ${10+number} ${10+index}`}));
 return {domain,people,url:'https://www.'+domain+site.path,markdown:[...(site.before||[]),...people.flatMap(layouts[site.layout])].join('\n')};
}
// The same steps as acquirePeople in backend/src/buyer-research-runner.js, for one page.
function finalBuyers(site,number,profile){
 const {domain,url,markdown}=pageOf(site,number),company='Eksempel '+(number+1),candidate={company,domain,website:'https://'+domain+'/',market:site.market,people:[],buyerDiscovery:{}};
 const pages=[{url,title:'',markdown,sourceRead:true}];
 candidate.buyerDiscovery.companyContacts=D.discoverCompanyContacts(pages,candidate,[]);
 const cards=pages.flatMap(page=>websiteStaffCards(page,candidate,{includePartial:false}));
 const merged=D.mergeBuyerPool([],[...candidate.buyerDiscovery.companyContacts,...cards],profile);
 const settled=D.reconcileBuyerEvidence({...candidate,people:merged},{trustedAgentSources:true});
 return D.matchPublicBuyerDetails(D.retainBuyerIdentities(settled.people,profile,candidate).slice(0,10),pages,domain,company);
}

for(const [number,site] of sites.entries())for(const [seller,profile] of Object.entries(sellers))test(`${site.id} · what a ${seller} seller sees`,()=>{
 const shown=finalBuyers(site,number,profile),{people}=pageOf(site,number),faults=[];
 const place=new Map(shown.map((person,index)=>[person.publicName||person.name,{person,index}])),firstWithout=shown.findIndex(person=>!person.matchedBuyerRole);
 for(const title of site.wanted[seller]){
  const known=people.find(person=>title===person.title||title===person.title+', '+person.unit),found=place.get(known?.name);
  if(!known)faults.push('the test names a title no one has: '+title);
  else if(!found)faults.push('missing: '+title);
  else{
   if(!found.person.matchedBuyerRole)faults.push('no role for: '+title);
   if(firstWithout>=0&&found.index>firstWithout)faults.push('below someone without a role: '+title);
   if(plainTitle(found.person.title)!==title)faults.push(`title "${title}" became "${found.person.title}"`);
  }
 }
 for(const person of shown){
  const known=people.find(row=>row.name===(person.publicName||person.name));
  if(!known)faults.push('not a person on the page: '+(person.publicName||person.name));
  else if(person.publicEmail&&person.publicEmail!==known.mail)faults.push(known.name+' got another address: '+person.publicEmail);
 }
 if(place.size!==shown.length)faults.push('one name twice');
 assert.deepEqual(faults,[]);
});

test('the set covers three countries and three kinds of seller',()=>{
 assert.deepEqual([...new Set(sites.map(site=>site.market))].sort(),['Denmark','Germany','Sweden']);
 for(const site of sites)for(const seller of Object.keys(sellers))assert.ok(site.wanted[seller].length>0,site.id+' '+seller);
});

test('a labelled title needs a person above it, and a place or market after a leader title stays',()=>{
 const candidate={company:'Eksempel',domain:'eksempel.dk',website:'https://eksempel.dk/',market:'Denmark',buyerDiscovery:{}};
 const read=markdown=>D.discoverCompanyContacts([{url:'https://eksempel.dk/medarbejdere/',markdown,sourceRead:true}],candidate,[]);
 assert.deepEqual(read('Ledige job\nProduktion\nStilling: Produktionschef\nAnsøgningsfrist: 1. maj'),[]);
 const leader=title=>D.selectDecisionMakers([{id:'1',name:'Asger Fiktivsen',title}],{decisionMakers:'CEO'},5)[0]?.matchedBuyerRole||'';
 assert.equal(leader('VD, Exempel Group Holding'),'Executive leadership');
 assert.equal(leader('Adm. direktør, Eksempel A/S'),'Executive leadership');
 for(const title of ['Direktør, Europa','Directeur, Benelux','Direktør, Salg','Sekretær for adm. direktør, Eksempel A/S'])assert.equal(leader(title),'',title);
});
