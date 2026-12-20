import assert from 'node:assert/strict';

export async function prove({fetch,origin,edge,seat,sha,mode,initialize=true}){
 const workspace='scout-fictional-lab', elapsed=Date.now();
 const make=(path,{body,edgeToken=edge,seatToken=seat,scope=workspace}={})=>{
  const url=new URL(path,origin);url.searchParams.set('workspace_id',scope);
  return new Request(url,{method:body===undefined?'GET':'POST',headers:{
   ...(edgeToken?{Authorization:'Bearer '+edgeToken}:{}),...(seatToken?{Cookie:'leadintel_session='+seatToken}:{}),
   ...(body!==undefined?{'Content-Type':'application/json'}:{})},body:body===undefined?undefined:JSON.stringify(body)});
 };
 const call=async(path,opts,code=200)=>{
  const response=await fetch(make(path,opts));
  assert.equal(response.status,code,path+' '+JSON.stringify(await response.clone().json().catch(()=>({}))).slice(0,200));
  return response.json();
 };
 await call('/_scout/init',{body:{},edgeToken:null},401);
 await call('/_scout/init',{body:{},seatToken:null},403);
 await call('/_scout/init',{body:{},scope:'not-the-fixture'},403);
 if(initialize)await call('/_scout/init',{body:{}},201);
 await call('/_scout/init',{body:{}},409);
 await call('/api/company-lists?market_size=1',{ },403);
 await call('/api/delivery',{body:{send:true}},404);
 await call('/api/gmail/send',{body:{}},404);
 await call('/api/buyers/research',{body:{action:'start',paidResearch:true}},403);
 await call('/api/buyers/research',{body:{action:'start',freeDiscovery:false,fullResearch:true,paidResearch:false}},403);
 await call('/_scout/tick',{body:{stage:'companies',id:'11111111-1111-4111-8111-111111111111'}},404);
 const {options}=await call('/api/company-lists?options=1',{});
 const {list:{id:listId}}=await call('/api/company-lists',{body:{action:'start',name:'Scout acceptance Denmark',count:2,budget:40,
  profileIds:['icp-core'],profileMode:'any',signalMode:'off',markets:['Denmark'],minimumScore:80,contextFingerprint:options.contextFingerprint}});
 let companies;
 for(let i=0;i<10;i++){
  companies=(await call('/api/company-lists?id='+listId,{})).list;
  if(!['queued','running'].includes(companies.status))break;
  await call('/_scout/tick',{body:{stage:'companies',id:listId}});
 }
 assert.equal(companies?.status,'complete',JSON.stringify(companies?.incompleteChecks));
 assert.deepEqual(companies.results.map(x=>x.domain).sort(),['anchor.example','sibling.example']);
 assert.ok(companies.incompleteChecks.some(x=>x.check==='named_company_exclusion'&&x.company==='Excluded Contractor'));
 assert.equal(companies.receipts.some(r=>r.scout?.stage==='primary_search'),mode==='scout_first');
 assert.ok(companies.progress.operations<=40);
 await call('/api/company-lists',{body:{action:'buyer',id:listId,domain:'excluded.example',revision:companies.revision}},400);
 const {job}=await call('/api/buyers/research',{body:{action:'start',listId,revision:companies.revision,paidResearch:false}});
 let buyer;
 for(let i=0;i<12;i++){
  buyer=(await call('/api/buyers/research?job_id='+job.id,{})).job;
  if(!['queued','running'].includes(buyer.status))break;
  await call('/_scout/tick',{body:{stage:'buyers',id:job.id}});
 }
 assert.match(buyer.status,/^(?:complete|needs_review)$/);
 assert.equal(buyer.candidate.domain,'anchor.example');
 const person=buyer.candidate.people.find(p=>p.publicEmail==='rl@anchor.example');
 assert.equal(person?.title,'Indkøbschef',JSON.stringify(buyer.candidate.people));
 assert.equal(person.publicEmailUrl,'https://anchor.example/kontakt/');
 const proof=await call('/_scout/proof',{});
 assert.deepEqual(proof,{source:sha,mode,paidAttempts:0,deliveryMessages:0,deliveryQueue:0});
 return {...proof,companies:companies.results.length,excludedLeak:0,operations:companies.progress.operations,buyer:buyer.status,
  attribution:'Verified fixture contact and source',durationMs:Date.now()-elapsed};
}
