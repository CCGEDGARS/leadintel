import test from 'node:test';
import assert from 'node:assert/strict';
import {buildVerificationRequest,parseVerificationResponse,verifyMarketResearch} from '../src/market-research-verifier.js';
import {handleAiRoute} from '../src/ai-routes.js';

const evidence=[
  {id:'evidence-1',url:'https://example.com/a',title:'Factory expansion',description:'A new production line is planned.',date:'2026-09-10'},
  {id:'evidence-2',url:'https://example.org/b',title:'Hiring notice',description:'The company is hiring engineers.',date:'2026-09-11'}
];

test('Gemini verification is explicitly evidence-bound and has no web-search role',()=>{
  const request=buildVerificationRequest({mode:'deep',profile:{targetMarkets:'Latvia'},signals:[{name:'Expansion'}],evidence});
  assert.match(request.system,/do not browse|no web access/i);
  assert.match(request.prompt,/evidence-1/);
  assert.match(request.prompt,/https:\/\/example\.com\/a/);
  assert.equal(request.maxOutputTokens,2400);
});

test('Gemini verification prompt remains bounded for intelligence-sized result sets',()=>{
  const many=Array.from({length:200},(_,index)=>({id:`evidence-${index+1}`,url:`https://example.com/${index}`,title:'Large evidence record',description:'x'.repeat(1000),text:'y'.repeat(5000)}));
  const request=buildVerificationRequest({mode:'intelligence',profile:{},signals:[],evidence:many});
  assert.ok(request.prompt.length<=75000);
});

test('verification parser rejects invented evidence ids and sanitizes verdicts',()=>{
  const result=parseVerificationResponse(JSON.stringify({
    summary:'Expansion evidence is stronger than hiring evidence.',
    verdicts:[
      {evidence_id:'evidence-1',relevance:'strong',commercial_fit:'strong',contradiction:false,rationale:'Direct expansion announcement.',missing_evidence:[]},
      {evidence_id:'invented-9',relevance:'strong',commercial_fit:'strong',contradiction:false,rationale:'Must be removed.',missing_evidence:[]}
    ],
    disagreements:['Hiring does not prove purchasing intent.'],missing_evidence:['Budget evidence']
  }),evidence);
  assert.equal(result.web_search,false);
  assert.equal(result.role,'verification');
  assert.deepEqual(result.verdicts.map(item=>item.evidence_id),['evidence-1']);
  assert.deepEqual(result.missing_evidence,['Budget evidence']);
});

test('verification invokes only Gemini and returns safe structured metadata',async()=>{
  let call;
  const generate=async input=>{call=input;return {text:'```json\n{"summary":"Cross-check complete","verdicts":[],"disagreements":[],"missing_evidence":[]}\n```',usage:{input_tokens:12,output_tokens:8}};};
  const result=await verifyMarketResearch({apiKey:'gem-test',model:'gemini-test',mode:'intelligence',profile:{},signals:[],evidence,generate});
  assert.equal(call.provider,'gemini');
  assert.equal(result.provider,'gemini');
  assert.equal(result.model,'gemini-test');
  assert.equal(result.web_search,false);
  assert.deepEqual(result.usage,{input_tokens:12,output_tokens:8});
});

test('malformed verifier output fails closed',()=>{
  assert.throws(()=>parseVerificationResponse('not json',evidence),/valid JSON/i);
});

test('one connected researcher skips the independent review',async()=>{
  const DB={prepare(sql){return {bind(){return {all:async()=>({results:[{provider:'openai',active:1}]}),first:async()=>sql.includes('FROM sessions')?{id:'user-1'}:sql.includes('workspace_members')?{role:'researcher'}:null};}};}};
  const request=new Request('https://api.example/api/ai/research-verification?workspace_id=workspace-1',{method:'POST',headers:{Cookie:'leadintel_session=session-token','Content-Type':'application/json'},body:JSON.stringify({mode:'deep',profile:{},signals:[],evidence})});
  const response=await handleAiRoute(request,{DB,OAUTH_TOKEN_ENCRYPTION_KEY:'configured-key'},{});
  assert.equal(response.status,200);
  assert.deepEqual(await response.json(),{status:'skipped',provider:'none',role:'verification',web_search:false,reason:'No separate second researcher is selected'});
});

test('verification cannot claim complete when required evidence was omitted or repeated',()=>{
 const result=parseVerificationResponse(JSON.stringify({verdicts:[{evidence_id:'evidence-1',relevance:'strong'},{evidence_id:'evidence-1',relevance:'strong'}]}),evidence);
 assert.equal(result.status,'partial');assert.equal(result.verdicts.length,1);assert.deepEqual(result.coverage,{supplied:2,eligible:2,reviewed:1,omitted:0,unreviewed:1});
});
test('verification exposes its bounded evidence coverage instead of completing an oversized batch',()=>{
 const many=Array.from({length:61},(_,index)=>({id:'e'+index,url:'https://example.com/'+index}));
 const result=parseVerificationResponse(JSON.stringify({verdicts:many.map(row=>({evidence_id:row.id,relevance:'strong'}))}),many);
 assert.equal(result.status,'partial');assert.equal(result.coverage.omitted,1);assert.equal(result.coverage.reviewed,60);
});
test('verification rejects ambiguous evidence IDs and unsafe source URLs',()=>{
 const unsafe=[{id:'same',url:'https://example.com/a'},{id:'same',url:'https://example.com/b'},{id:'secret',url:'https://key:secret@example.com/a'},{id:'local',url:'https://localhost/a'}];
 const r=parseVerificationResponse(JSON.stringify({verdicts:unsafe.map(row=>({evidence_id:row.id,relevance:'strong'}))}),unsafe);
 assert.equal(r.status,'partial');assert.equal(r.verdicts.length,0);
});

test('commercial advice survives only with a real quote from its own evidence row',()=>{
  const verdict={evidence_id:'evidence-1',relevance:'strong',commercial_fit:'strong',advice:{quote:evidence[0].description,question:'When will the new line open?'}};
  const parse=v=>parseVerificationResponse(JSON.stringify({verdicts:[v]}),evidence).verdicts[0];
  assert.equal(parse(verdict).advice.question,verdict.advice.question);
  assert.equal(parse({...verdict,evidence_id:'evidence-2'}).advice,undefined);
  assert.equal(parse({...verdict,contradiction:true}).advice,undefined);
});

test('sizing evidence is reviewed separately; invented or miscopied counts cannot leave the verifier',()=>{
  const customerSizing={scope:{market:'Latvia',customer:'Metal fabrication companies',traits:[{key:'industry',value:'metal fabrication'}]},evidence:[
    {url:'https://data.stat.gov.lv/table/metal',text:'In Latvia, 440 active metal fabrication companies operated in 2025.',extractedAt:'2026-12-02'},
    {url:'https://www.firmas.lv/en/metal',text:'Latvia metal fabrication records show company status and industrial classification.',extractedAt:'2026-12-02'},
    {url:'https://trade-association.example/metal',text:'The Latvia metal fabrication directory covers domestic specialists.',extractedAt:'2026-12-02'}
  ]};
  const proposal={full_scope:true,method:'count',value:440,period:2025,claims:customerSizing.evidence.map((row,i)=>({id:'size-'+(i+1),role:['count','classification','crosscheck'][i],quote:row.text}))};
  const output=value=>JSON.stringify({verdicts:evidence.map(row=>({evidence_id:row.id,relevance:'strong'})),customer_estimate:{...proposal,value}});
  const good=parseVerificationResponse(output(440),evidence,'gemini',customerSizing);
  assert.equal(good.customer_estimate.value,440);
  assert.deepEqual(good.verdicts.map(v=>v.evidence_id),['evidence-1','evidence-2']);
  assert.equal(parseVerificationResponse(output(441),evidence,'gemini',customerSizing).customer_estimate,null);
  assert.match(buildVerificationRequest({mode:'deep',evidence,customerSizing}).prompt,/customer_sizing/);
  assert.doesNotMatch(buildVerificationRequest({mode:'intelligence',evidence,customerSizing}).prompt,/customer_sizing/);
});
