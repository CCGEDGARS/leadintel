const test=require('node:test');const assert=require('node:assert/strict');const path=require('node:path');const {pathToFileURL}=require('node:url');
const load=()=>import(pathToFileURL(path.join(__dirname,'..','messages-hub.js')).href);

test('Messages hub shows the four kinds of outreach with an action each',async()=>{
 const hub=await load();
 assert.deepEqual(hub.CARDS.map(c=>c.key),['triggers','events','campaigns','followUps']);
 const html=hub.render(null);
 for(const a of ['radar-setup','radar-inbox','event-setup','studio','studio-templates','buyers','conversations'])assert.match(html,new RegExp('data-mh="'+a+'"'));
 assert.match(html,/Consent note/);assert.match(html,/You decide the sequence/);
});

test('status lines use counts only and say plainly when nothing is set up',async()=>{
 const hub=await load();
 const empty={triggers:{monitors:0,active:0,automatic:0,newFindings:0,draftsToReview:0,sent:0},campaigns:{buyerCampaigns:0,studioTemplates:0,studioCampaigns:0,running:0},followUps:{presets:0,activePlans:0,sentEmails:0,replies:0},delivery:{automatic:false,testOnly:true,testRecipients:1}};
 assert.equal(hub.statusLine('triggers',empty),'No triggers yet.');
 assert.equal(hub.statusLine('campaigns',empty),'No campaigns yet.');
 assert.equal(hub.statusLine('followUps',empty),'No follow-ups yet.');
 assert.match(hub.deliveryLine(empty),/off on the server/);
 const busy={...empty,triggers:{monitors:2,active:1,automatic:1,newFindings:1,draftsToReview:3,sent:4},followUps:{presets:1,activePlans:2,sentEmails:5,replies:1},delivery:{automatic:true,testOnly:true,testRecipients:1}};
 assert.equal(hub.statusLine('triggers',busy),'2 triggers · 1 active · 1 automatic · 1 new finding · 3 to review · 4 sent');
 assert.equal(hub.statusLine('followUps',busy),'1 follow-up preset · 2 active plans · 5 emails sent · 1 reply');
 assert.match(hub.deliveryLine(busy),/test inbox/);
 assert.match(hub.statusLine('campaigns',{campaigns:null}),/unavailable/);
});

test('rendered hub escapes server text',async()=>{
 const hub=await load();
 assert.doesNotMatch(hub.render({triggers:null,campaigns:null,followUps:null,delivery:null}),/<script/);
});
