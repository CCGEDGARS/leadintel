const test = require('node:test');
const assert = require('node:assert/strict');
const Discovery = require('../discovery-engine.js');

test('candidate explanation is generated in selected Latvian without changing identity or scores',()=>{
  const narrative=Discovery.buildCandidateNarrative({company:'Nordic Factory AB',score:{total:82},confidence:'High',matchedSignals:[{name:'Ražošanas modernizācija'}],evidence:[{url:'https://nordic.example/news'}]},'lv');
  assert.match(narrative,/Nordic Factory AB/);
  assert.match(narrative,/82\/100/);
  assert.match(narrative,/Ražošanas modernizācija/);
  assert.doesNotMatch(narrative,/\b(?:ranked|evidence|signal)\b/i);
});

const profile={
  companyName:'Acme Industrial',website:'https://acme.example/',priorityOffers:'industrial automation; custom machinery',
  idealCustomer:'manufacturers with 50–500 employees',decisionMakers:'COO; Procurement Director; Plant Manager',
  targetMarkets:'Sweden; Finland',buyingTriggers:'new facility; capacity expansion; equipment modernization; tender',
  opportunityValue:'€50,000–€250,000 per project',exclusions:'projects below €20,000',completeness:96,
  customerPainPoints:'Poor production flow creates downtime. How it can make work easier: simplify production planning.'
};
const market={
  strategyApproved:true,
  icps:[{id:'icp-core',type:'core',name:'Core ICP',description:'manufacturers with 50–500 employees',targetMarkets:'Sweden; Finland',offers:'industrial automation',active:true}],
  signals:[
    {id:'facility-expansion',name:'Facility expansion',active:true,weight:10,keywords:'new factory; new facility; capacity expansion'},
    {id:'modernization',name:'Equipment modernization',active:true,weight:9,keywords:'modernization; automation investment; equipment upgrade'},
    {id:'tender',name:'Tender',active:true,weight:8,keywords:'tender; procurement'}
  ],
  opportunities:[
    {id:'opp-sweden',market:'Sweden',active:true,score:{total:86}},
    {id:'opp-finland',market:'Finland',active:true,score:{total:72}}
  ]
};

test('buildDiscoveryQueries supports provisional website-only strategy and respects four-query guard',()=>{
  const provisional=Discovery.buildDiscoveryQueries(profile,{...market,strategyApproved:false},4);
  assert.ok(provisional.length>0&&provisional.length<=4);
  const queries=Discovery.buildDiscoveryQueries(profile,market,4);
  assert.ok(queries.length>0&&queries.length<=4);
  assert.equal(new Set(queries.map(x=>x.id)).size,queries.length);
  assert.ok(queries.some(x=>/Sweden/i.test(x.query)));
  assert.ok(queries.some(x=>x.offer==='industrial automation'),'seller offer remains metadata for scoring but not a search term');
  assert.ok(queries.every(x=>!/industrial automation/i.test(x.query)),'seller offer must not bias discovery toward competitors');
  assert.ok(queries.some(x=>/downtime/i.test(x.query)),'pain-point terms must inform discovery research');
  assert.ok(queries.every(x=>x.market&&x.query));
  assert.deepEqual(Discovery.buildDiscoveryQueries({}, {}, 4),[],'discovery still needs a company website or profile context');
});

test('adaptive discovery follow-ups add bounded, relevant queries without repeating attempted searches',()=>{
  const initial=Discovery.buildDiscoveryQueries(profile,market,4);
  const followUps=Discovery.buildDiscoveryFollowUpQueries(profile,market,initial,4);
  assert.equal(followUps.length,4);
  assert.equal(new Set(followUps.map(item=>item.query)).size,followUps.length);
  assert.ok(followUps.every(item=>item.market&&item.query));
  assert.ok(followUps.every(item=>!initial.some(query=>query.query===item.query)));
  assert.ok(followUps.some(item=>/Sweden/i.test(item.query)));
  assert.ok(followUps.every(item=>/manufacturers|downtime|capacity|modernization|investment/i.test(item.query)),'follow-up stays grounded in the buyer profile, pain or selected signals');
  assert.ok(followUps.every(item=>!/industrial automation/i.test(item.query)), 'the seller offer must not bias the prospect search');
  assert.deepEqual(Discovery.buildDiscoveryFollowUpQueries({},market,[],4),[]);
});

test('normalizeCompanySearchResults rejects obvious non-company hosts and keeps direct company domains',()=>{
  const meta={id:'dq-1',market:'Sweden',query:'Sweden manufacturers'};
  const results=Discovery.normalizeCompanySearchResults({data:[
    {url:'https://news.example.com/story',title:'Industrial news',description:'News article'},
    {url:'https://www.linkedin.com/company/acme',title:'Acme LinkedIn'},
    {url:'https://nordicmachines.se/about',title:'Nordic Machines | Industrial Automation',description:'Swedish manufacturer investing in automation',markdown:'Nordic Machines builds production equipment and is expanding capacity.',publishedDate:'2026-08-10'}
  ]},meta);
  assert.equal(results.length,2,'unknown domains may remain candidates, LinkedIn must be filtered');
  assert.ok(results.every(x=>x.domain));
  assert.equal(results.find(x=>x.domain==='nordicmachines.se').market,'Sweden');
  assert.match(results.find(x=>x.domain==='nordicmachines.se').text,/expanding capacity/i);
});

test('text fallback extracts a named company from common press-release verbs',()=>{
  const mentions=Discovery.extractCompanyMentions([{
    url:'https://news.example.com/modvion-turbine',market:'Sweden',
    title:'Modvion unveils a wooden wind turbine tower for larger onshore turbines',
    description:'Modvion has unveiled a new product after a capacity investment.'
  }],10);
  assert.deepEqual(mentions.map(item=>item.company),['Modvion']);
  assert.equal(mentions[0].sourceUrl,'https://news.example.com/modvion-turbine');
});

test('company extraction status names Gemini and explains when it was used as the OpenAI fallback',()=>{
  assert.equal(typeof Discovery.describeCompanyExtractionOutcome,'function','extraction outcome copy must expose provider and fallback status');
  const outcome=Discovery.describeCompanyExtractionOutcome({
    provider:'gemini',fallback:{used:true,provider:'gemini',reason:'quota_or_rate_limit'},aiNames:2,textNames:1
  });
  assert.equal(outcome.status,'ai');
  assert.match(outcome.message,/Gemini fallback/i);
  assert.match(outcome.message,/OpenAI.*quota or rate limit/i);
  assert.match(outcome.message,/2 company names/i);
  assert.match(outcome.message,/text matching added 1/i);
});

test('a successful empty OpenAI answer is not described as a Gemini fallback',()=>{
  const outcome=Discovery.describeCompanyExtractionOutcome({provider:'openai',fallback:{used:false,status:'not_used'},aiNames:0,textNames:0});
  assert.equal(outcome.status,'ai');
  assert.match(outcome.message,/OpenAI/i);
  assert.doesNotMatch(outcome.message,/Gemini fallback/i);
});

test('failed company extraction status distinguishes a missing second researcher from a failed Perplexity fallback',()=>{
  const missing=Discovery.describeCompanyExtractionOutcome({provider:'openai',fallback:{status:'not_configured'},textNames:1,responseOk:false});
  assert.match(missing.message,/second researcher is not connected/i);
  assert.match(missing.message,/text matching recovered 1 company name/i);
  const failed=Discovery.describeCompanyExtractionOutcome({provider:'openai',fallback:{status:'failed',provider:'perplexity',from:'openai'},textNames:0,responseOk:false});
  assert.match(failed.message,/Perplexity fallback also failed/i);
  assert.match(failed.message,/text matching recovered 0 company names/i);
});

test('Gemini extraction must cite the supplied source and name in that source before qualification',()=>{
  const evidence=[{url:'https://evidence.example/northstar-expansion',market:'Sweden',title:'Northstar AB expands production',text:'Northstar AB announces a new production facility.'}];
  const extracted=Discovery.parseCompanyExtraction({companies:[
    {company:'Northstar AB',sourceUrl:'https://evidence.example/northstar-expansion'},
    {company:'Northstar AB',sourceUrl:'https://invented.example/story'},
    {company:'Invented Industries',sourceUrl:'https://evidence.example/northstar-expansion'}
  ]},evidence,10);
  assert.deepEqual(extracted,[{company:'Northstar AB',market:'Sweden',sourceUrl:'https://evidence.example/northstar-expansion'}]);
});

test('buildCandidateVerificationQueries creates bounded company-domain checks and rejects known market conflicts',()=>{
  const raw=[
    {url:'https://nordicfood.se/about',domain:'nordicfood.se',company:'Nordic Food AB',market:'Sweden',title:'Nordic Food',description:'Food producer'},
    {url:'https://nordicfood.se/products',domain:'nordicfood.se',company:'Nordic Food AB',market:'Sweden',title:'Products',description:'Food products'},
    {url:'https://latvianmetal.lv/',domain:'latvianmetal.lv',company:'Latvian Metal',market:'Sweden',title:'Latvian Metal',description:'Metal producer'},
    {url:'https://acme.example/news',domain:'acme.example',company:'Acme',market:'Sweden',title:'Acme',description:'Own company'}
  ];

  const checks=Discovery.buildCandidateVerificationQueries(raw,profile,market,3);

  assert.equal(checks.length,2);
  assert.equal(checks[0].domain,'nordicfood.se');
  assert.match(checks[0].query,/site:nordicfood\.se/i);
  assert.match(checks[0].query,/new factory/i);
  assert.doesNotMatch(checks[0].query,/industrial automation/i,'seller offer must not be used to verify buyers');
});

test('saved targets receive website checks without configured buying signals',()=>{
  const checks=Discovery.buildCandidateVerificationQueries([
    {url:'https://boliden.com/',domain:'boliden.com',company:'Boliden',market:'Sweden',title:'Boliden'}
  ],{website:'https://ercon.lv/'},{signals:[]},5);
  assert.equal(checks.length,2);
  assert.match(checks[0].query,/site:boliden\.com/);
  assert.match(checks[0].query,/investment/);
});

test('placeholder opportunity market does not override the selected country',()=>{
  const queries=Discovery.buildDiscoveryQueries({website:'https://ercon.lv/',targetMarkets:'Sweden'},
    {opportunities:[{active:true,market:'Priority market'}]},4);
  assert.ok(queries.length>0);
  assert.ok(queries.every(query=>query.market==='Sweden'));
});

test('domain verification keeps evidence only from the company being checked',()=>{
  const results=Discovery.normalizeCompanySearchResults({data:[
    {url:'https://nordicfood.se/news/new-factory',title:'Nordic Food expansion',description:'New factory in Sweden'},
    {url:'https://unrelated.se/news/new-factory',title:'Unrelated expansion',description:'New factory in Sweden'}
  ]},{id:'verify-nordicfood-se',kind:'verification',domain:'nordicfood.se',market:'Sweden',query:'site:nordicfood.se new factory'});

  assert.deepEqual(results.map(item=>item.domain),['nordicfood.se']);
});

test('mergeCompanyCandidates deduplicates domains and builds transparent five-part scores',()=>{
  const raw=[
    {queryId:'q1',market:'Sweden',url:'https://nordicmachines.se/about',domain:'nordicmachines.se',company:'Nordic Machines',title:'Industrial Automation',description:'manufacturer',text:'Nordic Machines manufactures production equipment in Sweden and announces capacity expansion for a new facility using industrial automation. Project budget €50,000.',date:'2026-08-20'},
    {queryId:'q2',market:'Sweden',url:'https://nordicmachines.se/news',domain:'nordicmachines.se',company:'Nordic Machines',title:'Expansion',description:'new factory',text:'Nordic Machines plans a new factory in Sweden and an automation investment for its own production.',date:'2026-08-21'},
    {queryId:'q3',market:'Finland',url:'https://finnfab.fi/',domain:'finnfab.fi',company:'FinnFab',title:'FinnFab manufacturing',description:'production systems',text:'manufacturing equipment',date:''}
  ];
  const candidates=Discovery.mergeCompanyCandidates(raw,profile,market);
  assert.equal(candidates.length,1);
  const nordic=candidates.find(x=>x.domain==='nordicmachines.se');
  assert.equal(nordic.evidence.length,2);
  assert.ok(nordic.matchedSignals.some(x=>x.id==='facility-expansion'));
  for(const key of ['fit','signal','evidence','timing','value'])assert.ok(nordic.score[key]>=0,`${key} missing`);
  assert.equal(nordic.score.total,nordic.score.fit+nordic.score.signal+nordic.score.evidence+nordic.score.timing+nordic.score.value);
  assert.ok(nordic.score.total<=100);
  assert.ok(nordic.score.fit<=24,'word overlap alone cannot claim full customer fit');
  assert.ok(nordic.fitReasons.length,'candidate explains which customer terms were evidenced');
  assert.ok(['High','Medium','Low'].includes(nordic.confidence));
  assert.equal(candidates.some(x=>x.domain==='finnfab.fi'),false,'zero-signal companies are not actionable candidates');
});

test('old annual report expansion with an unrelated sales mention is not a current hiring signal',()=>{
  const hiring={...market,signals:[{id:'sales',name:'Sales team hiring or expansion',keywords:'recruitment; expansion',weight:9,active:true}]};
  const item={market:'Sweden',url:'https://thulegroup.com/annual-report-2021',domain:'thulegroup.com',company:'Thule Group',title:'Annual report 2021',description:'Sales in Europe increased.',text:'We expanded our global development centre. We manufacture consumer products in Sweden.',date:''};
  assert.equal(Discovery.mergeCompanyCandidates([item],profile,hiring).length,0);
});

test('signal score only uses evidence text, not query metadata',()=>{
  const raw=[{queryId:'q1',market:'Sweden',query:'new facility capacity expansion',url:'https://plainco.se/',domain:'plainco.se',company:'PlainCo',title:'PlainCo',description:'manufacturer',text:'manufacturer serving industrial clients',date:''}];
  const candidates=Discovery.mergeCompanyCandidates(raw,profile,market);
  assert.deepEqual(candidates,[],'query words alone cannot qualify a company without evidence');
});

test('potential company matches show missing proof but can never become actionable leads',()=>{
  const possible=[
    {url:'https://northstar.com/news/factory',domain:'northstar.com',company:'Northstar',market:'Sweden',title:'Northstar plans a new factory',description:'Northstar plans a new factory and expands production capacity.',text:'Northstar plans a new factory and expands production capacity.'},
    {url:'https://plainbuyer.se/about',domain:'plainbuyer.se',company:'Plain Buyer',market:'Sweden',title:'Plain Buyer',description:'Swedish industrial manufacturer',text:'Plain Buyer is a Swedish industrial manufacturer serving regional clients.'},
    {url:'https://acme.example/about',domain:'acme.example',company:'Acme Industrial',market:'Sweden',title:'Acme expands',description:'New factory and capacity expansion',text:'Acme expands with a new factory and capacity expansion.'}
  ];
  const potential=Discovery.buildPotentialCompanyCandidates(possible,profile,market,[]);
  assert.deepEqual(potential.map(item=>item.domain).sort(),['northstar.com','plainbuyer.se']);
  const northstar=potential.find(item=>item.domain==='northstar.com');
  const plainbuyer=potential.find(item=>item.domain==='plainbuyer.se');
  assert.ok(northstar.qualificationGaps.includes('Target market evidence is missing'));
  assert.ok(plainbuyer.qualificationGaps.includes('No active buying signal was confirmed'));
  assert.ok(plainbuyer.qualificationGaps.some(gap=>gap.startsWith('Exclusion rule needs verification:')));
  assert.equal(Discovery.isPotentialBuyerSearchAllowed({...plainbuyer,fitVerified:true}),false,'unknown deal size must not silently pass qualification');
  assert.equal(northstar.marketVerified,false);
  assert.equal(plainbuyer.marketVerified,true,'potential matches retain the checks they did pass');
  assert.equal(typeof Discovery.isPotentialBuyerSearchAllowed,'function');
  assert.equal(Discovery.isPotentialBuyerSearchAllowed({...plainbuyer,fitVerified:true,qualificationGaps:plainbuyer.qualificationGaps.filter(gap=>gap!=="Target customer fit is not evidenced"&&!gap.startsWith("Exclusion rule needs verification:"))}),true,'market and ICP fit can be user-approved for buyer discovery even without a public signal');
  assert.equal(Discovery.isPotentialBuyerSearchAllowed(northstar),false,'missing market proof must still block buyer discovery');
  assert.ok(potential.every(item=>item.qualified===false&&item.buyerVerified===false));
  assert.ok(potential.every(item=>!Discovery.isActionableCandidate(item)));
  assert.deepEqual(Discovery.buildPotentialCompanyCandidates(possible,profile,market,[{domain:'northstar.com'}]).map(item=>item.domain),['plainbuyer.se']);
});

test('zero-result guidance recommends a deeper research mode only after a quick overview',()=>{
  const quick=Discovery.zeroResultGuidance({researchMode:'quick',evidenceCount:20,activeSignalCount:3,targetCount:10,adaptiveFollowUpSearches:4});
  const marketResearch=Discovery.zeroResultGuidance({researchMode:'deep',evidenceCount:80,activeSignalCount:4,targetCount:10,adaptiveFollowUpSearches:4});
  assert.equal(quick.primaryAction,'review_research');
  assert.equal(quick.primaryLabel,'Review Market Research');
  assert.ok(quick.steps.some(step=>/smaller market evidence set/i.test(step)));
  assert.ok(quick.steps.some(step=>/broadened the search/i.test(step)));
  assert.equal(marketResearch.primaryAction,'review_strategy');
  assert.equal(marketResearch.primaryLabel,'Review Strategy');
  assert.ok(!marketResearch.steps.some(step=>/smaller market evidence set/i.test(step)));
  assert.match(marketResearch.summary,/valid finding/i);
});

test('zero-result guidance distinguishes failed company-name extraction from a qualified no-match',()=>{
  const result=Discovery.zeroResultGuidance({evidenceCount:31,evidencePages:10,companiesIdentified:0,extractionStatus:'fallback'});
  assert.equal(result.primaryAction,'open_ai_settings');
  assert.match(result.summary,/31 evidence results across 10 unique pages/);
  assert.match(result.summary,/extraction gap/);
  assert.ok(result.steps.some(step=>/workspace AI provider or credits/i.test(step)));
});

test('Saving Mode zero-result guidance reports the limited website sample',()=>{
  const result=Discovery.zeroResultGuidance({evidenceCount:21,companiesIdentified:3,companySitesChecked:1,savingMode:true});
  assert.match(result.summary,/identified 3 companies but checked 1 company website/);
  assert.match(result.summary,/does not establish/);
  assert.ok(result.steps.some(step=>/Full research/.test(step)));
});

test('buildApolloPeopleSearchPayload uses exact domain and broad bounded identity discovery',()=>{
  const payload=Discovery.buildApolloPeopleSearchPayload({domain:'nordicmachines.se'},profile);
  assert.deepEqual(payload.q_organization_domains_list,['nordicmachines.se']);
  assert.deepEqual(payload.person_titles,[]);
  assert.equal(payload.include_similar_titles,true);
  assert.deepEqual(payload.person_seniorities,[]);
  assert.equal(payload.per_page,25);
  assert.equal(payload.page,1);
});

test('normalizeApolloPeople returns names and titles but strips emails and phones',()=>{
  const people=Discovery.normalizeApolloPeople({people:[
    {id:'p1',first_name:'Anna',last_name:'Andersson',title:'Procurement Director',email:'anna@example.com',phone_numbers:[{sanitized_number:'+123'}],organization:{name:'Nordic Machines'},linkedin_url:'https://www.linkedin.com/in/anna-andersson/?trk=profile'},
    {id:'p2',name:'Erik Svensson',title:'COO'}
  ]});
  assert.equal(people.length,2);
  assert.equal(people[0].name,'Anna Andersson');
  assert.equal(people[0].title,'Procurement Director');
  assert.equal(people[0].linkedin_url,'https://www.linkedin.com/in/anna-andersson');
  assert.equal('email' in people[0],false);
  assert.equal('phone' in people[0],false);
});
test('normalizeApolloPeople keeps only public LinkedIn profile identity links',()=>{
  const people=Discovery.normalizeApolloPeople({people:[
    {id:'p1',first_name:'Anna',last_name:'Andersson',title:'Procurement Director',linkedin_url:'https://www.linkedin.com/in/anna-andersson/?trk=profile'},
    {id:'p2',first_name:'Ben',last_name:'Blocked',title:'Sales Director',linkedin_url:'https://www.linkedin.com/search/results/people/?keywords=ben'}
  ]});
  assert.equal(people[0].linkedin_url,'https://www.linkedin.com/in/anna-andersson');
  assert.equal(people[1].linkedin_url,'');
});

test('selectDecisionMakers returns no more than four role-relevant people in priority order',()=>{
  assert.equal(typeof Discovery.selectDecisionMakers,'function');
  if(typeof Discovery.selectDecisionMakers!=='function')return;
  const people=[
    {id:'p1',name:'A',title:'Procurement Director',seniority:'director'},
    {id:'p2',name:'B',title:'Chief Operating Officer',seniority:'c_suite'},
    {id:'p3',name:'C',title:'Plant Manager',seniority:'manager'},
    {id:'p4',name:'D',title:'Head of Procurement',seniority:'head'},
    {id:'p5',name:'E',title:'Procurement Specialist',seniority:'senior'},
    {id:'p6',name:'F',title:'Marketing Director',seniority:'director'},
    {id:'p7',name:'G',title:'Intern',seniority:'intern'}
  ];
  const selected=Discovery.selectDecisionMakers(people,profile,4);
  assert.equal(selected.length,4);
  assert.deepEqual(selected.map(person=>person.id),['p2','p4','p1','p3']);
  assert.ok(selected.every(person=>!['p6','p7'].includes(person.id)));
});

test('selectDecisionMakers reports a real shortage by returning fewer people instead of filling with unrelated roles',()=>{
  assert.equal(typeof Discovery.selectDecisionMakers,'function');
  if(typeof Discovery.selectDecisionMakers!=='function')return;
  const selected=Discovery.selectDecisionMakers([
    {id:'p1',name:'A',title:'COO',seniority:'c_suite'},
    {id:'p2',name:'B',title:'Marketing Director',seniority:'director'}
  ],profile,4);
  assert.deepEqual(selected.map(person=>person.id),['p1']);
});

test('upsertPipelineItem deduplicates by domain and preserves later stage',()=>{
  const candidate={id:'c1',company:'Nordic Machines',domain:'nordicmachines.se',website:'https://nordicmachines.se/',market:'Sweden',score:{total:88},confidence:'High',matchedSignals:[],evidence:[],people:[]};
  const first=Discovery.upsertPipelineItem([],candidate);
  assert.equal(first.length,1);assert.equal(first[0].stage,'Discovered');
  first[0].stage='Qualified';
  const updated=Discovery.upsertPipelineItem(first,{...candidate,score:{total:92},people:[{id:'p1',name:'Anna',title:'COO'}]});
  assert.equal(updated.length,1);assert.equal(updated[0].stage,'Qualified');assert.equal(updated[0].score.total,92);assert.equal(updated[0].people.length,1);
});

test('normalizeDiscoveryState retains source and pipeline history while validating stages and buyer bounds',()=>{
  const state=Discovery.normalizeDiscoveryState({
    status:'complete',
    rawResults:Array.from({length:40},(_,i)=>({url:`https://c${i}.com`,domain:`c${i}.com`})),
    candidates:Array.from({length:20},(_,i)=>({id:`c${i}`,company:`C${i}`,domain:`c${i}.com`,website:`https://c${i}.com`,people:Array.from({length:9},(_,j)=>({id:`p${j}`,name:`P${j}`,title:'Director'}))})),
    pipeline:Array.from({length:70},(_,i)=>({id:`p${i}`,company:`P${i}`,domain:`p${i}.com`,website:`https://p${i}.com`,stage:i===0?'INVALID':'Qualified'})),
    lastRunAt:'2026-08-22T10:00:00.000Z'
  });
  assert.equal(state.rawResults.length,40,'durable source history is independent of incoming search limits');
  assert.ok(state.candidates.length<=12);
  assert.equal(state.pipeline.length,70);
  assert.ok(state.candidates.every(x=>x.people.length<=4));
  assert.equal(state.pipeline[0].stage,'Discovered');
});

test('normalizeDiscoveryState preserves the CRM record id needed to report saved status offline',()=>{
  const state=Discovery.normalizeDiscoveryState({pipeline:[{id:'local-modvion',crmId:'crm-company-42',company:'Modvion',domain:'modvion.com',website:'https://modvion.com/'}]});
  assert.equal(state.pipeline[0].crmId,'crm-company-42');
});

test('normalizeDiscoveryState persists the search funnel and keeps potential matches separate and non-actionable',()=>{
  const state=Discovery.normalizeDiscoveryState({
    qualityVersion:Discovery.DISCOVERY_QUALITY_VERSION,
    funnel:{marketSearchesCompleted:8,marketSearchesTotal:8,evidencePages:17,companiesIdentified:4,officialDomainsResolved:3,companySitesChecked:2,verifiedCompanies:1,qualifiedCompanies:0,adaptiveFollowUpSearches:4},
    companyMentions:[{company:'Northstar',market:'Sweden',sourceUrl:'https://industry.example/northstar'}],
    searchFailures:[{phase:'verifying',company:'Northstar',domain:'northstar.com',queryMeta:{id:'verify-northstar',kind:'verification',company:'Northstar',domain:'northstar.com',market:'Sweden',query:'site:northstar.com expansion'},reason:'provider_unavailable',status:503}],
    checkedCompanyDomains:['already-checked.se'],
    potentialMatches:[{company:'Northstar',domain:'northstar.com',website:'https://northstar.com/',qualified:true,buyerVerified:true,marketVerified:true,fitVerified:true,matchedSignals:[{id:'expansion',name:'Expansion'}],qualificationGaps:['No active buying signal was confirmed'],people:[{id:'person-1',name:'Pat Example',title:'COO',linkedin_url:'https://www.linkedin.com/in/pat-example'}],peopleStatus:'complete',buyerSearchMode:'user_selected_without_signal',evidence:[{url:'https://northstar.com/news',title:'Expansion'}]}]
  });
  assert.equal(state.funnel.marketSearchesCompleted,8);
  assert.equal(state.funnel.evidencePages,17);
  assert.equal(state.funnel.adaptiveFollowUpSearches,4);
  assert.equal(state.potentialMatches.length,1);
  assert.equal(state.potentialMatches[0].qualified,false);
  assert.equal(state.potentialMatches[0].buyerVerified,false);
  assert.equal(state.potentialMatches[0].marketVerified,true);
  assert.equal(state.potentialMatches[0].fitVerified,true);
  assert.equal(state.potentialMatches[0].people[0].name,'Pat Example');
  assert.equal(state.potentialMatches[0].buyerSearchMode,'user_selected_without_signal');
  assert.equal(state.companyMentions[0].company,'Northstar');
  assert.equal(state.searchFailures[0].phase,'verifying');
  assert.equal(state.searchFailures[0].status,503);
  assert.equal(state.checkedCompanyDomains[0],'already-checked.se');
  assert.equal(Discovery.isActionableCandidate(state.potentialMatches[0]),false);
});

test('zero-result reruns retain the last successful company results and label their run date',()=>{
  const previous={company:'Modvion',domain:'modvion.com',website:'https://modvion.com/',market:'Sweden',score:{total:86},confidence:'High',qualified:true,marketVerified:true,buyerVerified:true,matchedSignals:[{id:'launch',name:'Product launch'}],evidence:[{url:'https://modvion.com/news/launch',title:'Product launch'}]};
  const normalized=Discovery.normalizeDiscoveryState({qualityVersion:Discovery.DISCOVERY_QUALITY_VERSION,status:'complete',lastRunAt:'2026-09-24T10:00:00.000Z',candidates:[previous]});
  const retained=Discovery.retainLastSuccessfulDiscoveryCandidates(normalized,[],'2026-09-25T12:00:00.000Z');
  assert.deepEqual(retained.candidates.map(item=>item.domain),['modvion.com']);
  assert.equal(retained.latestRunCandidateCount,0);
  assert.equal(retained.retainedLastSuccessfulResults,true);
  assert.equal(retained.lastSuccessfulRunAt,'2026-09-24T10:00:00.000Z');
  const state=Discovery.normalizeDiscoveryState({...normalized,...retained,status:'no_results',lastRunAt:'2026-09-25T12:00:00.000Z'});
  assert.equal(state.candidates[0].company,'Modvion');
  assert.equal(state.retainedLastSuccessfulResults,true);
  assert.equal(state.latestRunCandidateCount,0);
  assert.equal(state.lastSuccessfulRunAt,'2026-09-24T10:00:00.000Z');
});

test('find more retains earlier qualified companies and ranks new matches with them',()=>{
  const candidate=(company,domain,score)=>({company,domain,website:`https://${domain}/`,market:'Sweden',score:{total:score},qualified:true,marketVerified:true,buyerVerified:true,matchedSignals:[{id:'expansion',name:'Capacity expansion'}],evidence:[{url:`https://${domain}/news`,title:'New factory'}]});
  const earlier=candidate('Modvion','modvion.com',86);
  const newest=candidate('LKAB','lkab.com',71);
  const added=Discovery.retainLastSuccessfulDiscoveryCandidates({candidates:[earlier],lastSuccessfulRunAt:'2026-09-24'},[newest],'2026-09-25');
  assert.deepEqual(added.candidates.map(item=>item.company),['Modvion','LKAB']);
  assert.equal(added.latestRunCandidateCount,1);
  const updated=Discovery.retainLastSuccessfulDiscoveryCandidates(added,[candidate('LKAB','lkab.com',90)],'2026-09-26');
  assert.deepEqual(updated.candidates.map(item=>item.company),['LKAB','Modvion']);
  assert.equal(updated.latestRunCandidateCount,0);
});

test('results from previous scoring rules survive migration and stay blocked until rechecked',()=>{
  const state=Discovery.normalizeDiscoveryState({
    qualityVersion:Discovery.DISCOVERY_QUALITY_VERSION-1,status:'complete',lastRunAt:'2026-09-24T12:00:00.000Z',
    queries:[{id:'q1',query:'Sweden product launch'}],rawResults:[{url:'https://example.se/news',domain:'example.se'}],
    candidates:[{company:'Example AB',domain:'example.se',website:'https://example.se/',qualified:true,marketVerified:true,buyerVerified:true,matchedSignals:[{name:'Product launch'}],evidence:[{url:'https://example.se/news'}]}],
    potentialMatches:[{company:'Other AB',domain:'other.se',website:'https://other.se/',qualificationGaps:['Needs review'],evidence:[{url:'https://other.se/news'}]}],
    pipeline:[{company:'Saved AB',domain:'saved.se',website:'https://saved.se/',stage:'Qualified'}]
  });
  assert.equal(state.status,'complete');
  assert.equal(state.needsRefresh,true);
  assert.equal(state.queries.length,1);
  assert.equal(state.rawResults.length,1);
  assert.equal(state.candidates.length,1);
  assert.equal(state.candidates[0].needsRecheck,true);
  assert.equal(Discovery.isActionableCandidate(state.candidates[0]),false);
  assert.equal(Discovery.normalizeDiscoveryState(state).candidates.length,1);
  assert.equal(state.potentialMatches.length,1);
  assert.equal(state.lastRunAt,'2026-09-24T12:00:00.000Z');
  assert.equal(state.pipeline.length,1);
  assert.equal(state.pipeline[0].domain,'saved.se');
});


test('discovery limits start at ten and support bounded custom targets',()=>{
  assert.deepEqual(Discovery.discoveryLimits(),{targetCount:10,queryCount:6,resultsPerQuery:8});
  assert.deepEqual(Discovery.discoveryLimits(25),{targetCount:25,queryCount:8,resultsPerQuery:8});
  assert.deepEqual(Discovery.discoveryLimits(37),{targetCount:37,queryCount:10,resultsPerQuery:8});
  assert.equal(Discovery.discoveryLimits(0).targetCount,10);
  assert.equal(Discovery.discoveryLimits(500).targetCount,50);
});

test('a user-selected target survives reload as an unqualified buyer-search prospect',()=>{
  const state=Discovery.normalizeDiscoveryState({selectedProspects:[{
    company:'Billerud',domain:'billerud.com',website:'https://billerud.com/',market:'Sweden',
    qualified:false,marketVerified:false,fitVerified:false,evidence:[],
    qualificationGaps:['Customer fit and buying signal are unverified'],
    buyerSearchMode:'user_selected_target',peopleStatus:'idle'
  }]});
  assert.equal(state.selectedProspects.length,1);
  assert.equal(state.selectedProspects[0].buyerSearchMode,'user_selected_target');
  assert.equal(state.selectedProspects[0].qualified,false);
  assert.equal(state.selectedProspects[0].fitVerified,false);
  assert.deepEqual(state.selectedProspects[0].evidence,[]);
});

test('public contacts retain an official source and remain unverified after reload',()=>{
  const results=[
    {url:'https://sodra.com/contact',markdown:'Contact sales@sodra.com or +46 470 891 23'},
    {url:'https://unrelated.example/contact',markdown:'false@sodra.com +46 470 999 99'},
    {url:'https://sodra.com/team',markdown:'press@agency.example'}
  ];
  const contacts=Discovery.extractPublicContacts(results,'sodra.com');
  assert.ok(contacts.some(row=>row.value==='sales@sodra.com'));
  assert.ok(contacts.some(row=>row.kind==='phone'&&row.value.includes('+46')));
  assert.ok(contacts.every(row=>row.url.startsWith('https://sodra.com/')&&row.status==='public_unverified'));
  assert.ok(!contacts.some(row=>row.value.includes('false@')||row.value.includes('agency.example')));
  const saved=Discovery.normalizeDiscoveryState({selectedProspects:[{company:'Södra',domain:'sodra.com',buyerSearchMode:'user_selected_target',publicContacts:contacts,publicContactStatus:'complete'}]});
  assert.equal(saved.selectedProspects[0].qualified,false);
  assert.equal(saved.selectedProspects[0].publicContacts.length,contacts.length);
});

test('public contact extraction does not mistake page dates for company phones',()=>{
  const contacts=Discovery.extractPublicContacts([{url:'https://example.com/contact',markdown:'Published 2024-11-26-662. Call +46 470 891 23.'}],'example.com');
  assert.ok(contacts.some(row=>row.kind==='phone'&&row.value.includes('+46')));
  assert.ok(!contacts.some(row=>row.kind==='phone'&&row.value.includes('2024')));
});

test('long official pages preserve footer contacts and leadership evidence',()=>{
  const markdown=`${'Company news and services. '.repeat(1300)} Lotta Lyrå — CEO & President. Contact info@sodra.com or +46 470 891 23.`;
  const results=[{url:'https://sodra.com/en/global/',markdown}];
  const contacts=Discovery.extractPublicContacts(results,'sodra.com');
  assert.ok(contacts.some(row=>row.kind==='email'&&row.value==='info@sodra.com'));
  assert.ok(contacts.some(row=>row.kind==='phone'&&row.value.includes('+46 470')));
  const [person]=Discovery.matchPublicBuyerDetails([{name:'Lotta',title:'CEO & President'}],results,'sodra.com');
  assert.equal(person.publicName,'Lotta Lyrå');
  assert.equal(person.publicEmail,'');
});

test('Swedish company phone formatting does not inflate the contact list',()=>{
  const rows=[{url:'https://sodra.com/contact',markdown:'Phone +46 470 890 00. Switchboard +46470-89000. Office 0470 890 00. Another office +46 470 890 90.'}];
  const contacts=Discovery.extractPublicContacts(rows,'sodra.com').filter(row=>row.kind==='phone');
  assert.equal(contacts.length,2);
  const saved=Discovery.normalizeDiscoveryState({selectedProspects:[{company:'Södra',domain:'sodra.com',buyerSearchMode:'user_selected_target',publicContacts:[...contacts,{kind:'phone',value:'0046 470 890 00',url:rows[0].url}]}]});
  assert.equal(saved.selectedProspects[0].publicContacts.filter(row=>row.kind==='phone').length,2);
});

test('official company evidence adds full buyer names and explicit personal work emails without Apollo',()=>{
  const people=[{id:'p1',name:'Lotta',title:'CEO & President'},{id:'p2',name:'Jacob',title:'Team Leader'}];
  const results=[{url:'https://northstar.com/team',title:'Our leadership',markdown:'Lotta Andersson — CEO & President. lotta.andersson@northstar.com. Jacob Berg — Team Leader. jacob.berg@northstar.com.'},
    {url:'https://directory.example/people',title:'Another Lotta',markdown:'Lotta Wrong — CEO. lotta.wrong@northstar.com'}];
  const found=Discovery.matchPublicBuyerDetails(people,results,'northstar.com');
  assert.equal(found[0].publicName,'Lotta Andersson');
  assert.equal(found[0].publicEmail,'lotta.andersson@northstar.com');
  assert.equal(found[0].publicNameUrl,'https://northstar.com/team');
  assert.equal(found[1].publicName,'Jacob Berg');
  const restored=Discovery.normalizeDiscoveryState({selectedProspects:[{company:'Northstar',domain:'northstar.com',buyerSearchMode:'user_selected_target',people:found}]});
  assert.equal(restored.selectedProspects[0].people[0].publicEmail,'lotta.andersson@northstar.com');
});

test('official full names retain Swedish letters at the end of the surname',()=>{
  const found=Discovery.matchPublicBuyerDetails([{id:'lotta',name:'Lotta',title:'CEO & President'}],[
    {url:'https://sodra.com/organisation',title:'Group senior management',markdown:'Lotta Lyrå — CEO & President of Södra.'}
  ],'sodra.com');
  assert.equal(found[0].publicName,'Lotta Lyrå');
  const stale=Discovery.matchPublicBuyerDetails([{id:'lotta',name:'Lotta',title:'CEO & President',publicName:'Lotta Lyr',publicNameUrl:'https://sodra.com/organisation'}],[
    {url:'https://sodra.com/organisation',title:'Group senior management',markdown:'Lotta Lyrå — CEO & President of Södra.'}
  ],'sodra.com');
  assert.equal(stale[0].publicName,'Lotta Lyrå');
});

test('a unique LinkedIn profile upgrades a truncated sourced surname when role and company match',()=>{
  const person={id:'lotta',name:'Lotta',title:'CEO & President',publicName:'Lotta Lyr',publicNameUrl:'https://sodra.com/organisation'};
  const found=Discovery.matchPublicLinkedInProfiles([person],[{url:'https://se.linkedin.com/in/lottalyra',title:'Lotta Lyrå – CEO & President på Södra | LinkedIn',description:'CEO & President på Södra'}],'Södra');
  assert.equal(found[0].publicName,'Lotta Lyrå');
  assert.equal(found[0].publicLinkedinUrl,'https://se.linkedin.com/in/lottalyra');
  const wrong=Discovery.matchPublicLinkedInProfiles([person],[{url:'https://se.linkedin.com/in/lotta-lyrsson',title:'Lotta Lyrsson – Other company',description:'Other company'}],'Södra');
  assert.equal(wrong[0].publicLinkedinUrl,undefined);
});

test('grounded citation with generic title can support a unique name, company, and role',()=>{
  const found=Discovery.matchPublicLinkedInProfiles([{id:'lotta',name:'Lotta',title:'CEO & President'}],[{url:'https://se.linkedin.com/in/lottalyra',title:'LinkedIn',description:'Lotta Lyrå is CEO & President at Södra.'}],'Södra');
  assert.equal(found[0].publicName,'Lotta Lyrå');
  const ambiguous=Discovery.matchPublicLinkedInProfiles([{name:'Lotta',title:'CEO & President'}],[{url:'https://linkedin.com/in/some-profile',title:'LinkedIn',description:'Lotta Lyrå and Lotta Andersson are presidents at Södra.'}],'Södra');
  assert.equal(ambiguous[0].publicLinkedinUrl,undefined);
});

test('public research persists only official source links and bounded provider counts',()=>{
  const saved=Discovery.normalizeDiscoveryState({selectedProspects:[{company:'Södra',domain:'sodra.com',buyerSearchMode:'user_selected_target',publicResearch:{officialPages:3,openaiResults:5,geminiResults:2,geminiSearch:'complete',sources:['https://sodra.com/en/global/','https://evil.example/']}}]});
  assert.equal(saved.selectedProspects[0].publicResearch.geminiSearch,'complete');
  assert.equal(saved.selectedProspects[0].publicResearch.openaiResults,5);
  assert.deepEqual(saved.selectedProspects[0].publicResearch.sources,['https://sodra.com/en/global/']);
});

test('generic company inboxes and ambiguous surnames cannot be assigned to a buyer',()=>{
  const person=[{name:'Lotta',title:'CEO'}];
  const generic=Discovery.matchPublicBuyerDetails(person,[{url:'https://northstar.com/team',markdown:'Lotta Andersson — CEO. Email info@northstar.com'}],'northstar.com');
  assert.equal(generic[0].publicName,'Lotta Andersson');
  assert.equal(generic[0].publicEmail,'');
  const ambiguous=Discovery.matchPublicBuyerDetails(person,[{url:'https://northstar.com/team',markdown:'Lotta Andersson — CEO. Lotta Svensson — CEO.'}],'northstar.com');
  assert.equal(ambiguous[0].publicName,undefined);
});

test('public LinkedIn result needs exact sourced name and company and rejects ambiguous profiles',()=>{
  const person=[{id:'p1',name:'Mikael',publicName:'Mikael Staffas',publicNameUrl:'https://boliden.com/management',title:'President & CEO'}];
  const found=Discovery.matchPublicLinkedInProfiles(person,[
    {url:'https://se.linkedin.com/in/mikael-staffas-0791a68',title:'Mikael Staffas – Boliden | LinkedIn',description:'President and CEO at Boliden'},
    {url:'https://se.linkedin.com/in/mikael-other',title:'Mikael Other – Boliden | LinkedIn',description:'Boliden'},
    {url:'https://linkedin.com/posts/mikael-staffas',title:'Mikael Staffas – Boliden',description:'Boliden'}
  ],'Boliden');
  assert.equal(found[0].publicLinkedinUrl,'https://se.linkedin.com/in/mikael-staffas-0791a68');
  const saved=Discovery.normalizeDiscoveryState({selectedProspects:[{company:'Boliden',domain:'boliden.com',buyerSearchMode:'user_selected_target',people:found}]});
  assert.equal(saved.selectedProspects[0].people[0].publicLinkedinUrl,found[0].publicLinkedinUrl);
  const ambiguous=Discovery.matchPublicLinkedInProfiles(person,[
    {url:'https://linkedin.com/in/mikael-staffas-one',title:'Mikael Staffas – Boliden',description:'Boliden'},
    {url:'https://linkedin.com/in/mikael-staffas-two',title:'Mikael Staffas – Boliden',description:'Boliden'}
  ],'Boliden');
  assert.equal(ambiguous[0].publicLinkedinUrl,undefined);
  const unrelated=Discovery.matchPublicLinkedInProfiles(person,[{url:'https://linkedin.com/in/mikael-staffas',title:'Mikael Staffas – Other company',description:'Another company'}],'Boliden');
  assert.equal(unrelated[0].publicLinkedinUrl,undefined);
});

test('a unique public LinkedIn result can resolve a first name when company and role agree',()=>{
  const person=[{id:'p-jacob',name:'Jacob',title:'Team Leader'}];
  const found=Discovery.matchPublicLinkedInProfiles(person,[
    {url:'https://se.linkedin.com/in/jacob-jonstoij',title:'Jacob Jonstoij – Södra | LinkedIn',description:'Teamledare at Södra'}
  ],'Södra');
  assert.equal(found[0].publicName,'Jacob Jonstoij');
  assert.equal(found[0].publicNameUrl,'https://se.linkedin.com/in/jacob-jonstoij');
  assert.equal(found[0].publicLinkedinUrl,found[0].publicNameUrl);
  const saved=Discovery.normalizeDiscoveryState({selectedProspects:[{company:'Södra',domain:'sodra.com',buyerSearchMode:'user_selected_target',people:found}]});
  assert.equal(saved.selectedProspects[0].people[0].publicName,'Jacob Jonstoij');
  const wrongRole=Discovery.matchPublicLinkedInProfiles(person,[{url:'https://linkedin.com/in/jacob-jonstoij',title:'Jacob Jonstoij – Södra',description:'Software engineer at Södra'}],'Södra');
  assert.equal(wrongRole[0].publicName,undefined);
  const ambiguous=Discovery.matchPublicLinkedInProfiles(person,[
    {url:'https://linkedin.com/in/jacob-jonstoij',title:'Jacob Jonstoij – Södra',description:'Teamledare at Södra'},
    {url:'https://linkedin.com/in/jacob-andersson',title:'Jacob Andersson – Södra',description:'Teamledare at Södra'}
  ],'Södra');
  assert.equal(ambiguous[0].publicName,undefined);
});

test('an incidental company mention does not make a different Jacob ambiguous',()=>{
  const found=Discovery.matchPublicLinkedInProfiles([{id:'p-jacob',name:'Jacob',title:'Team Leader'}],[
    {url:'https://dk.linkedin.com/in/jacob-klingemann',title:'Jacob Klingemann - Investment Director',description:'Team leader for due diligence of transactions. ... Södra. member.'},
    {url:'https://se.linkedin.com/in/jacob-jonstoij-3bb486222',title:'Jacob Jonstoij – Team Leader - LinkedIn',description:'Jacob Jonstoij. Team Leader. Södra Tingholsmgymnasiet.'}
  ],'Södra');
  assert.equal(found[0].publicName,'Jacob Jonstoij');
  assert.equal(found[0].publicLinkedinUrl,'https://se.linkedin.com/in/jacob-jonstoij-3bb486222');
});
test('Hunter pattern checks survive selected buyer state normalization without accepting unrelated domains',()=>{
  const selected=Discovery.normalizeDiscoveryState({selectedProspects:[{company:'Example',domain:'example.lv',buyerSearchMode:'user_selected_target',people:[{id:'p1',name:'Marta Berzina',hunterChecks:{'marta.berzina@example.lv':{status:'valid',deliverability:'deliverable',checked_at:'2026-09-29T11:00:00Z'},'marta.berzina@gmail.com':{status:'webmail',deliverability:'inconclusive',checked_at:'2026-09-29T11:00:00Z'},'other@unrelated.test':{status:'valid',deliverability:'deliverable'}}}]}]});
  const checks=selected.selectedProspects[0].people[0].hunterChecks;
  assert.equal(checks['marta.berzina@example.lv'].deliverability,'deliverable');
  assert.equal(checks['marta.berzina@gmail.com'].status,'webmail');
  assert.equal(checks['other@unrelated.test'],undefined);
});

test('automatic confirmation choice and sourced contact findings survive a reload',()=>{
  const state=Discovery.normalizeDiscoveryState({selectedProspects:[{company:'Example',domain:'example.lv',buyerSearchMode:'user_selected_target',people:[{id:'p1',name:'Marta Berzina',publicName:'Marta Berzina',publicNameUrl:'https://example.lv/team',publicPhone:'+371 2000 0000',publicPhoneUrl:'https://example.lv/team',autoConfirm:true,autoConfirmedFor:'p1:buyer-contacts-v10-pattern-search',patternFindings:[{email:'marta.berzina@gmail.com',url:'https://association.test/marta'},{email:'other@unrelated.test',url:'https://association.test/other'}]}]}]});
  const person=state.selectedProspects[0].people[0];
  assert.equal(person.flowConfirmEmail,true);
  assert.equal(person.flowConfirmPhone,true);
  assert.equal(person.patternFindings.length,1);
  assert.equal(person.patternFindings[0].email,'marta.berzina@gmail.com');
  assert.equal(person.publicPhone,'+371 2000 0000');
});


test('company card presents one assessed reference score and buyer-research readiness',()=>{
  const candidate={company:'Nordic',market:'Sweden',lookalikeMatch:{active:true,total:30,referenceCompany:'Old Reference'}};
  const weak=Discovery.companyQualificationPresentation(candidate,{eligible:true,route:'both',lookalikeScore:30,referenceMatch:{referenceCompany:'Reference'},matchedSignals:[{name:'Factory investment'}]});
  assert.equal(weak.routeLabel,'Signals');assert.equal(weak.referenceScore,30);
  assert.equal(weak.readiness,'Company qualified · Ready for buyer research');
  assert.doesNotMatch(weak.explanation,/Old Reference|Men faktum|Close/);
  const strong=Discovery.companyQualificationPresentation(candidate,{eligible:true,route:'both',lookalikeScore:85,referenceMatch:{referenceCompany:'Verified Reference'},matchedSignals:[{name:'Factory investment'}]});
  assert.equal(strong.routeLabel,'Lookalike + Signals');assert.equal(strong.referenceScore,85);assert.equal(strong.referenceCompany,'Verified Reference');
  const paused=Discovery.companyQualificationPresentation(candidate,{eligible:true,route:'signal',lookalikeScore:null,matchedSignals:[]});assert.equal(paused.referenceScore,null);assert.equal(paused.routeLabel,'Company fit · timing unconfirmed');
});


test('free-first official source scan prioritizes contact pages beyond the old twenty-page limit',()=>{
  const filler=Array.from({length:25},(_,i)=>({url:`https://bomill.com/archive/page-${i}`,markdown:'Ordinary archive page without contacts'}));
  const directory={url:'https://bomill.com/about-us/team',markdown:'Denis Boissau, Regional Sales Manager — denis.boissau@bomill.com'};
  const matches=Discovery.extractPublicContacts([...filler,directory],'bomill.com');
  assert.ok(matches.some(row=>row.value==='denis.boissau@bomill.com'&&row.url===directory.url));
  assert.ok(matches.every(row=>row.status==='public_unverified'),'Source publication is not mailbox verification');
});

test('free-first contact scan preserves more than eight distinct published company emails',()=>{
  const page={url:'https://bomill.com/contact',markdown:Array.from({length:12},(_,i)=>`person${i}@bomill.com`).join(' ')};
  const matches=Discovery.extractPublicContacts([page],'bomill.com').filter(row=>row.kind==='email');
  assert.equal(matches.length,12);
  assert.ok(matches.every(row=>row.url===page.url&&row.status==='public_unverified'));
  assert.equal(Discovery.extractPublicContacts([{url:'https://unrelated.example/team',markdown:'fake@bomill.com'}],'bomill.com').length,0);
});


test('buyer confirmation requires explicit Apollo and Hunter credit permission',()=>{
  const fs=require('node:fs');
  const path=require('node:path');
  const source=fs.readFileSync(path.join(__dirname,'..','discovery-ui.js'),'utf8');
  const start=source.indexOf('async function confirmBuyerContact(');
  const end=source.indexOf('const contactFlowPromises=',start);
  assert.ok(start>0&&end>start);
  const confirm=source.slice(start,end);
  assert.match(confirm,/if\(automatic\)\{issues\.push\('Apollo enrichment requires manual credit approval/);
  assert.match(confirm,/LeadIntelDialogs\?\.confirm\(`Apollo /);
  assert.match(confirm,/if\(hunterReady&&!automatic&&!window\.LeadIntelAdditionalContacts&&!verifiedBuyerEmail/);
  assert.match(confirm,/LeadIntelDialogs\?\.confirm\('Hunter email finding\/verification may consume provider credits/);
  assert.match(confirm,/if\(hunterApproved\)\{/);
});
