import test from 'node:test';
import assert from 'node:assert/strict';
import {scoutHandoff,scoutPageHold,scoutEmployerPage,scoutAllowedPage,retainScoutBuyers} from '../src/scout-buyer-evidence.js';
import {websiteStaffCards} from '../src/website-contact-staff.js';
import {buyerInputKey} from '../src/buyer-research-store.js';

const c={company:'Example Manufacturing AS',market:'Norway',domain:'manufacturer.example',crmId:'crm-1'};
const url='https://manufacturer.example/kontakt/',name='Example Person',title='Daglig leder',email='ep@manufacturer.example';
const card='### '+name+'\n#### '+title+'\nE-post: ['+email+'](mailto:'+email+')';
const page={url,sourceRead:true,markdown:'# '+c.company+'\n'+card};
const identity={name,title,organization:c.company,identityStatus:'confirmed',publicNameUrl:url,
 publicEmail:email,publicEmailUrl:url,publicEmailEvidence:{sourceRead:true,sourceKind:'official',quote:card,url}};
const check=(person,body=page)=>{
 const candidate={...c,people:[person],buyerDiscovery:{pool:[person],companyContacts:[person]}};
 const held=new Set();
 const read=scoutAllowedPage(body,c,reason=>held.add(reason));
 retainScoutBuyers(candidate,[read],reason=>held.add(reason));
 assert.deepEqual(candidate.people,candidate.buyerDiscovery.pool);
 assert.deepEqual(candidate.people,candidate.buyerDiscovery.companyContacts);
 return {result:candidate.people[0],held};
};
test('buyer handoff is tied to a reviewed list member in this workspace and CRM, including checkpointed evidence',async()=>{
 const proof={url,quote:'Source text on the official company page.'};
 const evidence={...c,score:83,quality:{status:'reviewed'},identity:proof,locationEvidence:proof,commercialFit:{...proof,status:'supported'},
  audit:{reads:[{url}],assessment:{operation:'analysis',id:3,status:'complete'},review:{operation:'evidence_review',id:4,status:'complete'}}};
 const state={scoutFirstQueries:[{query:'fabrikk'}],results:[evidence]};
 const row={input_json:JSON.stringify({markets:['Norway'],minimumScore:80}),state_json:JSON.stringify(state)};
 const env={DB:{prepare:sql=>{
  assert.match(sql,/c.workspace_id=l.workspace_id/);assert.match(sql,/l.workspace_id=\? AND l.id=\?/);
  return {bind:(...args)=>({first:async()=>args.join('|')==='crm-1|manufacturer.example|owned|list-1'?row:null})};
 }}};
 assert.equal(await scoutHandoff(env,'owned',c,'list-1'),'list-1');
 for(const [w,person,id] of [['foreign',c,'list-1'],['owned',c,'list-2'],['owned',{...c,company:'Other'},'list-1'],['owned',{...c,market:'Sweden'},'list-1'],['owned',{...c,crmId:'crm-2'},'list-1']])
  await assert.rejects(scoutHandoff(env,w,person,id),{status:409});
 for(const value of [{results:[]},{scoutFirstQueries:[]},{scoutAudit:{stop:'scout_spend_unknown'}},{results:[{...c,audit:{}}]}]){
  row.state_json=JSON.stringify({...state,...value});
  await assert.rejects(scoutHandoff(env,'owned',c,'list-1'),{status:409});
 }
 row.state_json=JSON.stringify({...state,results:[{domain:c.domain,evidenceId:'receipt'}]});
 await assert.rejects(scoutHandoff(env,'owned',c,'list-1'),{status:409});
 row.evidence_id='receipt';
 const {audit}=evidence;
 for(const change of [{score:79},{score:null},{identity:{}},{commercialFit:{...proof,status:'unknown'}},{locationEvidence:{url:'https://manufacturer.example/other',quote:'Not on the read pages'}},
  {audit:{...audit,reads:[]}},{audit:{...audit,review:{...audit.review,id:3}}},{audit:{...audit,assessment:{...audit.assessment,status:'failed'}}},
  {audit:{...audit,review:{...audit.review,status:'started'}}},{audit:{...audit,reads:[{url:'https://other.example/'}]}}]){
  row.result_json=JSON.stringify({...evidence,...change});
  await assert.rejects(scoutHandoff(env,'owned',c,'list-1'),{status:409});
 }
 row.result_json=JSON.stringify(evidence);
 row.input_json=JSON.stringify({markets:['Denmark'],minimumScore:80});
 await assert.rejects(scoutHandoff(env,'owned',c,'list-1'),{status:409});
 row.input_json=JSON.stringify({markets:['Norway'],minimumScore:75});
 row.result_json=JSON.stringify({...evidence,score:75});
 assert.equal(await scoutHandoff(env,'owned',c,'list-1'),'list-1');
 const input={roles:[],candidate:{...c,people:[]},personIds:[]};
 assert.notEqual(await buyerInputKey(input),await buyerInputKey({...input,scoutCompanyListId:'list-1'}));
});
test('a current official staff card retains the published work channel and never guesses another',()=>{
 const {result,held}=check({...identity,phone:'999999999',gmailCandidates:['unknown@example.org']});
 assert.equal(result?.publicEmail,email);assert.equal(result?.phone,undefined);assert.equal(result?.gmailCandidates,undefined);
 assert.equal(held.size,0);
 assert.equal(check({...identity,publicEmail:'missing@manufacturer.example'}).result.publicEmail,undefined);
});
test('a group page, foreign role, stale title or wrong employer cannot establish a buyer on the local company',()=>{
 for(const marker of ['Other Employer AS','Factory B ApS','Factory Oy','Group GmbH','Other B.V.']){
  const body={...page,markdown:page.markdown+'\n### Other Person\nDirektør '+marker};
  assert.equal(scoutPageHold(body,c),'employer_conflict');
  assert.equal(check(identity,body).result,undefined);
  assert.equal(scoutAllowedPage(body,c).markdown,undefined);
  assert.ok(body.markdown.includes(marker));
 }
 for(const fields of [{title:'former CEO'},{organization:'Other Factory'},{title:'Daglig leder, UK'},{identityStatus:'probable'},{publicNameUrl:'https://example.net/'},{name:c.company}])
  assert.equal(check({...identity,...fields},{...page,markdown:page.markdown.replace(title,fields.title||title)}).result,undefined);
});
test('an adjacent person, shared channel, directory, login and unconfirmed source stay unknown',()=>{
 for(const markdown of [page.markdown+'\nFor questions '+email,page.markdown.replace('E-post:', '### Different Person\nE-post:'),page.markdown.replace('['+email+']','[other@manufacturer.example]')])
  assert.equal(check(identity,{...page,markdown}).result?.publicEmail,undefined);
 for(const u of ['https://linkedin.com/in/example/','https://manufacturer.example/login','https://manufacturer.example/private/team','https://directory.example/','https://other.example/contacts'])
  assert.equal(scoutEmployerPage(u,c.domain),false);
 const conflict=check({...identity,publicEmail:'',publishedStaffCard:{email,quote:card,url}},{...page,markdown:page.markdown+'\nOur office '+email});
 assert.equal(conflict.result.publishedStaffCard,undefined);
 assert.ok(conflict.held.has('work_contact_unconfirmed'));
 assert.equal(check(identity,{...page,sourceRead:false}).result,undefined);
 assert.equal(check({...identity,publicEmailEvidence:{...identity.publicEmailEvidence,sourceRead:false}}).result.publicEmail,undefined);
});
test('alternate staff layouts are off unless the scoped reader marked this page',()=>{
 const role={...page,markdown:'### Indkøbschef\n#### Example Person\nE-mail: '+email};
 assert.equal(websiteStaffCards(role,c).some(p=>p.name===name),false);
 assert.equal(websiteStaffCards({...role,scoutFirstParty:true},c).some(p=>p.name===name),true);
});

test('The actual role, employer and one complete address have to appear on the retained page',()=>{
 for(const markdown of [page.markdown.replace(c.company,'An employer'),page.markdown.replace(title,title+' (former)'),page.markdown.replace(title,title+' UK'),page.markdown.replace(name,'Other '+name),page.markdown+'\n### '+name+'\n#### Sales']){
  assert.equal(check(identity,{...page,markdown}).result,undefined,markdown);
 }
 for(const [address,body] of [['p@manufacturer.example',page],['ep@other.example',{...page,markdown:page.markdown.replaceAll(email,'ep@other.example')}],[email,{...page,markdown:page.markdown.replace('E-post:', 'E-post: other@manufacturer.example ')}]]){
  const person={...identity,publicEmail:address,publicEmailEvidence:{...identity.publicEmailEvidence,quote:card.replaceAll(email,address)}};
  assert.equal(check(person,body).result?.publicEmail,undefined,address);
 }
});
test('A direct line repeated as a switchboard or owned by the next person stays unknown',()=>{
 const phone='22 33 44 55',body=card+'\nTelefon: '+phone;
 const person={...identity,publicPhone:phone,publicPhoneUrl:url,publicPhoneEvidence:{sourceRead:true,sourceKind:'official',quote:body,url}};
 const pageFor=s=>({...page,markdown:page.markdown+'\nTelefon: '+phone+s});
 assert.equal(check(person,pageFor('')).result.publicPhone,phone);
 for(const other of ['\n### Another Manager\nTelefon: '+phone,'\nSwitchboard: +47 22334455']){
  assert.equal(check(person,pageFor(other)).result.publicPhone,undefined);
 }
});
test('Publicly read Gmail research stays unconfirmed and separate from the work contact gate',()=>{
 const address='example.person@gmail.com',markdown=page.markdown+'\nFor business contact: '+address;
 const match={email:address,status:'unconfirmed',sourceRead:true,url,company:c.company,companyDomain:c.domain,quote:name+': '+address};
 const good=check({...identity,gmailMatches:[match]},{...page,markdown}).result;
 assert.equal(good.publicEmail,email);
 assert.equal(good.gmailMatches?.[0]?.status,'unconfirmed');assert.equal(good.gmailMatches?.[0]?.email,address);
 for(const m of [{...match,sourceRead:false},{...match,url:'https://third-party.example/'},{...match,email:'absent@gmail.com'}]){
  assert.ok(!check({...identity,gmailMatches:[m]},{...page,markdown}).result.gmailMatches?.length);
 }
});

const profile='https://manufacturer.example/people/manager/';
const listed=([person,job,href,address]=[])=>'[**'+(person||name)+'**]('+(href||profile)+')\n['+(job||title)+']('+(href||profile)+')\n['+(address||email)+'](mailto:'+(address||email)+')';
const directory=(...blocks)=>({...page,markdown:['# '+c.company,...blocks].join('\n')});

test('Repeated local profile cards prove one exact buyer and cannot change the original page',()=>{
 for(const card of [listed(),listed().replace('[**','[![Photo](https://img.example/1)**'),
  '[**'+name+'** '+title+']('+profile+')\n['+email+'](mailto:'+email+')']){
  const source=directory(card,'## Other team',card,card);
  const original=source.markdown;
  const {result,held}=check(identity,source);
  assert.equal(result?.publicEmail,email);
  assert.equal(source.markdown,original);
  assert.equal(held.size,0);
 }
});
test('Linked profiles require agreement on the full name, current title, employer link and channels',()=>{
 const first=listed(),second='https://manufacturer.example/people/someone-else/';
 for(const other of [listed(['Other Person']),listed([null,'Administrator']),listed([null,'Former '+title]),
  listed([null,null,second]),listed([null,null,null,'different@manufacturer.example']),
  listed([null,null,'https://social.example/people/profile']),first.replace(profile,second),
  listed([null,null,'https://manufacturer.example/login/']),first.replace(email,'someone@manufacturer.example')]){
  assert.equal(check(identity,directory(first,other)).result?.publicEmail,undefined);
 }
 for(const source of [directory('## Former managers',first),directory(first,first,'Other Employer AS'),
  directory(first,first,'Switchboard: '+email),directory(first,'### Another Buyer','E-mail: '+email)]){
  assert.equal(check(identity,source).result?.publicEmail,undefined);
 }
 const extra=first.replace('['+email+'](mailto:'+email+')','');
 assert.equal(check(identity,directory(extra,'E-mail: '+email)).result?.publicEmail,undefined);
 assert.equal(check(identity,directory(listed([null,null,'https://directory.example/people/home']))).result,undefined);
 assert.equal(check(identity,{...page,markdown:'[Company](https://manufacturer.example/Example-Manufacturing-AS)\n'+first}).result,undefined);
});
test('Roster references can only retain identity labels rejoined to the exact verified card',()=>{
 const source=directory(listed());
 const row={name,title,url};
 const candidate={...c,people:[identity],buyerDiscovery:{officialStaffRoster:[
  {...row,phone:'999999999',email:'another@manufacturer.example'}, {...row,name:'Unknown Buyer'}, {...row,title:'Other job'},
  {...row,url:'https://manufacturer.example/elsewhere/'}]}};
 retainScoutBuyers(candidate,[scoutAllowedPage(source,c)]);
 assert.deepEqual(candidate.buyerDiscovery.officialStaffRoster,[row]);
 retainScoutBuyers(candidate,[]);
 assert.deepEqual(candidate.buyerDiscovery.officialStaffRoster,[]);
});
test('Printed phones must agree with their link and cannot be shared under a second country-code format',()=>{
 const phone='22 33 44 55',line='['+phone+'](tel:+4722334455)';
 const card=listed()+'\n'+line;
 const person={...identity,publicPhone:phone,publicPhoneUrl:url,publicPhoneEvidence:{sourceRead:true,sourceKind:'official',quote:card,url}};
 assert.equal(check(person,directory(card,card)).result.publicPhone,phone);
 for(const other of [card.replace('tel:+4722334455','tel:+4722334411'),card+'\nSwitchboard: +47 22334455']){
  assert.equal(check(person,directory(other)).result?.publicPhone,undefined);
 }
});

test('Another staff mailbox ending in the same initials is not a second listing of this address',()=>{
 const next=listed(['Different Person','Operations director','https://manufacturer.example/people/other/','deep@manufacturer.example']);
 assert.equal(check(identity,directory(listed(),next)).result.publicEmail,email);
 for(const twice of ['Office: '+email,'[Contact us](mailto:'+email+')','['+email+'](mailto:'+email+')']){
  assert.equal(check(identity,directory(listed(),next,twice)).result?.publicEmail,undefined);
 }
});

test('The site header cannot assign another employer or an incoming executive to today’s roster',()=>{
 const list=listed();
 for(const heading of ['Example Drift as','South Services aps','Vertrieb gmbh','Employer: South Plant','Arbeidsgiver: Other Division','Arbetsgivare: New Employer','Werkgever: Example Partner','Työnantaja: Example Unit','Arbeitgeber: Example Services']){
  const body=directory('## '+heading,list,'## Team',list);
  assert.equal(scoutPageHold(body,c),'employer_conflict',heading);
  assert.equal(check(identity,body).result,undefined);
 }
 for(const heading of ['Incoming management','Tiltredelse 01.08.2030','Tiltræder i januar','Tillträder','Künftige Leitung','Toekomstig bestuur','Tuleva johtaja']){
  for(const body of [directory('## '+heading,list,'## Team',list),directory('## '+heading,card)]){
   assert.equal(check(identity,body).result,undefined,heading);
  }
 }
 for(const heading of ['We work as a manufacturer.','Employer: '+c.company,'# '+c.company.toLowerCase(),'Engineering']){
  const body=directory(heading,list,'## Team',list);
  assert.equal(check(identity,body).result?.publicEmail,email,heading);
 }
});

test('a matching legal suffix is insufficient on a shared site',()=>{
 for(const row of ['West '+c.company,'NORTH'+c.company,'West-'+c.company,'Team at Other '+c.company,
   c.company+' / East '+c.company,'## [Small '+c.company+']('+url+')','North '+c.company+' | Bergen',
   'West '+c.company.toLowerCase()+' — Kontakt',c.company+' & East '+c.company,'**Partner '+c.company+'**']){
  const source=directory('## '+row,listed());
  assert.equal(scoutPageHold(source,c),'employer_conflict',row);
  assert.equal(check(identity,source).result,undefined);
 }
});
test('a roster may use a familiar team caption or print its exact legal name twice',()=>{
 for(const line of [c.company,c.company.toUpperCase(),c.company.toLowerCase(),'Kontakt '+c.company,'Team at '+c.company,
   'Ansatte i '+c.company,'Employer: '+c.company,'['+c.company+']('+url+')',c.company+' | Management','We work as a manufacturer.']){
  assert.equal(check(identity,directory('## '+line,listed())).result?.publicEmail,email,line);
 }
});
test('an earlier or future staff section remains binding through subheadings and duplicate cards',()=>{
 for(const layout of [listed(),card]){
  for(const heading of ['## Former directors','## Incoming directors','## Tidligere ledergruppe','Previous directors','## Voormalig bestuur']){
   const source=directory('## Team',heading,'### Oslo',layout);
   assert.equal(check(identity,source).result,undefined,heading);
   assert.equal(check(identity,directory(heading,'### Oslo',layout,'## Team',layout)).result,undefined);
   assert.equal(check(identity,directory('## Former managers','### Oslo','Past leaders.','## Team','### Oslo',layout)).result?.publicEmail,email);
  }
 }
});
test('a confirmed linked card may repeat its full job title in the team heading',()=>{
 assert.equal(check(identity,directory('## '+title,listed())).result?.publicEmail,email);
});

test('the date check applies to role variants across the supported languages',()=>{
 for(const label of ['Previously elected directors','Ex-supervisor','Outgoing chair',
  'Pensjonert leder','Tiltrædende direktør','Före detta chef','Ausgeschiedener Geschäftsführer',
  'Aankomend directeur','Entisen tiimin johto']){
  const source=directory('## Leadership','### '+label,'#### Departments',listed());
  assert.equal(check(identity,source).result,undefined,label);
  assert.equal(check({...identity,title:label},directory(listed([name,label]))).result,undefined,label);
 }
 for(const label of ['Company leadership','Current responsibilities','Pension services','Project delivery']){
  assert.equal(check(identity,directory('## '+label,'### Bergen',listed())).result?.publicEmail,email,label);
 }
});
test('a news article as the newest source does not remove a person who stands on the company\'s own staff page',()=>{
 const article={url:'https://manufacturer.example/news/new-hall',sourceRead:true,markdown:'# '+c.company+' opens a new hall\n"We are growing," said '+name+', daglig leder.'};
 const found={...identity,publicEmail:'',publicEmailUrl:'',publicEmailEvidence:null},quoted={...found,publicNameUrl:article.url};
 const people=(contact,person=quoted,reads=[page,article])=>{
  const candidate={...c,people:[person],buyerDiscovery:{pool:[person],companyContacts:contact}};
  retainScoutBuyers(candidate,reads.map(read=>scoutAllowedPage(read,c)));
  assert.deepEqual(candidate.people,candidate.buyerDiscovery.pool);
  return candidate.people.map(p=>[p.name,p.title,p.publicNameUrl]);
 };
 assert.deepEqual(people([found]),[[name,title,url]]);
 // Another title, another person, or a staff page this run did not read proves nothing.
 assert.deepEqual(people([found],{...quoted,title:'Innkjøpssjef'}),[]);
 assert.deepEqual(people([{...found,name:'Other Person'}]),[]);
 assert.deepEqual(people([found],quoted,[article]),[]);
 assert.deepEqual(people([]),[]);
});
