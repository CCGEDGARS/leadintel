import test from 'node:test';
import assert from 'node:assert/strict';
import {registryMarket,lookupCompanyFacts,lookupCompanyManagement,registerManagementPage} from '../src/company-registry.js';
import '../../customer/discovery-engine.js';

// Response shapes recorded from the public CVR JSON API on 20 Nov 2026; names and numbers are invented.
const entity=(extra={})=>({vat:11111111,name:'NORDSTÅL A/S',city:'Give',protected:false,phone:null,email:null,website:null,startdate:'2008-05-20',enddate:null,employees:120,industrycode:251100,industrydesc:'Fremstilling af metalkonstruktioner og dele heraf',status:'NORMAL',bankrupt:false,companytypeshort:'A/S',...extra});
const holding=entity({vat:22222222,name:'Nordstål Group A/S',employees:null,industrycode:642120,industrydesc:'Ikke-finansielle holdingselskaber'});
const dissolved=entity({vat:33333333,name:'Nordstål ApS',employees:null,status:'OPLØSTEFTERFRIVILLIGLIKVIDATION',enddate:'2019-01-01'});
const json=(body,status=200)=>({ok:status>=200&&status<300,status,json:async()=>body});

function api(routes){
 const calls=[];
 const fetch=async(url,options={})=>{
  calls.push({url:String(url),headers:options.headers||{}});
  const path=decodeURIComponent(new URL(url).pathname);
  for(const [suffix,reply] of Object.entries(routes))if(path.endsWith(suffix))return typeof reply==='function'?reply():reply;
  return json({detail:'Not Found'},404);
 };
 return {fetch,calls};
}
const lookup=(input,routes,options={})=>{const a=api(routes);return lookupCompanyFacts({market:'Denmark',company:'Nordstål A/S',website:'https://www.nordstaal.example/',pages:[],...input},{fetch:a.fetch,now:Date.parse('2026-11-20T18:00:00Z'),...options}).then(facts=>({facts,calls:a.calls}));};

test('only markets with a connected register are supported',()=>{
 for(const market of ['Denmark','denmark','Danmark','DK'])assert.equal(registryMarket(market),'DK');
 for(const market of ['Sweden','Latvia','',undefined,'Denmark and Norway'])assert.equal(registryMarket(market),'');
});

test('an unsupported market makes no request',async()=>{
 const {facts,calls}=await lookup({market:'Sweden'},{});
 assert.deepEqual(facts,{status:'unsupported'});assert.equal(calls.length,0);
});

test('one active entity with the same name becomes register facts with its source',async()=>{
 const {facts,calls}=await lookup({},{'/search/company/Nordstål':json([dissolved,entity(),holding])});
 assert.deepEqual(facts,{status:'found',registry:'DK-CVR',country:'DK',id:'11111111',name:'NORDSTÅL A/S',city:'Give',active:true,statusLabel:'NORMAL',
  industry:{code:'251100',label:'Fremstilling af metalkonstruktioner og dele heraf'},employees:{count:120},revenue:null,marketingProtected:false,founded:'2008-05-20',
  source:{name:'CVR (Danish Central Business Register) via apicvr.dk',url:'https://apicvr.dk/api/v1/11111111',checkedAt:'2026-11-20T18:00:00.000Z'},
  ownerConfirmed:false});
 assert.equal(calls.length,1);
 assert.equal(calls[0].url,'https://apicvr.dk/api/v1/search/company/Nordst%C3%A5l');
 assert.match(calls[0].headers['User-Agent'],/^LeadIntel/);
});

test('a register number printed on the company’s own website wins over the name search',async()=>{
 const pages=[{url:'https://nordstaal.example/kontakt',text:'Nordstål · Industrivej 1 · CVR-nr. 44 44 44 44 · Tlf. 70 00 00 00'},{url:'https://directory.example/nordstaal',text:'CVR 55555555'}];
 const {facts,calls}=await lookup({pages},{'/v1/44444444':json(entity({vat:44444444,name:'NS Production A/S',employees:61,protected:true}))});
 assert.equal(facts.status,'found');assert.equal(facts.id,'44444444');assert.deepEqual(facts.employees,{count:61});assert.equal(facts.marketingProtected,true);
 assert.deepEqual(calls.map(c=>new URL(c.url).pathname),['/api/v1/44444444']);
});

test('an unknown printed number falls back to the name search',async()=>{
 const pages=[{url:'https://nordstaal.example/',text:'CVR: 99999999'}];
 const {facts,calls}=await lookup({pages},{'/search/company/Nordstål':json([entity()])});
 assert.equal(facts.id,'11111111');assert.equal(calls.length,2);
});

test('a registered website or e-mail domain selects the entity when names differ',async()=>{
 const byWebsite=await lookup({company:'Nordstål'},{'/search/company/Nordstål':json([holding,entity({vat:66666666,name:'NS Danmark A/S',website:'www.nordstaal.example'})])});
 assert.equal(byWebsite.facts.id,'66666666');
 assert.equal(byWebsite.facts.ownerConfirmed,true,'A registered website is the company\'s own claim to the site');
 const byEmail=await lookup({company:'Nordstål'},{'/search/company/Nordstål':json([entity({vat:77777777,name:'NS Danmark A/S',email:'info@nordstaal.example'})])});
 assert.equal(byEmail.facts.id,'77777777');
 assert.equal(byEmail.facts.ownerConfirmed,false,'A shared e-mail domain alone does not confirm ownership');
});

test('several active entities with the same name are ambiguous unless exactly one reports employees',async()=>{
 const twin=entity({vat:88888888,city:'Vejle',employees:40});
 assert.deepEqual((await lookup({},{'/search/company/Nordstål':json([entity(),twin])})).facts,{status:'ambiguous',registry:'DK-CVR',country:'DK'});
 assert.equal((await lookup({},{'/search/company/Nordstål':json([entity(),{...twin,employees:null}])})).facts.id,'11111111');
});

test('not found means the register holds no active entity carrying the name; related or closed names stay ambiguous',async()=>{
 assert.deepEqual((await lookup({},{'/search/company/Nordstål':json([])})).facts,{status:'not_found',registry:'DK-CVR',country:'DK'});
 assert.equal((await lookup({},{'/search/company/Nordstål':json([entity({name:'Sydstål A/S'}),entity({name:'Nordstålværket ApS'})])})).facts.status,'not_found');
 assert.equal((await lookup({},{'/search/company/Nordstål':json([holding])})).facts.status,'ambiguous');
 assert.equal((await lookup({},{'/search/company/Nordstål':json([entity({name:'A. Jensen Nordstål A/S'})])})).facts.status,'ambiguous');
 assert.equal((await lookup({},{'/search/company/Nordstål':json([dissolved])})).facts.status,'ambiguous');
});

// Both cases were observed against the live register on 20 Nov 2026.
test('the exact legal name beats a sibling that only shares the e-mail domain',async()=>{
 const sibling=entity({vat:12121212,name:'Nordstål Offshore Wind Denmark ApS',employees:null,email:'post@nordstaal.example',industrycode:642110});
 assert.equal((await lookup({},{'/search/company/Nordstål':json([sibling,entity()])})).facts.id,'11111111');
});

const club=entity({vat:13131313,name:'Nordstål Klub 164',employees:null,email:'klub@nordstaal.example',industrycode:949900,status:'Aktiv'});

test('an association using the company e-mail domain is never selected for the company',async()=>{
 assert.deepEqual((await lookup({company:'Nordstål'},{'/search/company/Nordstål':json([club])})).facts,{status:'ambiguous',registry:'DK-CVR',country:'DK'});
 assert.deepEqual((await lookup({company:'Nordstål'},{'/search/company/Nordstål':json([club,entity({vat:16161616,name:'MHI Nordstål Service A/S',employees:900})])})).facts,{status:'ambiguous',registry:'DK-CVR',country:'DK'});
});

test('a group name without its own legal entity reports the largest member as a lower bound of its size',async()=>{
 const members=[
  entity({vat:14141414,name:'Nordstål Wind Systems A/S',employees:3108,industrycode:721000,industrydesc:'Forskning'}),
  entity({vat:15151515,name:'NORDSTÅL MANUFACTURING A/S',employees:3325,industrycode:281100,industrydesc:'Fremstilling af motorer og turbiner',city:'Aarhus N'}),
  entity({vat:17171717,name:'Nordstål Americas A/S',employees:null,industrycode:642120}),
  entity({vat:18181818,name:'Nordstål Towers A/S',employees:9000,status:'OPLØSTEFTERFUSION',enddate:'2015-01-01'}),
 ];
 const {facts}=await lookup({company:'Nordstål'},{'/search/company/Nordstål':json([club,...members])});
 assert.equal(facts.status,'found');assert.equal(facts.id,'15151515');assert.equal(facts.name,'NORDSTÅL MANUFACTURING A/S');
 assert.deepEqual(facts.employees,{min:3325,max:null});
 assert.deepEqual(facts.group,{members:2,basis:'largest active entity whose legal name starts with the company name'});
 assert.equal(facts.industry.code,'281100');
 // Members without an employee count cannot size the group.
 assert.equal((await lookup({company:'Nordstål'},{'/search/company/Nordstål':json([club,members[2]])})).facts.status,'ambiguous');
});

test('a printed number of a closed company reports its real status',async()=>{
 const pages=[{url:'https://nordstaal.example/',text:'CVR 33333333'}];
 const {facts}=await lookup({pages},{'/v1/33333333':json(dissolved)});
 assert.equal(facts.status,'found');assert.equal(facts.active,false);assert.equal(facts.statusLabel,'OPLØSTEFTERFRIVILLIGLIKVIDATION');
 const bankrupt=await lookup({pages},{'/v1/33333333':json(entity({vat:33333333,bankrupt:true,status:'UNDERKONKURS'}))});
 assert.equal(bankrupt.facts.active,false);
});

test('legal forms and punctuation never break the request path',async()=>{
 for(const [company,term] of [['Nordstål A/S','Nordstål'],['A/S Nordstål','Nordstål'],['Nordstål & Søn ApS','Nordstål & Søn'],['NORDSTÅL  I/S','NORDSTÅL']]){
  const {calls}=await lookup({company},{});
  assert.equal(new URL(calls[0].url).pathname,'/api/v1/search/company/'+encodeURIComponent(term),company);
 }
 assert.deepEqual((await lookup({company:'A/S'},{})).facts,{status:'not_found',registry:'DK-CVR',country:'DK'});
});

test('rate limits, server errors, invalid bodies and network failures are unavailable, never not-found',async()=>{
 for(const reply of [json({},429),json({},503),json({detail:'x'},200),()=>{throw new Error('socket closed');},{ok:true,status:200,json:async()=>{throw new SyntaxError('bad json');}}]){
  const {facts}=await lookup({},{'/search/company/Nordstål':reply});
  assert.deepEqual(facts,{status:'unavailable',registry:'DK-CVR',country:'DK'});
 }
});

test('a caller cancellation is not swallowed as an outage',async()=>{
 const controller=new AbortController();controller.abort(Object.assign(Error('slice finished'),{code:'slice_finished'}));
 await assert.rejects(()=>lookup({},{},{signal:controller.signal}),e=>e.code==='slice_finished');
});

test('at most four requests serve one company',async()=>{
 const pages=[{url:'https://nordstaal.example/',text:'CVR 10000001, CVR 10000002, CVR 10000003, CVR 10000004, CVR 10000005'}];
 const {calls}=await lookup({pages},{});
 assert.equal(calls.length,4);
});

// Registered management. Shape recorded from the public CVR JSON API on 21 Nov 2026: the single-company record
// carries "direktion" with name, role, type, address and start date; the name search returns the key empty.
// Names are invented.
const director={name:'Rita Holm Dahl',role:'DIREKTØR',type:'PERSON',cvr:null,address:'Smedevej 1',zipcode:7323,city:'Give',country:'DK',startdate:'2016-05-04'};
const management=(input,routes,options={})=>{const a=api(routes);return lookupCompanyManagement({market:'Denmark',company:'Nordstål A/S',website:'https://www.nordstaal.example/',pages:[],...input},{fetch:a.fetch,now:Date.parse('2026-11-20T18:00:00Z'),...options}).then(result=>({result,calls:a.calls}));};
test('registered management comes from the single-company record: natural persons with a known role, name and start date only',async()=>{
 const record=entity({direktion:[director,{...director,name:'Dahl Holding ApS',type:'VIRKSOMHED',cvr:44444444},{...director,name:'Karl Berg Olsen',type:'VIRKSOMHED',cvr:55555555},{...director,name:'Jens Holm',role:'UKENDT ROLLE'},{...director,name:'  Bo   Krag ',startdate:null}]});
 const {result,calls}=await management({},{'/search/company/Nordstål':json([entity({direktion:[]})]),'/11111111':json(record)});
 assert.deepEqual(result,{status:'found',registry:'DK-CVR',country:'DK',id:'11111111',name:'NORDSTÅL A/S',active:true,city:'Give',
  management:[{name:'Rita Holm Dahl',role:'Direktør',since:'2016-05-04'},{name:'Bo Krag',role:'Direktør',since:''}],
  source:{name:'CVR (Danish Central Business Register) via apicvr.dk',url:'https://apicvr.dk/api/v1/11111111',checkedAt:'2026-11-20T18:00:00.000Z'}});
 assert.ok(!/Smedevej|7323/.test(JSON.stringify(result)),'the register publishes addresses of directors; they are not taken');
 assert.deepEqual(calls.map(call=>new URL(call.url).pathname),['/api/v1/search/company/Nordst%C3%A5l','/api/v1/11111111']);
});

test('current board chair evidence stays separate from executive leadership',async()=>{
 const chair={...director,name:'Ida Holm Lund',role:'FORMAND'};
 const record=entity({direktion:[director],bestyrelse:[chair,{...chair,name:'Unknown Holding ApS',type:'VIRKSOMHED'}]});
 const {result}=await management({},{'/search/company/Nordstål':json([entity()]),'/11111111':json(record)});
 assert.deepEqual(result.management.map(({name,role})=>[name,role]),[['Rita Holm Dahl','Direktør'],['Ida Holm Lund','Bestyrelsesformand']]);
 const D=globalThis.LeadIntelDiscovery;
 const company={company:'Nordstål A/S',domain:'nordstaal.example',market:'Denmark'};
 const source={url:result.source.url,sourceRead:true,sourceType:'registry',markdown:registerManagementPage(company.company,result).markdown};
 const contacts=D.registeredCompanyContacts([source],company);
 assert.equal(contacts.find(person=>person.name===chair.name)?.title,'Bestyrelsesformand');
 assert.equal(D.selectDecisionMakers(contacts,{decisionMakers:['Board Chair']}).find(person=>person.matchedBuyerRole==='Board Chair')?.name,chair.name);
 assert.ok(!D.selectDecisionMakers(contacts,{decisionMakers:['CEO']}).some(person=>person.name===chair.name));
});

// B3, 26 Nov 2026: a public people search needs the company's town to tell a short name from namesakes.
test('the register answer carries the company\'s own city and never a director\'s address',async()=>{
 const record=entity({city:'Hvide Sande',direktion:[{...director,city:'Hillerød'}]});
 const {result}=await management({},{'/search/company/Nordstål':json([entity({direktion:[]})]),'/11111111':json(record)});
 assert.equal(result.city,'Hvide Sande');
 assert.ok(!/Hillerød|Smedevej|7323/.test(JSON.stringify(result)),JSON.stringify(result));
});
test('no management is reported unless the register settled on exactly this company',async()=>{
 const member=entity({vat:55555555,name:'Nordstål Montage A/S',employees:40});
 const group=await management({company:'Nordstål'},{'/search/company/Nordstål':json([member]),'/55555555':json(entity({vat:55555555,direktion:[director]}))});
 assert.deepEqual(group.result,{status:'ambiguous'});assert.equal(group.calls.length,1,'a group member is not the company; its directors are not read');
 assert.deepEqual((await management({},{'/search/company/Nordstål':json([])})).result,{status:'not_found'});
 assert.deepEqual((await management({market:'Sweden'},{})).result,{status:'unsupported'});
 assert.deepEqual((await management({},{'/search/company/Nordstål':json({},500)})).result,{status:'unavailable'});
});
test('a failed or mismatching single-company record is unavailable, never an empty management',async()=>{
 const search={'/search/company/Nordstål':json([entity()])};
 assert.deepEqual((await management({},{...search,'/11111111':json({},503)})).result,{status:'unavailable'});
 assert.deepEqual((await management({},{...search,'/11111111':json(entity({vat:99999999,direktion:[director]}))})).result,{status:'unavailable'});
 assert.deepEqual((await management({},{...search,'/11111111':()=>{throw new TypeError('network');}})).result,{status:'unavailable'});
 const controller=new AbortController();controller.abort(new Error('stopped'));
 await assert.rejects(management({},search,{signal:controller.signal}),/stopped/);
});

// Naming a person needs a stricter match than company facts (adversarial review, 21 Nov): each case below made
// the facts lookup settle on another company, whose director would have become the target's "supported" leader.
const withDirector=(extra={})=>entity({direktion:[director],...extra});
const ownPage=text=>[{url:'https://www.nordstaal.example/kontakt',text}];
test('a number printed on the company’s pages names its directors only when the legal name is the company’s',async()=>{
 const agency=withDirector({vat:22334455,name:'PIXELVÆRK ApS'}),parent=withDirector({vat:44444444,name:'Dahl Industri Holding A/S'});
 assert.deepEqual((await management({pages:ownPage('Webdesign og hosting: Pixelværk ApS, CVR 22334455')},{'/22334455':json(agency)})).result,{status:'ambiguous'});
 assert.deepEqual((await management({pages:ownPage('En del af Dahl Industri Holding A/S (CVR-nr. 44444444)')},{'/44444444':json(parent)})).result,{status:'ambiguous'});
 const own=await management({pages:ownPage('Nordstål A/S · CVR 11111111')},{'/11111111':json(withDirector())});
 assert.equal(own.result.status,'found');assert.deepEqual(own.result.management.map(person=>person.name),['Rita Holm Dahl']);
});
test('a holding company on the same domain, a namesake on another domain and a namesake chosen by staff name nobody',async()=>{
 const holdingOnDomain=withDirector({vat:22222222,name:'Nordstål Holding A/S',website:'www.nordstaal.example'});
 assert.deepEqual((await management({},{'/search/company/Nordstål':json([holdingOnDomain]),'/22222222':json(holdingOnDomain)})).result,{status:'ambiguous'});
 const elsewhere=withDirector({website:'www.nordstaal-fisk.example',email:'kontor@nordstaal-fisk.example'});
 assert.deepEqual((await management({},{'/search/company/Nordstål':json([elsewhere]),'/11111111':json(elsewhere)})).result,{status:'ambiguous'});
 const otherSiteOwnMail=withDirector({website:'www.nordstaal-shop.example',email:'salg@nordstaal.example'});
 assert.equal((await management({},{'/search/company/Nordstål':json([otherSiteOwnMail]),'/11111111':json(otherSiteOwnMail)})).result.status,'found');
 const staffed=withDirector(),unstaffed=withDirector({vat:66666666,employees:null});
 const twins=await management({},{'/search/company/Nordstål':json([staffed,unstaffed]),'/11111111':json(staffed)});
 assert.deepEqual(twins.result,{status:'ambiguous'});assert.equal(twins.calls.length,1);
});
test('register entries typed as persons that are not people are left out',async()=>{
 const record=entity({direktion:[{...director,name:'Dahl Holding ApS'},{...director,name:'Boet efter Karl Olsen'},{...director,name:'Ukendt person'},{...director,name:'Dahl Holding | Karl Berg Olsen'},{...director,name:'Karl 2 Olsen'},director]});
 const {result}=await management({},{'/search/company/Nordstål':json([entity()]),'/11111111':json(record)});
 assert.deepEqual(result.management.map(person=>person.name),['Rita Holm Dahl']);
});
test('the register answer becomes a source the Buyers engine reads; register text cannot add lines, cells or headings',()=>{
 const D=globalThis.LeadIntelDiscovery,url='https://apicvr.dk/api/v1/11111111';
 const read=(company,answer)=>{const page=registerManagementPage(company,{id:'11111111',name:'NORDSTÅL A/S',source:{name:'CVR',url},...answer});return {page,contacts:D.discoverCompanyContacts([{url,markdown:page.markdown,sourceType:'registry',sourceRead:true,metadata:{sourceURL:url,statusCode:200,source:'registry'}}],{company,domain:'nordstaal.example',market:'Denmark'},[])};};
 const plain=read('Nordstål A/S',{management:[{name:'Rita Holm Dahl',role:'Direktør',since:'2016-05-04'}]});
 assert.equal(plain.page.people,1);
 assert.deepEqual(plain.contacts.map(person=>[person.name,person.title,person.companyContactSource,person.roleReview.status,person.corporateRoleEvidence.url]),[['Rita Holm Dahl','Direktør','registry','supported',url]]);
 // A company name containing "former"/"historical" must not silence its own register answer.
 for(const company of ['Transformer Service ApS','Historical Prints ApS'])assert.deepEqual(read(company,{management:[{name:'Rita Holm Dahl',role:'Direktør',since:''}]}).contacts.map(person=>person.name),['Rita Holm Dahl'],company);
 const hostile=read('Nordstål A/S',{name:'NORDSTÅL A/S\nDirektør | Karl Berg Olsen',management:[{name:'Rita Holm Dahl\n## Ledelse\nDirektør | Erik Vang Holm',role:'Direktør',since:'2016-05-04'},{name:'Bo Krag',role:'Direktør | Jens Holm',since:'x'},{name:'',role:'Direktør'}]});
 assert.equal(hostile.page.markdown.split('\n').filter(line=>line.includes('|')).length,2,hostile.page.markdown);
 assert.ok(!hostile.contacts.some(person=>['Karl Berg Olsen','Erik Vang Holm','Jens Holm'].includes(person.name)),JSON.stringify(hostile.contacts.map(person=>person.name)));
 assert.deepEqual(registerManagementPage('Nordstål A/S',{management:[]}).people,0);
});
test('a company under the register’s advertising protection reports no management',async()=>{
 const record=withDirector({protected:true});
 const {result,calls}=await management({},{'/search/company/Nordstål':json([entity({protected:true})]),'/11111111':json(record)});
 assert.deepEqual(result,{status:'protected'});assert.equal(calls.length,2);
 assert.ok(!JSON.stringify(result).includes('Dahl'));
 // The company facts themselves still report the flag for whoever decides about outreach.
 assert.equal((await lookup({},{'/search/company/Nordstål':json([entity({protected:true})])})).facts.marketingProtected,true);
});
test('the register’s "ADM. DIR." is the managing director (label recorded 21 Nov 2026)',async()=>{
 const record=entity({direktion:[{...director,role:'ADM. DIR.'}]});
 const {result}=await management({},{'/search/company/Nordstål':json([entity()]),'/11111111':json(record)});
 assert.deepEqual(result.management,[{name:'Rita Holm Dahl',role:'Administrerende direktør',since:'2016-05-04'}]);
 const D=globalThis.LeadIntelDiscovery,url=result.source.url,page=registerManagementPage('Nordstål A/S',result);
 assert.deepEqual(D.discoverCompanyContacts([{url,markdown:page.markdown,sourceType:'registry',sourceRead:true,metadata:{sourceURL:url,statusCode:200,source:'registry'}}],{company:'Nordstål A/S',domain:'nordstaal.example',market:'Denmark'},[]).map(person=>[person.name,person.title,person.roleReview.status]),[['Rita Holm Dahl','Administrerende direktør','supported']]);
});


// Codex P2 on #1391: a closed register entry removes a company from a list only when the entry is the company's own.
test('a printed agency or parent number is never confirmed as the company’s own register entry',async()=>{
 const bankrupt={status:'UNDER KONKURS',enddate:null};
 const agency=await lookup({pages:ownPage('Webdesign og hosting: Pixelværk ApS, CVR 22334455')},{'/22334455':json(entity({vat:22334455,name:'PIXELVÆRK ApS',...bankrupt}))});
 assert.equal(agency.facts.active,false);assert.equal(agency.facts.ownerConfirmed,false);
 const own=await lookup({pages:ownPage('Nordstål A/S · CVR 11111111')},{'/11111111':json(entity(bankrupt))});
 assert.equal(own.facts.active,false);assert.equal(own.facts.ownerConfirmed,true);
 const site=await lookup({pages:ownPage('CVR 11111111')},{'/11111111':json(entity({name:'NS Holding ApS',website:'www.nordstaal.example',...bankrupt}))});
 assert.equal(site.facts.ownerConfirmed,true);
});

test('dots between the initials of a legal name do not make it another company',async()=>{
 const {facts}=await lookup({company:'NB Stålteknik ApS'},{'/search/company/NB Stålteknik':json([entity({name:'N.B. STÅLTEKNIK ApS'})])});
 assert.equal(facts.status,'found');assert.equal(facts.id,'11111111');
});

test('the register names the director of a workshop whose site writes its initials without dots',async()=>{
 const record=entity({name:'N.B. STÅLTEKNIK ApS',direktion:[{type:'PERSON',name:'Nils Brandtoft',role:'DIREKTØR',startdate:'2019-03-01'}]});
 const a=api({'/11111111':json(record)});
 const answer=await lookupCompanyManagement({market:'Denmark',company:'NB Stålteknik ApS',website:'https://nb-staal.example/',pages:[{url:'https://nb-staal.example/',text:'NB Stålteknik ApS. CVR nr.: 11 11 11 11'}]},{fetch:a.fetch});
 assert.equal(answer.status,'found');assert.deepEqual(answer.management.map(person=>[person.name,person.role]),[['Nils Brandtoft','Direktør']]);
});
