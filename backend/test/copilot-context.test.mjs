import test from 'node:test';
import assert from 'node:assert/strict';
import {buildCopilotWorkspaceContext} from '../src/copilot-context.js';

function row(sql,args=[]){return {sql,args};}
class Statement{
  constructor(db,sql){this.db=db;this.sql=sql;this.args=[];}
  bind(...args){this.args=args;return this;}
  async first(){return this.db.first(this.sql,this.args);}
  async all(){return {results:this.db.all(this.sql,this.args)};}
}
class FakeDB{
  constructor(){this.queries=[];}
  prepare(sql){this.queries.push(sql);return new Statement(this,sql);}
  first(sql,args){
    if(/customer_workspace_state/i.test(sql))return {workspace_id:args[0],schema_version:1,version:7,payload_json:JSON.stringify({
      main:{website:'https://safe.example',targetMarkets:['Latvia'],profile:{company:'Safe Industries',description:'Industrial systems'},market:{
        icps:[{id:'icp-1',name:'Manufacturers',criteria:'50-500 employees'}],
        signals:[{id:'s1',name:'Factory expansion',active:true,weight:85}],
        opportunities:[{name:'Opportunity '.repeat(200)}]
      }},
      discovery:{companies:Array.from({length:60},(_,i)=>({id:`d${i}`,company:`Discovery ${i}`,score:90-i,contacts:[{email:`person${i}@example.com`}]}))},
      outreach:{mode:'manual',drafts:Array.from({length:40},(_,i)=>({recipient:`private${i}@example.com`,body:'x'.repeat(1000)}))},
      delivery:{metrics:{sent:10,replies:3}}
    }),updated_at:'2026-09-08T10:00:00Z'};
    if(/COUNT\(\*\).*crm_companies/i.test(sql))return {total:12,active:8,customers:2};
    if(/gmail_connections/i.test(sql))return {provider:'gmail',status:'connected',connected_at:'2026-08-01T10:00:00Z',updated_at:'2026-09-01T10:00:00Z',encrypted_refresh_token:'REFRESH-SHOULD-NOT-LEAK'};
    if(/workspace_ai_integrations/i.test(sql))return {provider:'openai',active:1,verified_at:'2026-09-01T12:00:00Z',last_used_at:'2026-09-08T08:00:00Z',key_hint:'••••1234',encrypted_api_key:'AI-SHOULD-NOT-LEAK'};
    if(/workspace_service_integrations/i.test(sql))return {provider:'apollo',verified_at:'2026-09-02T12:00:00Z',last_used_at:'2026-09-07T08:00:00Z',key_hint:'••••9999',encrypted_api_key:'APOLLO-SHOULD-NOT-LEAK'};
    return null;
  }
  all(sql){
    if(/SELECT provider,active,verified_at/.test(sql))return [this.first(sql)];
    if(/SELECT provider,verified_at,last_used_at/.test(sql))return [this.first(sql),{provider:'firecrawl',verified_at:'2026-11-17T00:00:00Z',encrypted_api_key:'FIRECRAWL-PRIVATE'}];
    if(/GROUP BY pipeline_stage/i.test(sql))return [{pipeline_stage:'Qualified',count:4},{pipeline_stage:'Contacted',count:3}];
    if(/FROM crm_companies/i.test(sql))return Array.from({length:40},(_,i)=>({id:`c${i}`,company_name:`Company ${i}`,website:`https://company${i}.example`,pipeline_stage:'Qualified',opportunity_score:90-i,updated_at:'2026-09-08T09:00:00Z'}));
    return [];
  }
}

test('context uses authoritative server workspace state and ignores injected client workspace payload',async()=>{
  const db=new FakeDB();const context=await buildCopilotWorkspaceContext({DB:db},{workspaceId:'w1',role:'owner',currentScreen:{step:4,label:'Market Strategy',workspace:{id:'evil'},profile:{company:'Injected Co'},api_key:'CLIENT-SECRET'}});
  assert.equal(context.workspace.id,'w1');
  assert.equal(context.company.website,'https://safe.example');
  assert.notEqual(context.profile.company,'Injected Co');
  assert.equal(context.screen.step,4);assert.equal(context.screen.label,'Market Strategy');
  assert.deepEqual(Object.keys(context).sort(),['snapshot','flow','counts','signalDefinitions','researchSettings','activity','brand','company','crmActivities','crmSummary','deliveryActivity','discoverySummary','dossiers','goals','icps','intake','integrationStatus','marketSize','markets','operations','outreachSummary','profile','readiness','references','research','screen','signals','supportUsage','workspace'].sort(),'B2 (2026-10-25) adds the trail and more of the company; user appears only when the route supplies one');
});

test('context summarizes CRM/discovery/outreach instead of dumping contact or message bodies',async()=>{
  const context=await buildCopilotWorkspaceContext({DB:new FakeDB()},{workspaceId:'w1',role:'owner',currentScreen:{step:5,label:'Discovery'}});
  assert.equal(context.crmSummary.total,12);
  assert.ok(Array.isArray(context.crmSummary.pipeline));
  assert.ok(context.crmSummary.topCompanies.length<=10);
  const serialized=JSON.stringify(context);
  assert.doesNotMatch(serialized,/person0@example\.com/);
  assert.doesNotMatch(serialized,/private0@example\.com/);
  assert.ok(context.discoverySummary.companyCount>=1);
});

test('integration context exposes safe provider state and timestamps without keys, hints or refresh tokens',async()=>{
  const context=await buildCopilotWorkspaceContext({DB:new FakeDB()},{workspaceId:'w1',role:'owner',currentScreen:{step:1,label:'Company & Market'}});
  const serialized=JSON.stringify(context.integrationStatus);
  for(const sentinel of ['REFRESH-SHOULD-NOT-LEAK','AI-SHOULD-NOT-LEAK','APOLLO-SHOULD-NOT-LEAK','••••1234','••••9999'])assert.equal(serialized.includes(sentinel),false,sentinel);
  assert.match(serialized,/openai/i);assert.match(serialized,/apollo/i);assert.match(serialized,/gmail/i);assert.match(serialized,/firecrawl/i);assert.doesNotMatch(serialized,/FIRECRAWL-PRIVATE/);
});

// Owner request, 15 Dec 2026: Ask LeadIntel must know what market research found,
// not only how many sources it saved, and must know when (and why) it went stale.
test('research context carries evidence content, extracted pages first, and names why stale research is stale',async()=>{
  class ResearchDB extends FakeDB{
    first(sql,args){
      if(/customer_workspace_state/i.test(sql))return {workspace_id:args[0],schema_version:1,version:7,payload_json:JSON.stringify({
        main:{website:'https://safe.example',targetMarkets:['Denmark'],profile:{company:'Safe Industries'},market:{
          researchContextStale:true,
          lastResearchAt:'2026-12-10T09:00:00Z',
          researchStatus:'complete',
          researchVerification:{provider:'gemini',status:'complete',summary:'Sources agree on steel demand growth in Denmark.',verifiedAt:'2026-12-10T09:05:00Z'},
          researchResults:[
            {title:'Search-only snippet',description:'Snippet about Danish construction '.repeat(30),url:'https://news.example/a',date:'2026-11-01',market:'Denmark'},
            {title:'Extracted market page',description:'Danish steel fabricators are expanding capacity.',text:'Full page text',url:'https://news.example/b?token=1',date:'2026-11-20',market:'Denmark',extractedAt:'2026-12-10T09:01:00Z',verification:{relevance:'high'}}
          ],
          opportunities:[{name:'Capacity expansion',summary:'Fabricators adding halls',evidence:[{url:'https://news.example/b'}]}]
        }}
      }),updated_at:'2026-12-10T10:00:00Z'};
      return super.first(sql,args);
    }
  }
  const context=await buildCopilotWorkspaceContext({DB:new ResearchDB()},{workspaceId:'w1',role:'owner',currentScreen:{step:4,label:'Market Strategy'}});
  assert.equal(context.research.stale,true);
  assert.equal(context.research.staleReason,'profile_or_strategy_changed_since_research_ran');
  assert.equal(context.research.evidence.length,2);
  assert.equal(context.research.evidence[0].title,'Extracted market page','extracted pages rank before search-only snippets');
  assert.equal(context.research.evidence[0].pageExtracted,true);
  assert.equal(context.research.evidence[0].aiRelevance,'high');
  assert.equal(context.research.evidence[0].url,'https://news.example/b','query strings are stripped from evidence urls');
  assert.ok(context.research.evidence[1].summary.length<=360,'evidence summaries are bounded');
  assert.equal(context.research.evidenceOmitted,0);
  assert.match(context.research.verification.summary,/steel demand growth/);
});

test('context is bounded before model use by truncating large arrays and text',async()=>{
  const context=await buildCopilotWorkspaceContext({DB:new FakeDB()},{workspaceId:'w1',role:'owner',currentScreen:{step:4,label:'Market Strategy'}});
  assert.ok(context.signals.length<=20);
  assert.ok(context.icps.length<=10);
  assert.ok(context.research.items.length<=12);
  assert.ok(context.crmSummary.topCompanies.length<=10);
  assert.ok(JSON.stringify(context).length<70000);
});

// Speed burst step 3 (2026-10-26): the workspace context used to run about twenty database reads one after another (375–924 ms live).
// Independent reads now run concurrently; the shape of the context is unchanged.
test('independent context reads run concurrently instead of one after another',async()=>{
  class SlowDB extends FakeDB{constructor(){super();this.inFlight=0;this.maxInFlight=0;}prepare(sql){this.queries.push(sql);const db=this;return {args:[],bind(...args){this.args=args;return this;},async first(){return db.slow(()=>db.first(sql,this.args));},async all(){return {results:await db.slow(()=>db.all(sql,this.args))};}};}async slow(run){this.inFlight++;this.maxInFlight=Math.max(this.maxInFlight,this.inFlight);await new Promise(resolve=>setTimeout(resolve,8));try{return run();}finally{this.inFlight--;}}}
  const db=new SlowDB();
  const context=await buildCopilotWorkspaceContext({DB:db},{workspaceId:'w1',role:'owner',currentScreen:{step:4,label:'Market Strategy'}});
  assert.ok(db.queries.length>=10,`many reads happen (${db.queries.length})`);
  assert.ok(db.maxInFlight>=8,`most reads are in flight at once (max in flight ${db.maxInFlight}; the sequential version peaked at the five credit checks)`);
  // Overlapping I/O above proves concurrency without a wall-clock threshold that fails under parallel suite CPU load.
  assert.equal(context.workspace.id,'w1');assert.equal(context.crmSummary.total,12);assert.ok(Array.isArray(context.integrationStatus));assert.ok(context.supportUsage.period);
});

test('support can correlate a displayed score with saved qualification and recent run failures',async()=>{
  class DiscoveryDB extends FakeDB{
    first(sql,args){
      const row=super.first(sql,args);
      if(!/customer_workspace_state/i.test(sql))return row;
      const payload=JSON.parse(row.payload_json);
      payload.discovery={
        status:'partial',
        candidates:[{company:'Steelworks',domain:'steel.example',qualification:{score:66,gaps:['Verify purchasing application']},score:{total:48,timing:0},evidence:[{url:'https://steel.example/news?session=PRIVATE-QUERY',title:'Factory news'}],people:[{email:'private@steel.example'}]}],
        potentialMatches:[{company:'Another company',domain:'another.example'}],
        researchAudit:{entries:[]},
        searchFailures:[{phase:'verifying',reason:'rate_limit',status:429,message:'PRIVATE-PROVIDER-RESPONSE'}]
      };
      return {...row,payload_json:JSON.stringify(payload)};
    }
  }
  const context=await buildCopilotWorkspaceContext({DB:new DiscoveryDB()},{workspaceId:'w1',currentScreen:{step:5,companyScores:[
    {domain:'steel.example',score:66,state:'current'},
    {domain:'untrusted.example/private',score:100,state:'current'}
  ]}});
  const discovery=context.discoverySummary;
  assert.equal(discovery.companyCount,1);
  assert.equal(discovery.reviewCount,1);
  assert.deepEqual(context.screen.companyScores,[{domain:'steel.example',score:66,state:'current'}]);
  assert.equal(discovery.companyScores[0].savedCompanyFit,66);
  assert.equal(discovery.companyScores[0].savedOpportunityScore,48);
  assert.equal(discovery.companyScores[0].opportunityBreakdown.timing,0);
  assert.equal(discovery.companyScores[0].evidence[0].url,'https://steel.example/news');
  assert.deepEqual(discovery.recentFailures,[{phase:'verifying',reason:'rate_limit',status:429}]);
  assert.doesNotMatch(JSON.stringify(discovery),/PRIVATE-|private@steel/);
});
