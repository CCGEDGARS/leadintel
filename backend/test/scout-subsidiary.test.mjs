import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {scoutAllowedPage,retainScoutBuyers} from '../src/scout-buyer-evidence.js';
import {compactBuyerCheckpoint,readBuyerCheckpoint} from '../src/buyer-checkpoint.js';
const ui=createRequire(import.meta.url)('../../customer/company-dossier-ui.js');
const D=globalThis.LeadIntelDiscovery;
const c={company:'Forge AS',market:'Norway',domain:'forge.no',website:'https://forge.no/',buyerSearchMode:'user_selected_target',people:[]};
const url=c.website+'kontakt-oss/';
const body='Kontakt oss – Forge AS\n# Forge Produksjon AS\n##### Eva Lind\nØkonomi-/innkjøpsansvarlig\n[22 33 44 55](tel:22334455)\n## Forge Service AS\n##### Per Holm\nProsjektleder\n[22 33 44 56](tel:22334456)';
function capture(markdown=body,overrides={}){
 const directories=[];
 const held=scoutAllowedPage({url,markdown,sourceRead:true,...overrides},c,null,d=>directories.push(d));
 assert.equal(held.sourceRead,false);
 assert.doesNotMatch(JSON.stringify(held),/Eva Lind|Per Holm|22334455/);
 return directories[0]?.staff||[];
}
test('legal employer survives normalization and compressed reopen, distinct from parent contacts',()=>{
 const staff=capture();
 assert.deepEqual(staff.map(p=>[p.name,p.employer,p.phone]),[['Eva Lind','Forge Produksjon AS','22 33 44 55'],['Per Holm','Forge Service AS','22 33 44 56']]);
 const review={company:c.company,market:c.market,domain:c.domain,items:[],directories:[{url,functions:['projects'],staff}]};
 const saved=D.normalizeDiscoveryState({selectedProspects:[{...c,buyerDiscovery:{scoutReview:review}}]}).selectedProspects[0];
 const reopened=readBuyerCheckpoint(compactBuyerCheckpoint(JSON.stringify({...saved,pad:'x'.repeat(40000)})));
 retainScoutBuyers(reopened,[]);
 assert.deepEqual(reopened.people,[]);
 assert.deepEqual(reopened.buyerDiscovery.scoutReview.directories[0].staff,staff);
 assert.match(ui.render(reopened),/Listed employer — Forge Produksjon AS.*Eva Lind.*Listed employer — Forge Service AS.*Per Holm/);
 assert.doesNotMatch(ui.render({...reopened,company:'Other AS'}),/Eva Lind|Per Holm/);
 assert.doesNotMatch(ui.render({...reopened,market:'Sweden'}),/Eva Lind|Per Holm/);
});
test('refuse historical, mismatched and repeated employers, duplicated identities and unreliable channels',()=>{
 for(const bad of ['## Tidligere ansatte\n'+body,body+'\nArbeidsgiver: Other AS',body+'\n# Forge Service AS',body.replace('– Forge AS','– Else AS'),body.replace('Per Holm','Eva Lind')])assert.deepEqual(capture(bad),[]);
 assert.deepEqual(capture(body,{sourceRead:false}),[]);
 assert.deepEqual(capture(body,{url:'https://other.no/kontakt/'}),[]);
 for(const bad of [body.replace('22334455','22334459'),body+'\n22 33 44 55'])assert.equal(capture(bad)[0].phone,undefined);
});
const city='Kontaktpersoner — Forge\n## Harstad\n### Prosjekt\n[Per Holm](https://forge.no/kontaktpersoner/per)\nProsjektleder\n[22 33 44 56](tel:22334456)\nFORGE PROSJEKT AS\n8626 Mo i Rana\nFORGE HARSTAD AS\n9409 Harstad';
test('town with one published legal address is only a hypothesis and never carries channels',()=>{
 assert.deepEqual(capture(city),[{employer:'FORGE HARSTAD AS',location:'Harstad',name:'Per Holm',title:'Prosjektleder'}]);
 for(const alt of [city.replace('Mo i Rana','Harstad'),city.replace('9409 Harstad','9409 Oslo'),city.replace('https://forge.no','https://other.no')])assert.deepEqual(capture(alt),[]);
 assert.equal(D.directoryReviewStaff([{...capture(city)[0],phone:'22334455'}],c.company)[0].phone,undefined);
});
test('scope staff leads to the selected function and never accept foreign tel targets',()=>{
 const rows=[];
 scoutAllowedPage({url,markdown:body,sourceRead:true},{...c,buyerRoles:['Purchasing Manager']},null,x=>rows.push(x));
 assert.deepEqual(rows[0].staff.map(x=>x.name),['Eva Lind']);
 assert.equal(capture(body.replace('tel:22334455','tel:+4622334455'))[0].phone,undefined);
});
