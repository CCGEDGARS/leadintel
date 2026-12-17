const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync(require.resolve('../monitoring-inbox.js'),'utf8');
function open({available=false,allowed=false,lang='en',role='owner'}={}){
 const copied=[],note={},message={id:'review',status:'draft',subject:'New plant',body:'Hello,\n\nCan we help?'};
 const root={document:{documentElement:{lang}},navigator:{clipboard:{writeText:async text=>copied.push(text)}}};
 const setup={available,allowed,role,message,note};root.setup=setup;
 vm.runInNewContext(source.replace('return {configure,open,close,escape:esc};',`
   detail={messages:[root.setup.message],canApproveAutomatic:root.setup.allowed};
   inbox={role:root.setup.role,automaticDeliveryAvailable:root.setup.available};
   dialog={querySelector:()=>root.setup.note};context={};deps={current:()=>true};
   return {draftActions,action};
 `),root);
 const view=root.LeadIntelMonitoringInbox;
 return {message,copied,note,html:view.draftActions(message,role==='owner'),
  click:act=>view.action({target:{closest:()=>({dataset:{mi:act,id:message.id},isConnected:true})}})};
}
test('manual draft copies the exact subject and body without issuing a delivery request',async()=>{
 for(const options of [{},{available:true},{allowed:true},{lang:'lv'}]){
  const r=open(options);assert.doesNotMatch(r.html,/data-mi="approve"/);
  assert.match(r.html,/copy-body/);assert.match(r.html,/copy-subject/);
  await r.click('copy-subject');await r.click('copy-body');
  assert.deepEqual(r.copied,[r.message.subject,r.message.body]);assert.equal(r.message.status,'draft');
  assert.match(r.note.textContent,/No email was sent|E-pasts nav nosūtīts/);
 }
});
test('automatic approval needs both server capabilities and owner access',async()=>{
 assert.match(open({available:true,allowed:true}).html,/data-mi="approve"/);
 const blocked=open({available:true,allowed:true,role:'sales'});
 assert.equal(blocked.html,'');await blocked.click('copy-body');assert.deepEqual(blocked.copied,[]);
 const stale=open();stale.message.status='held';await stale.click('copy-body');assert.deepEqual(stale.copied,[]);
});
test('only the owner can request one retry and cancel or changing workspace prevents the request',async()=>{
 for(const mode of ['owner','lv','sales','cancel','changed','reserved']){
  const calls=[],panels={},root={document:{documentElement:{lang:mode==='lv'?'lv':'en'}},mode,calls,panels};
  let valid=true;
  root.LeadIntelDialogs={confirm:async()=>{if(mode==='changed')valid=false;return mode!=='cancel';}};
  root.valid=()=>valid;
  vm.runInNewContext(source.replace('return {configure,open,close,escape:esc};',`
   detail={finding:{id:'f',revision:7,config_revision:2,assessment:{writingError:'failed',writingRetry:root.mode==='reserved'?'spent':''}},canRetryWriting:root.mode!=='reserved'};
   inbox={role:root.mode==='sales'?'sales':'owner'};
   dialog={querySelector:key=>(root.panels[key]??={})};context={};deps={current:root.valid,api:async(path,options)=>{
    root.calls.push([path,JSON.parse(options.body)]);
    return {ready:true,assessment:{gaps:[],draftPreview:{subject:'Reopened',body:'New draft'}}};
   }};
   return {html:draftReview(detail.finding.assessment),retryWriting};
  `),root);
  const ui=root.LeadIntelMonitoringInbox;
  assert.equal(ui.html.includes('data-mi="retry-writing"'),!['sales','reserved'].includes(mode));
  if(mode==='lv')assert.match(ui.html,/Veidot melnrakstu vēlreiz/);
  await ui.retryWriting({isConnected:true});
  assert.equal(calls.length,['owner','lv'].includes(mode)?1:0);
  if(calls.length){
   assert.equal(calls[0][0],'/api/market-monitoring/inbox/f/retry-writing');
   assert.equal(calls[0][1].confirmWriting,true);
   assert.match(panels['[data-mi-preview]'].innerHTML,/New draft/);
  }
 }
});
