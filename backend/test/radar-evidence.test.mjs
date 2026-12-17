import {test} from 'node:test';
import assert from 'node:assert/strict';
import Model from '../../customer/monitoring-model.js';
import {matchEvidence} from '../src/radar-evidence.js';

const workflow = Model.normalizeWorkflow({purpose:'custom', messageMode:'draft',
  queryTerms:['production facility'], radar:{version:1,writing:'personalized'}});
const line = 'Fixture Works announced a new production facility in Sweden.';
function notice(sentence) {
  return Model.extractEvents({url:'https://manufacturer.example/news',sourceRead:true,
    text:['# Investment update','Published: 2026-12-17','Company: Fixture Works',
      'Reference: A23',sentence,'Unrelated private text.'].join('\n')},workflow)[0];
}

test('custom expansion survives a generic headline and workflow reload',()=>{
  const event = notice(line);
  const reopened = Model.normalizeWorkflow(JSON.parse(JSON.stringify(workflow)));
  assert.equal(Model.assessEvent(event,reopened,'2026-12-17T13:00Z').relevant,true);
  assert.equal(event.title,'Investment update');
  assert.deepEqual(matchEvidence(event,reopened),{sourceSentence:line});
  const conditional = 'Fixture Works will open a production facility in the U.S. only if permits are approved.';
  assert.equal(matchEvidence(notice(conditional),reopened).sourceSentence,conditional);
  const negative = 'Fixture Works has not approved the production facility.';
  assert.equal(matchEvidence(notice(negative),reopened).sourceSentence,negative);
});

test('withhold ambiguous, long, contact-bearing and unreviewed evidence',()=>{
  for (const text of ['Other Company plans a production facility.',
    'Fixture Works plans a production facility, email a@example.test.',
    'Fixture Works plans a production facility, call +371 2222 2222.',
    'Fixture Works plans a production facility '+'x'.repeat(360)+'.']) {
    assert.deepEqual(matchEvidence(notice(text),workflow),{});
  }
  const event = notice(line);
  for (const patch of [{sensitive:true},{sourceRead:false},{access:'restricted'},
    {subjects:[...event.subjects,...event.subjects]}])
    assert.deepEqual(matchEvidence({...event,...patch},workflow),{});
  for (const patch of [{messageMode:'automatic'},{radar:{auto:true}},{purpose:'court'}])
    assert.deepEqual(matchEvidence(event,{...workflow,...patch}),{});
});

test('withdrawn or denied opportunities stay in review after serializing the evidence',()=>{
  for (const sentence of ['Fixture Works cancelled plans for a production facility.',
    'Fixture Works has not approved the production facility.',
    'Fixture Works has no plans for a production facility.',
    'The production facility was postponed indefinitely.',
    'Production facility. Projekts ir atcelts.', 'Production facility. Projektet har ställts in.']) {
    const event=JSON.parse(JSON.stringify(notice(sentence)));
    const a=Model.assessEvent(event,workflow,'2026-12-17T13:00Z');
    assert.equal(a.relevant,false,sentence);assert.equal(a.score,0);
    assert.ok(a.gaps.some(g=>g.includes('withdrawn')));
  }
  assert.equal(Model.assessEvent(notice(line),workflow,'2026-12-17T13:00Z').relevant,true);
});

test('one entry cannot borrow another organization, trigger, reference or publication date',()=>{
  const text='Published: 2026-12-17\nCompany: Fixture Works\nReference: A23\nWinter hours.\n'+
    'Published: 2026-12-17\nCompany: Other Ltd\nReference: B42\nOther Ltd opened a production facility.';
  const source={url:'https://manufacturer.example/news',sourceRead:true,text};
  const [ambiguous]=Model.extractEvents(source,workflow);
  assert.equal(Model.assessEvent(ambiguous,workflow,'2026-12-17T13:00Z').relevant,false);
  const old={...notice(line),bodyText:text.replace(/\s+/g,' ')};
  assert.equal(Model.assessEvent(old,workflow,'2026-12-17T13:00Z').relevant,false);
  const separated=Model.extractEvents({...source,text:'# A\n'+text.replace('\nPublished','\n#### B\nPublished')},workflow);
  assert.deepEqual(separated.map(e=>Model.assessEvent(e,workflow,'2026-12-17T13:00Z').relevant),[false,true]);
  assert.equal(separated[1].subjects[0].name,'Other Ltd');
});

test('page test shares target, threshold and evidence rules, allowing only old dates as baseline exceptions',()=>{
  const preview=(e,minimumScore=70,target='')=>Model.radarPreview(e,{workflow:{...workflow,radar:{...workflow.radar,target}},minimumScore},'2026-12-17T13:00Z');
  assert.equal(preview(notice(line)).canActivate,true);
  assert.equal(preview(notice(line),70,'Different').canActivate,false);
  assert.equal(preview({...notice(line),reference:''},100).canActivate,false);
  assert.equal(preview({...notice(line),publishedAt:'2026-12-20'}).canActivate,false);
  const old=preview({...notice(line),publishedAt:'2025-01-01'});
  assert.equal(old.canActivate,true);assert.equal(old.relevant,false);assert.equal(old.baselineOnly,true);
  assert.equal(preview(notice('Cancelled production facility.')).canActivate,false);
});

test('bounded boards keep the newest notices and disclose partial coverage',()=>{
 const rows=Array.from({length:22},(_,i)=>'# Update\nPublished: 2026-12-'+String(i+1).padStart(2,'0')+'\nCompany: Fixture Works\nReference: R'+i+'\n'+line);
 const events=Model.extractEvents({url:'https://manufacturer.example/news',sourceRead:true,text:rows.join('\n')},workflow);
 assert.equal(events.length,20);assert.equal(events[0].reference,'R21');
 assert.equal(events[0].omittedEntries,2);
 assert.equal(Model.radarCycleHours({workflow:{...workflow,readMode:'page'},customSources:rows.slice(0,20),frequency:'daily',researchDepth:'quick'}),120);
});

test('headings within a notice retain the complete status and single-article publication metadata',()=>{
 const source={url:'https://manufacturer.example/news',sourceRead:true,publishedDate:'2026-12-17'};
 const article='# Production facility\nCompany: Fixture Works\nReference: A23\n## Details\n'+line;
 const assess=text=>Model.extractEvents({...source,text},workflow).map(e=>Model.assessEvent(e,workflow,'2026-12-17T13:00Z').relevant);
 assert.deepEqual(assess(article),[true]);
 assert.deepEqual(assess(article+'\n## Status update\nThe production facility was cancelled.'),[false]);
 const dated='Published: 2026-12-17\n'+line;
 assert.deepEqual(assess(article+'\n'+dated+'\n## Update\nWithdrawn.\n# Other\nCompany: Other Ltd\nReference: B42\n'+dated),[false,true]);
 assert.deepEqual(assess(article+'\n# Other\nCompany: Other Ltd\nReference: B42\n'+line),[false,false]);
});
