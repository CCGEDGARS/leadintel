const test = require('node:test');
const assert = require('node:assert/strict');
const {
  normalizeEmail,buildGmailComposeUrl,confirmSend,classifyReply,recordReply,recordOutcome,recommendedPipelineStage,buildLearningSummary,normalizeDeliveryState
}=require('../delivery-engine.js');

const {approveMessage}=require('./helpers/approved-message.cjs');
const approvedPackage=approveMessage({
  domain:'example.com',company:'Example Manufacturing',approved:true,approvedAt:'2026-08-23T08:00:00.000Z',
  drafts:{tone:'consultative',emailSubject:'Capacity expansion',emailBody:'Hello Anna,\n\nI noticed your expansion programme. Would it be useful to compare options?\n\nBest,'},
  dossier:{recommendedOffer:'Industrial engineering',market:'Sweden',matchedSignals:[{name:'Expansion'}]}
},{email:'anna@example.com',name:'Anna Fixture'});

function emptyState(){return normalizeDeliveryState({});}

test('normalizeEmail accepts normal addresses and rejects unsafe/invalid values',()=>{
  assert.equal(normalizeEmail('  Anna@Example.com '),'anna@example.com');
  assert.equal(normalizeEmail('not-an-email'),'');
  assert.equal(normalizeEmail('a@b'),'');
  assert.equal(normalizeEmail('anna@example.com\nBcc:test@example.com'),'');
});

test('buildGmailComposeUrl requires approved package and encodes approved content',()=>{
  const url=buildGmailComposeUrl(approvedPackage,'anna@example.com');
  assert.match(url,/^https:\/\/mail\.google\.com\/mail\/\?/);
  const parsed=new URL(url);
  assert.equal(parsed.searchParams.get('to'),'anna@example.com');
  assert.equal(parsed.searchParams.get('su'),'Capacity expansion');
  assert.match(parsed.searchParams.get('body'),/noticed your expansion programme/);
  assert.equal(buildGmailComposeUrl({...approvedPackage,approved:false},'anna@example.com'),'');
  assert.equal(buildGmailComposeUrl(approvedPackage,'bad-email'),'');
});

test('confirmSend requires approval and records a connector-neutral send event',()=>{
  const denied=confirmSend(emptyState(),{...approvedPackage,approved:false},'anna@example.com','2026-08-23T09:00:00.000Z');
  assert.equal(denied.error,'Approved outreach package required');
  const next=confirmSend(emptyState(),approvedPackage,'anna@example.com','2026-08-23T09:00:00.000Z');
  assert.equal(next.error,'');
  assert.equal(next.state.opportunities[0].recipientEmail,'anna@example.com');
  assert.equal(next.state.opportunities[0].deliveryChannel,'gmail-compose');
  assert.equal(next.state.opportunities[0].sentAt,'2026-08-23T09:00:00.000Z');
  assert.equal(next.state.activity[0].type,'message.sent');
  assert.equal(recommendedPipelineStage(next.state.opportunities[0]),'Contacted');
});

test('classifyReply is conservative but detects meeting, positive, objection, not-now, referral, unsubscribe and out-of-office',()=>{
  assert.equal(classifyReply('Can we schedule a call next Tuesday at 10?'),'meeting_request');
  assert.equal(classifyReply('Yes, this sounds interesting. Please send more information.'),'positive');
  assert.equal(classifyReply('We already have a supplier and your price is too high.'),'objection');
  assert.equal(classifyReply('Not now, please contact me again next quarter.'),'not_now');
  assert.equal(classifyReply('Please speak with Marta in procurement instead.'),'referral');
  assert.equal(classifyReply('Please unsubscribe me from future emails.'),'unsubscribe');
  assert.equal(classifyReply('I am out of office until September 2.'),'out_of_office');
  assert.equal(classifyReply('Thanks for your email.'),'neutral');
});

test('recordReply records meeting intent without claiming a booked meeting',()=>{
  let state=confirmSend(emptyState(),approvedPackage,'anna@example.com','2026-08-23T09:00:00.000Z').state;
  let result=recordReply(state,'example.com','Thanks, can we schedule a call on Thursday?','2026-08-23T10:00:00.000Z');
  assert.equal(result.error,'');
  assert.equal(result.record.latestReplyCategory,'meeting_request');
  assert.equal(result.record.replies.length,1);
  assert.equal(recommendedPipelineStage(result.record),'Replied');

  state=confirmSend(emptyState(),approvedPackage,'anna@example.com','2026-08-23T09:00:00.000Z').state;
  result=recordReply(state,'example.com','Thanks for the information.','2026-08-23T10:00:00.000Z');
  assert.equal(recommendedPipelineStage(result.record),'Replied');
});

test('recordOutcome validates commercial stages and never loses an existing later outcome',()=>{
  let state=confirmSend(emptyState(),approvedPackage,'anna@example.com','2026-08-23T09:00:00.000Z').state;
  let result=recordOutcome(state,'example.com','Proposal','2026-08-24T09:00:00.000Z');
  assert.equal(result.record.outcomeStage,'Proposal');
  result=recordOutcome(result.state,'example.com','Meeting','2026-08-24T10:00:00.000Z');
  assert.equal(result.record.outcomeStage,'Proposal');
  result=recordOutcome(result.state,'example.com','Won','2026-08-25T10:00:00.000Z');
  assert.equal(result.record.outcomeStage,'Won');
  const invalid=recordOutcome(result.state,'example.com','Discovered','2026-08-25T11:00:00.000Z');
  assert.equal(invalid.error,'Invalid outcome stage');
});

test('normalizeDeliveryState preserves all saved opportunity records, replies and activity',()=>{
  const opportunities=Array.from({length:70},(_,i)=>({domain:`c${i}.com`,company:`C${i}`,recipientEmail:`x${i}@c${i}.com`,sentAt:'2026-08-23T09:00:00.000Z',replies:Array.from({length:30},(__,j)=>({id:`r${j}`,text:'hello',category:'neutral',at:'2026-08-23T10:00:00.000Z'}))}));
  const activity=Array.from({length:250},(_,i)=>({id:`a${i}`,type:'message.sent',domain:'x.com',at:'2026-08-23T09:00:00.000Z'}));
  const state=normalizeDeliveryState({selectedDomain:'c0.com',opportunities,activity});
  assert.equal(state.opportunities.length,70);
  assert.equal(state.opportunities[0].replies.length,30);
  assert.equal(state.activity.length,250);
  assert.equal(state.connector.id,'gmail-compose');
  assert.equal(state.connector.syncMode,'manual-confirmation');
});

test('buildLearningSummary calculates funnel metrics and waits for minimum sample before recommendations',()=>{
  let state=emptyState();
  const outreach=[];const pipeline=[];
  for(let i=0;i<5;i++){
    const pkg=approveMessage({...approvedPackage,domain:`c${i}.com`,company:`C${i}`,drafts:{...approvedPackage.drafts,tone:i<3?'consultative':'direct'},dossier:{...approvedPackage.dossier,market:'Sweden',recommendedOffer:'Industrial engineering',matchedSignals:[{name:'Expansion'}]}},{email:`buyer${i}@c${i}.com`});
    state=confirmSend(state,pkg,`buyer${i}@c${i}.com`,`2026-08-23T0${i}:00:00.000Z`).state;
    outreach.push(pkg);
    pipeline.push({domain:pkg.domain,market:'Sweden',matchedSignals:[{name:'Expansion'}],stage:'Contacted'});
    if(i<3)state=recordReply(state,pkg.domain,i<2?'Can we schedule a call?':'Sounds interesting.',`2026-08-24T0${i}:00:00.000Z`).state;
  }
  const summary=buildLearningSummary(state,outreach,pipeline,3);
  assert.equal(summary.metrics.sent,5);
  assert.equal(summary.metrics.replied,3);
  assert.equal(summary.metrics.meetings,0);
  assert.equal(summary.byTone.find(x=>x.key==='consultative').sent,3);
  assert.ok(summary.recommendations.some(x=>/Consultative/i.test(x)));

  const tooSmall=buildLearningSummary(normalizeDeliveryState({opportunities:state.opportunities.slice(0,2),activity:state.activity}),outreach.slice(0,2),pipeline.slice(0,2),3);
  assert.equal(tooSmall.recommendations.length,0);
});

test('learning recommendations are generated in selected Latvian',()=>{
  let state=emptyState();const outreach=[];const pipeline=[];
  for(let i=0;i<3;i++){
    const pkg=approveMessage({...approvedPackage,domain:`lv${i}.com`,company:`LV ${i}`,drafts:{...approvedPackage.drafts,tone:'consultative'},dossier:{...approvedPackage.dossier,market:'Latvija',recommendedOffer:'Darba vietu aprīkojums',matchedSignals:[{name:'Paplašināšanās'}]}},{email:`buyer${i}@lv${i}.com`});
    state=confirmSend(state,pkg,`buyer${i}@lv${i}.com`,`2026-08-23T0${i}:00:00.000Z`).state;
    state=recordReply(state,pkg.domain,'Can we schedule a call?',`2026-08-24T0${i}:00:00.000Z`).state;
    outreach.push(pkg);pipeline.push({domain:pkg.domain,market:'Latvija',matchedSignals:[{name:'Paplašināšanās'}]});
  }
  const summary=buildLearningSummary(state,outreach,pipeline,3,'lv');
  assert.ok(summary.recommendations.length>0);
  assert.match(summary.recommendations[0],/nosūtījumi/);
  assert.match(summary.recommendations[0],/atbilžu rādītājs/);
  assert.match(summary.recommendations[0],/konsultatīvs/i);
  assert.doesNotMatch(summary.recommendations[0],/consultative/i);
  assert.doesNotMatch(summary.recommendations[0],/\b(?:sends|reply rate|Keep prioritizing)\b/i);
});

test('activity history is per recipient; legacy company-level events still show for both (audit 7 Dec 2026, finding 6)',()=>{
  const {activityForRecord}=require('../delivery-engine.js');
  const benPackage=approveMessage({...approvedPackage,drafts:{...approvedPackage.drafts,emailBody:'Hello Ben,\n\nI noticed your expansion programme. Would it be useful to compare options?\n\nBest,'}},{email:'ben@example.com',name:'Ben Fixture'});
  let state=confirmSend(emptyState(),approvedPackage,'anna@example.com','2026-08-23T09:00:00.000Z').state;
  const ben=confirmSend(state,benPackage,'ben@example.com','2026-08-23T09:05:00.000Z');assert.equal(ben.error,'');state=ben.state;
  state.activity.push({id:'legacy',type:'message.sent',domain:'example.com',at:'2026-08-01T09:00:00.000Z'});
  const anna=state.opportunities.find(row=>row.recipientEmail==='anna@example.com'),benRecord=state.opportunities.find(row=>row.recipientEmail==='ben@example.com');
  assert.ok(anna&&benRecord&&anna.id!==benRecord.id);
  const annaRows=activityForRecord(state,anna),benRows=activityForRecord(state,benRecord);
  assert.deepEqual(annaRows.filter(r=>r.recordId).map(r=>r.recordId),[anna.id]);
  assert.deepEqual(benRows.filter(r=>r.recordId).map(r=>r.recordId),[benRecord.id]);
  assert.ok(annaRows.some(r=>r.id==='legacy')&&benRows.some(r=>r.id==='legacy'),'old events stay visible as company history');
  state.activity.push({id:'other-co',type:'message.sent',domain:'other.example',at:'2026-08-24T09:00:00.000Z',recordId:'other-record'});
  const unsent=activityForRecord(state,null,'example.com');assert.equal(unsent.some(r=>r.domain==='other.example'),false,'with no record selected, only this company\'s history shows');assert.ok(unsent.length>=3);
});
