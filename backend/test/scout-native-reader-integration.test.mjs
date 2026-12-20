import test from 'node:test';
import assert from 'node:assert/strict';
import app from '../src/app.js';
import {buyerJobsFixture,workspaceId} from './buyer-research-jobs-fixture.mjs';
import {putCustomerState} from '../src/customer-state.js';
import {readCompanyList,runCompanyListJobs} from '../src/company-lists.js';

const firm='Eksempel Stål', url='https://verksted.example.no/kvalitet';
const original='Eksempel Stål er sertifisert etter [NS EN 1090-](https://verksted.example.no/1090.pdf)1 for stålkonstruksjoner.';
const card='[3rd Party <Code> NS-EN 1090-1 (CE-merking) Vi er sertifisert for utførelse av stålkonstruksjoner i samsvar med EN 1090-1. Mer info](https://verksted.example.no/kvalitet#)';
const identity=firm+' bygger stålhaller i Oslo, Norge.';
const common='Norwegian construction contractors building industrial halls';

for (const [label,lanes,mode,scope,need,line,expected] of [
 ['linked standard at native review',1,'scout_first',workspaceId,true,original,true],
 ['linked card at concurrent native review',8,'scout_first',workspaceId,true,card,true],
 ['ordinary workflow receives no hints',1,'ordinary',workspaceId,true,original,false],
 ['different workspace receives no hints',1,'scout_first','not-the-seat',true,original,false],
 ['unrequested standard receives no hints',1,'scout_first',workspaceId,false,original,false],
 ['reference heading blocks attribution',8,'scout_first',workspaceId,true,'### Referanser\n'+card,false],
 ['other publisher card blocks attribution',1,'scout_first',workspaceId,true,card.replace('https://verksted.example.no/kvalitet#','https://other.example.no/kvalitet#'),false]
]) test(label,async t=>{
 const f=await buyerJobsFixture(t),main=f.payload.main,brief=common+(need?'. Require EN 1090-1 certification.':'.');
 const offer='Structural steel fabrication and installation';
 f.payload.main={...main,targetMarkets:['Norway'],answers:{...main.answers,ideal_customer:brief,priority_offers:offer},
  profile:{...main.profile,idealCustomer:brief,priorityOffers:offer},market:{...main.market,icps:[{id:'icp-core',active:true,type:'core',description:brief}]}};
 await putCustomerState(f.env,{workspaceId,userId:f.users.owner.id,expectedVersion:1,payload:f.payload});
 const seen=[],source=identity+'\n'+line;
 Object.assign(f.env,{SCOUT_DISCOVERY_MODE:mode,SCOUT_DISCOVERY_WORKSPACE:scope,COMPANY_LIST_LANES:lanes,COMPANY_LIST_TEST_SERVICES:{
  registerDiscovery:async()=>({status:'found',rows:[]}), registry:async()=>({status:'not_configured'}),
  search:async()=>[{url}], read:async requested=>{assert.equal(requested,url);return {url,metadata:{title:firm+' | Kvalitet'},markdown:source};},
  generate:async p=>{
   if(p.stage==='plan')return {queries:p.round?[]:['Norwegian industrial hall contractors']};
   if(p.stage==='review'){
    seen.push(p);
    // The independent gate can still reject even with an extracted self-claim.
    return {decision:'needs_evidence',identityConfirmed:true,marketConfirmed:true,commercialFitConfirmed:false,exclusionsChecked:true,
     supportedProfileIds:[],profileStrengths:[],supportedSignalIds:[],reason:'Independent verification is unavailable.',gaps:['Independent verification is unavailable.']};
   }
   const proof={url,quote:identity};
   return {company:firm,website:url,identity:proof,location:{market:'Norway',label:'Oslo',...proof},
    commercialFit:{status:'supported',...proof,reason:'Own operations.'},
    profileMatches:[{profileId:'icp-core',strength:88,...proof,reason:'Company operates in the required market.'}],signalMatches:[]};
  }
 }});
 const api=async(body,params={})=>{
  const u=new URL('/api/company-lists',f.env.APP_ORIGIN);u.search=new URLSearchParams({workspace_id:workspaceId,...params});
  const r=await app.fetch(new Request(u,{method:body?'POST':'GET',headers:{Cookie:'leadintel_session='+f.users.owner.token,Origin:f.env.APP_ORIGIN,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined}),f.env,{});
  assert.ok(r.ok,await r.clone().text());return r.json();
 };
 const {options}=await api(null,{options:'1'});
 const {list:{id}}=await api({action:'start',name:'Frozen Norwegian evidence',count:3,budget:25,minimumScore:80,profileIds:['icp-core'],profileMode:'any',signalMode:'off',markets:['Norway'],contextFingerprint:options.contextFingerprint});
 let list;
 for(let i=0;i<16&&!seen.length;i++){await runCompanyListJobs(f.env,{jobId:id});list=await readCompanyList(f.env,workspaceId,id);}
 assert.equal(seen.length,1);
 assert.equal(seen[0].pages[0].text,source,'Keep the actual read page untouched');
 assert.equal(Boolean(seen[0].scoutPublisherClaims?.length),expected);
 if(expected){
  const [hint]=seen[0].scoutPublisherClaims;
  assert.equal(hint.url,url); assert.equal(hint.standard,'EN 1090-1'); assert.equal(hint.sourceMarkup,line);
  assert.equal(hint.kind,'publisher_self_claim'); assert.match(hint.visibleQuote,/sertifisert/);
  assert.match(seen[0].instructions,/does not establish an independently validated certificate/i);
 }
 assert.equal(list.results.length,0,'A self-claim must not override independent review');
});
