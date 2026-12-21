import test from 'node:test';
import assert from 'node:assert/strict';
import {scoutAllowedPage} from '../src/scout-buyer-evidence.js';
import {coverageWindow} from '../src/scout-coverage.js';
import {directoryRoutes} from '../src/scout-directory.js';
import {createRequire} from 'node:module';
const ui=createRequire(import.meta.url)('../../customer/company-dossier-ui.js');
const c={company:'Forge AS',market:'Norway',domain:'forge.no',website:'https://forge.no/',people:[]};
const url=c.website+'ansatte';
const body='# Forge Produksjon AS\n#### Eva Lind\nØkonomi-/innkjøpsansvarlig\neva@forge.no\n## Forge Service AS\n#### Per Holm\nProsjektleder';
const page=markdown=>({url,markdown,sourceRead:true});
test('published employee routes survive projection and outrank a generic contact page within the same budget',()=>{
 for(const route of ['ansatte','tilsette','medarbeidere','medarbeidarar','kontaktpersonar','kontaktpersoner']){
  const links=['kontakt','contact','team','staff','om-oss',route,route+'?id=1'].map(p=>c.website+p);
  const routes=directoryRoutes({url:c.website,links},u=>u.startsWith(c.website));
  assert.equal(routes.length,4);
  const queue=routes.reverse().map((url,priority)=>({url,priority}));
  assert.equal(coverageWindow(queue,2),1);
  assert.equal(queue[0].url,c.website+route);
  assert.equal(coverageWindow(queue,3),0);
 }
});
test('mixed staff page yields a scoped directory pointer, never names or addresses',()=>{
 const directories=[];
 const held=scoutAllowedPage(page(body),c,null,r=>directories.push(r));
 assert.equal(held.sourceRead,false);
 assert.deepEqual(directories,[{url,functions:['procurement','projects']}]);
 const review={...c,items:[],directories:[...directories,{url:'https://wrong.no/ansatte',functions:['projects']}]};
 const candidate={...c,buyerSearchMode:'user_selected_target',buyerDiscovery:{scoutReview:review}};
 const saved=globalThis.LeadIntelDiscovery.normalizeDiscoveryState({selectedProspects:[candidate]}).selectedProspects[0];
 assert.deepEqual(saved.buyerDiscovery.scoutReview.directories,directories);
 const html=ui.render(saved);
 assert.match(html,/Review staff directory · procurement, projects/);
 assert.doesNotMatch(html,/Eva Lind|Per Holm|eva@|wrong.no/);
 assert.doesNotMatch(ui.render({...saved,company:'Other AS'}),/Review staff directory/);
 for(const p of [page('## Tidligere ansatte\n'+body),page(body.replace('Forge Service','Other')), {...page(body),url:url+'?id=1'}, {...page(body),sourceRead:false}]){
  scoutAllowedPage(p,c,null,()=>assert.fail('untrusted pointer'));
 }
});
test('split logo requires two matching homepage links and a separate legal name',()=>{
 const company='Forge Industri AS';
 const m='# [FORGE](https://forge.no/)\n# [INDUSTRI AS](https://forge.no/)\nForge Industri AS';
 const get=markdown=>scoutAllowedPage(page(markdown),{...c,company});
 assert.ok(get(m).scoutFirstParty);
 for(const bad of [m.replace('forge.no','other.no'),m.replace('\nForge Industri AS',''),m+'\nOther AS'])assert.equal(get(bad).scoutHold,'employer_conflict');
});
import {retainScoutBuyers} from '../src/scout-buyer-evidence.js';
test('contact details beside an untitled name cannot serve as a role',()=>{
 for(const title of ['Tlf.: +47 22 33 44 55','E-post: eva@forge.no','+47 12345678','Prosjektleder']){
  const candidate={...c,people:[{name:'Eva Lind',title,identityStatus:'confirmed',organization:c.company,publicNameUrl:url}]};
  const source=scoutAllowedPage(page('# Forge AS\n#### Eva Lind\n'+title),candidate);
  retainScoutBuyers(candidate,[source]);
  assert.equal(candidate.people.length,Number(title==='Prosjektleder'));
 }
});
import {directoryTimeout,readContactDirectory} from '../src/scout-directory.js';
test('only Norwegian staff paths get extra time and a read numeric contact page suppresses the guessed path',()=>{
 assert.equal(directoryTimeout(url,c.market),5000);
 assert.equal(directoryTimeout(c.website,c.market),3000);
 assert.equal(directoryTimeout(url,'Sweden'),3000);
 const wp={...page('# Kontakt oss'),url:c.website+'?page_id=49',scoutFirstParty:true};
 assert.equal(readContactDirectory(wp),true);
 for(const other of [{sourceRead:false},{scoutFirstParty:false},{markdown:'# Faktura'},{url:wp.url+'&x=1'}])assert.ok(!readContactDirectory({...wp,...other}));
});
import {contactWindow} from '../src/scout-coverage.js';
test('name-only homepage can use one published contact page and never a guessed or external link',()=>{
 const contact=c.website+'kontakt-oss/';
 const candidate={...c,people:[{name:'Eva Lind',title:'Prosjektleder',organization:c.company,identityStatus:'confirmed',publicNameUrl:c.website}]};
 const home={...page('# Forge AS\n#### Eva Lind\nProsjektleder'),url:c.website,scoutFirstParty:true,links:[contact]};
 const pending=[{url},{url:contact}];
 assert.equal(contactWindow(candidate,[home],pending),1);
 assert.equal(pending[0].url,contact);
 for(const link of ['https://other.no/kontakt/',contact+'?token=a',c.website+'news']){
  assert.equal(contactWindow(candidate,[{...home,links:[link]}],[{url:contact},{url:link}]),0);
 }
 assert.equal(contactWindow(candidate,[home,home],pending),0);
 assert.equal(contactWindow({...candidate,market:'Sweden'},[home],pending),0);
});
import {directTimeoutOnly} from '../src/scout-coverage.js';
test('isolate first staff dispatch and distinguish timeouts from refusals and cancellation',()=>{
 assert.equal(coverageWindow([{url:c.website+'kontakt'},{url}],0),1);
 const e={code:'SCOUT_NO_PAGE',researchTrace:[{provider:'direct',failureKind:'timeout'}]};
 assert.equal(directTimeoutOnly(e),true);
 assert.equal(directTimeoutOnly(new DOMException('timeout','TimeoutError')),true);
 for(const x of [{...e,status:403},{...e,code:'SCOUT_SOURCE_REFUSED'},new DOMException('cancel','AbortError'),{...e,researchTrace:[...e.researchTrace,{provider:'firecrawl'}]}])assert.equal(directTimeoutOnly(x),false);
});
