import test from 'node:test';
import assert from 'node:assert/strict';
import {scoutAllowedPage,retainScoutBuyers} from '../src/scout-buyer-evidence.js';
import {websiteStaffCards} from '../src/website-contact-staff.js';
import {localRoles} from '../src/scout-local-search.js';
import {independentLinks,alternativeIndex} from '../src/scout-associations.js';
import {score} from '../../scripts/score-scout-coverage.mjs';
const se={market:'Sweden',company:'Exempel',domain:'exempel.se',buyerRoles:['Project Manager']};
const dk={market:'Denmark',company:'Example Maskinfabrik',domain:'example.dk',buyerRoles:['Project Manager','Production Manager']};
const page=(c,markdown)=>({sourceRead:true,url:'https://'+c.domain+'/kontakt/',markdown});
const read=(c,m)=>scoutAllowedPage(page(c,m),c);
test('regional legal name needs exact brand, address and independent trading name',()=>{
 const text='Kontakt - Exempel\n###### Exempel\n### Eva Lind\nProjektledare\neva@exempel.se\nExempel i Lund AB Box 75\n© Exempel 2026';
 const p=read(se,text);
 assert.ok(p.scoutFirstParty);
 assert.equal(websiteStaffCards(p,se)[0]?.title,'Projektledare');
 assert.equal(websiteStaffCards(page(se,text),se).length,0);
 for(const other of [text.replace('©',''),text+'\nExempel i Umeå AB Box 3',text+'\nAnnan AB',text.replace('Lund AB Box 75','Lund AB')])assert.equal(read(se,other).scoutHold,'employer_conflict');
});
test('a publisher credit never overrides a conflicting employer, and a projected role survives attribution',()=>{
 const text='Kontakt Example Maskinfabrik | Service\nOm Example Maskinfabrik\n**Eva Lind** – Project Manager\neva@example.dk\nExample Maskinfabrik A/S\nCopyright 2026 – Example All Rights Reserved – Website by [Studio ApS](https://studio.dk/)';
 const original=page(dk,text),checked=scoutAllowedPage(original,dk);
 assert.equal(original.markdown,text);
 assert.match(checked.markdown,/#### Eva Lind\nProject Manager/);
 const result={...dk,people:websiteStaffCards(checked,dk)};
 retainScoutBuyers(result,[checked]);assert.equal(result.people.length,1);
 for(const m of [text.replace('Website by','Partners'),text+'\nOther ApS',text.replace('Om Example','Om Other'),text+'\nEmployer: Other ApS'])assert.equal(read(dk,m).scoutHold,'employer_conflict');
 assert.doesNotMatch(read(dk,text.replace('eva@','info@')).markdown,/#### Eva/);
});
test('split headings and map query parameters do not identify a second employer',()=>{
 const c={...dk,company:'Example Maskinfabrik A/S'};
 const body='Example Maskinfabrik A/S\n#### **Example**\n**Maskinfabrik A/S**\n[Map](https://maps.google.com/?q=Other+A/S)';
 assert.ok(read(c,body).scoutFirstParty);
 assert.equal(read(c,body.replace('**Example**','**West**')).scoutHold,'employer_conflict');
 assert.equal(read(c,body.replace('[Map]','[Other A/S]')).scoutHold,'employer_conflict');
});
test('only an exact unambiguous subsidiary heading can own its delimited staff',()=>{
 const c={company:'Forge Service AS',domain:'forge.no',market:'Norway'};
 const body='# Forge Service AS\n#### Eva Lind\nProsjektleder\neva@forge.no\n## Forge Produksjon AS\n#### Per Holm\nProsjektleder\nper@forge.no';
 const p=read(c,body);
 assert.ok(p.scoutFirstParty);assert.match(p.markdown,/Eva Lind/);assert.doesNotMatch(p.markdown,/Per Holm/);
 for(const company of ['Forge','Forge AS','Other AS'])assert.equal(read({...c,company},body).scoutHold,'employer_conflict');
 for(const m of [body+'\n# Forge Service AS','## Former\n'+body,body.replaceAll('# ','')])assert.equal(read(c,m).scoutHold,'employer_conflict');
});
test('independent catalog matches published domain or exact slug only',async()=>{
 const signal=new AbortController().signal;
 const fake=links=>async url=>({data:{metadata:{sourceURL:url},links}});
 const root=alternativeIndex('Norway','steel');
 assert.deepEqual(await independentLinks(root,{domain:'forge.no'},fake(['https://forge.no.evil.no/','http://www.forge.no/']),signal),[root]);
 assert.deepEqual(await independentLinks(root,{domain:'other.no'},fake([]),signal),[]);
 const hi=alternativeIndex('Denmark','welding'),match='https://www.hi-industri.dk/leverandoerkatalog/leverandoer/example-maskinfabrik-a-s';
 assert.deepEqual(await independentLinks(hi,dk,fake([match,match+'-other',match+'?secret=1']),signal),[match]);
 assert.equal(alternativeIndex('Norway','training'),'');
});
test('score keeps the original title count separate from role hypotheses and omits unsourced rows',()=>{
 const s=score([{domain:dk.domain,people:['Supply Chain Manager','Production Manager','Driftsleder - teknik','Senior Projekt Manager','Projektleder','Formann montasje','Sales Manager'].map(t=>[t,true,false,true]).concat([['Operations Manager',true,false,false]])}]);
 assert.equal(s.legacy.people,1);assert.equal(s.expanded.people,6);assert.equal(s.potentialDecision.people,3);assert.equal(s.influencer.people,3);
 assert.ok(localRoles(dk).includes('Driftsleder'));
});
test('a Danish website credit with a legal-looking domain cannot hide a real second company',()=>{
 const c={...dk,company:'ABC A/S',domain:'abc-as.dk'};
 const m='### ABC A/S\n**A/S nummer:** 123456\nABC-AS.DK er udviklet af Studio.dk';
 assert.ok(read(c,m).scoutFirstParty);
 assert.equal(read(c,m+'\nNew AS').scoutHold,'employer_conflict');
});
test('mixed rosters cannot lend a person, a contact channel or a link to another subsidiary',()=>{
 const c={company:'Forge Service AS',domain:'forge.no',market:'Norway',buyerRoles:['Project Manager']};
 const body='# Forge Produksjon AS\n#### Eva Lind\nProsjektleder\neva@forge.no\n## Forge Service AS\n#### Per Holm\nProsjektleder\nper@forge.no';
 const p=scoutAllowedPage({...page(c,body),links:['https://forge.no/eva']},c);
 const result={...c,people:websiteStaffCards(p,c)};
 retainScoutBuyers(result,[p]);
 assert.deepEqual(result.people.map(x=>x.name),['Per Holm']);
 assert.doesNotMatch(JSON.stringify([p,result.people]),/Eva Lind|eva@forge|\/eva/);
 assert.equal(read(c,body+'\n## Forge Service AS').scoutHold,'employer_conflict');
 assert.equal(read(c,body+'\nArbeidsgiver: Forge Produksjon AS').scoutHold,'employer_conflict');
});
test('alternate public source can fail or be canceled without promoting a record',async()=>{
 const root=alternativeIndex('Sweden','metalworking');
 let count=0;
 const readIndex=async()=>{count++;throw Error('offline')};
 await assert.rejects(independentLinks(root,se,readIndex,AbortSignal.abort(),1000),/offline/);
 await assert.rejects(independentLinks(root,se,readIndex,new AbortController().signal,2000),/offline/);
 await assert.rejects(independentLinks(root,se,readIndex,new AbortController().signal,3000),/temporarily/);
 assert.equal(count,2);
});
