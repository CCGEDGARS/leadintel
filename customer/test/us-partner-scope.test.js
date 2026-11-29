const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),{JSDOM}=require('jsdom');
const geo=require('../us-market'),profile=require('../profile-engine'),lists=require('../company-lists');
const website='https://partner.example/',proof=quote=>[{url:website,quote}];

test('a US scope survives reload and freezes into a saved list; earlier nationwide snapshots retain their format',()=>{
  const main=profile.normalizeSavedState({targetMarkets:['USA'],usStates:['VA','bogus','OR','OR']});
  assert.deepEqual(main.usStates,['OR','VA']);
  const available=lists.options(main);
  const config=lists.configuration({count:1,markets:['United States'],signalIds:['test']},{...available,signals:[{id:'test'}]});
  assert.deepEqual(config.usStates,['OR','VA']);
  assert.equal(profile.normalizeSavedState({...main,targetMarkets:['Canada']}).usStates,undefined);
  const snapshot=lists.normalizeSearchSnapshot({context:config,rows:[{company:'Partner',usFootprint:{url:website,label:'Virginia showroom',quote:'Visit our showroom in Virginia.'}}]});
  main.usStates=['TX'];
  assert.deepEqual(snapshot.context.usStates,['OR','VA']);
  assert.deepEqual(lists.normalizeSearchSnapshot(snapshot),snapshot);
  assert.equal(lists.normalizeSearchSnapshot({rows:[{company:'Legacy'}]}).context.usStates,undefined);
});

test('operating footprint and national eligibility have distinct evidence requirements',()=>{
  const local=proof('Our headquarters are in Pennsylvania. Visit our showroom in Richmond, VA 23219.');
  assert.match(geo.match(['VA'],local).label,/Virginia/);
  assert.equal(geo.match(['PA'],local),null);
  assert.equal(geo.match(['VA'],proof('Our showroom is in West Virginia.')),null);
  assert.equal(geo.match(['OR'],proof('We do not operate a showroom in Oregon.')),null);
  assert.equal(geo.match(['OR'],proof('We are a distributor in Pennsylvania.')).label,'Coverage unverified');
  assert.equal(geo.match(['OR'],proof('We are an importer in Pennsylvania. We supply dealers nationwide.')).label,'National coverage');
  assert.match(geo.match(['ME'],proof('We are a distributor. We serve the Pacific Northwest.')).label,/Pacific Northwest/);
  assert.equal(geo.match(['OR'],proof('Our supplier is a distributor.')),null);
  assert.match(geo.match(['TX'],proof('Our Gulf Coast showroom is in Texas.')).climate,/Review/);
});

test('picker defaults to nationwide, supports state search, apply, cancel and restoring all states',()=>{
  const w=new JSDOM(fs.readFileSync(require.resolve('../index.html'),'utf8'),{runScripts:'outside-only'}).window;
  for(const file of ['us-market','us-state-picker'])w.eval(fs.readFileSync(require.resolve('../'+file+'.js'),'utf8'));
  const doc=w.document,row=doc.querySelector('#us-scope'),dialog=doc.querySelector('#us-state-dialog');
  dialog.showModal=()=>dialog.setAttribute('open','');dialog.close=()=>dialog.removeAttribute('open');
  let saved=[];const draw=()=>w.LeadIntelUSPicker.render(['United States'],saved,codes=>{saved=Array.from(codes);draw();},'workspace');
  draw();assert.match(row.textContent,/All 50 states/);
  row.querySelector('button').click();dialog.querySelector('[value=some]').click();
  assert.equal(dialog.querySelector('[data-apply]').disabled,true);
  const search=dialog.querySelector('[type=search]');search.value='OR';search.dispatchEvent(new w.Event('input'));
  assert.equal(dialog.querySelector('[value=OR]').parentNode.hidden,false);dialog.querySelector('[value=OR]').click();
  dialog.querySelector('[data-apply]').click();assert.deepEqual(saved,['OR']);assert.match(row.textContent,/Local partners: Oregon/);
  row.querySelector('button').click();dialog.querySelector('[value=all]').click();dialog.querySelector('[data-cancel]').click();assert.deepEqual(saved,['OR']);
  row.querySelector('button').click();dialog.querySelector('[value=all]').click();dialog.querySelector('[data-apply]').click();assert.deepEqual(saved,[]);
  w.close();
});

test('Oregon ranked results keep a national importer and exclude a Nevada-only showroom',()=>{
  const discovery=require('../discovery-engine');
  const candidates=[['oregon','Visit our showroom in Oregon.'],['national','We are an importer. We distribute nationwide.'],['nevada','Visit our showroom in Nevada.']].map(([company,quote])=>{
    const domain=company+'.example';
    return {company,domain,market:'United States',evidence:[{url:'https://'+domain+'/about',quote}]};
  });
  const ranked=discovery.rankCompanyResults({candidates},{usStates:['OR']});
  assert.deepEqual(ranked.rows.map(row=>row.candidate.company),['national','oregon']);
  assert.equal(ranked.rows[0].usFootprint.label,'National coverage');
  assert.equal(discovery.rankCompanyResults({candidates}).total,3);
});
