import test from 'node:test';
import assert from 'node:assert/strict';
import {germanSources,tenderAwards,directoryMap,recentNavigation} from '../src/scout-german-sources.js';
import {purchasingDesks} from '../src/scout-purchasing-desks.js';
import {scoutAllowedPage} from '../src/scout-buyer-evidence.js';
import {scoutReviewPass} from '../src/scout-review-pass.js';
import {extractReview} from '../src/scout-external.js';
import {buyerJobsFixture,workspaceId,foreignWorkspaceId} from './buyer-research-jobs-fixture.mjs';
import {createRequire} from 'node:module';
const ui=createRequire(import.meta.url)('../../customer/company-dossier-ui.js');
const c={company:'Example Stahl GmbH',domain:'example.de',market:'Germany',website:'https://example.de/',crmId:'test',buyerRoles:['Project Manager','Procurement Manager']};
const signal=new AbortController().signal;
const task=async(k,key,fn)=>fn();
const home={url:c.website,sourceRead:true,scoutFirstParty:true};
const data=(url,links,markdown='# Sitemap\n')=>({data:{metadata:{sourceURL:url},links,markdown}});
const base={signal,task,interrupt:e=>e.code==='CANCELED'};
test('map follows one published child, rejects external, historical, non-directory and refused routes',async()=>{
 const seen=[];
 const links=await directoryMap(c,home,async(url,{allowRedirect})=>{
  seen.push(url);
  assert.equal(allowRedirect('https://other.de/sitemap.xml'),false);
  return data(url,seen.length===1?[c.website+'page-sitemap.xml']:[c.website+'team',c.website+'einkauf',c.website+'login',c.website+'archiv/team',c.website+'team?a=1','https://other.de/team']);
 },signal);
 assert.deepEqual(links,[c.website+'einkauf',c.website+'team']);
 assert.equal(seen.length,2);
 assert.deepEqual(await directoryMap(c,{...home,scoutHold:'publisher_refused'},assert.fail,signal),[]);
});
test('TED search contains only a public employer filter, limits results and rejects invalid responses',async()=>{
 assert.deepEqual(await tenderAwards(c,signal,async(url,params)=>{
  assert.equal(url,'https://api.ted.europa.eu/v3/notices/search');
  assert.equal(params.redirect,'error');
  assert.equal(JSON.parse(params.body).query,'winner-name = "Example Stahl GmbH" AND publication-date >= 20251221');
  return Response.json({totalNoticeCount:2,notices:[{'publication-number':'123-2026'},{'publication-number':'../other'}]});
 },Date.parse('2026-12-21')),['https://ted.europa.eu/de/notice/123-2026/html']);
 await assert.rejects(tenderAwards(c,signal,async()=>Response.json({timedOut:true})));
 await assert.rejects(tenderAwards({...c,company:'" OR x'},signal,assert.fail));
});
test('separate publishers survive a blocked web search, results are visible but stay out of identities',async()=>{
 const url='https://www.baunetz.de/meldungen/Meldungen-example.html';
 const r=await scoutReviewPass(c,{...base,awards:async()=>[],publicIndex:async()=>{throw Error('offline')},
 fetchPage:async path=>path===url?data(path,[],'| Eva Lind | Projektleiterin | Example Stahl GmbH |'):
 path.includes('baunetz')?data(path,[url],'1 Treffer für Example Stahl'):data(path,[],'Suche im Presseportal')});
 assert.equal(r.items[0].name,'Eva Lind');
 assert.equal(r.checks.project,'routes');
 assert.equal(r.checks.web,'unavailable');
 const saved=globalThis.LeadIntelDiscovery.normalizeDiscoveryState({selectedProspects:[{...c,people:[],buyerSearchMode:'user_selected_target',buyerDiscovery:{scoutReview:r}}]}).selectedProspects[0];
 assert.equal(saved.people.length,0);
 assert.match(ui.render(saved),/Projects · Links found/);
 assert.match(ui.render(saved),/Web search · Unavailable/);
 assert.deepEqual(extractReview(c,url,'# Ehemalige\nEva Lind | Projektleiterin | Example Stahl GmbH'),[]);
});
test('industry paths require the employer slug, and unrelated stories are filtered before reads',async()=>{
 const link='https://bauforumstahl.de/partner/example-stahl-gmbh';
 const fair='https://www.schweissen-schneiden.com/fuegen-trennen-beschichten/ausstellerliste/detail/example-stahl-gmbh-1';
 const r=await germanSources(c,{...base,offers:'steel',awards:async()=>[],fetchPage:async url=>data(url,[link,fair,'https://www.presseportal.de/pm/45/67'],'Suche im Presseportal\n[Other](https://www.presseportal.de/pm/45/67)')});
 assert.deepEqual(r.links,[link,fair]);
 assert.equal(r.checks.press,'empty');
 await assert.rejects(germanSources(c,{...base,awards:async()=>[],fetchPage:async()=>{throw Object.assign(Error('stopped'),{code:'CANCELED'})}}),/stopped/);
});
test('formatting repair preserves the employer boundary and offer rank changes without adding a personal channel',()=>{
 const markdown='## Example Stahl\nGmbH\n## Ihre Ansprechpersonen im Einkauf\n**Zentraler Einkauf**\nEva Lind\neinkauf@example.de\n**Direktion Stahlbau**\nMax Lind\neinkauf-stahl@example.de';
 const page=body=>scoutAllowedPage({...home,url:c.website+'einkauf',markdown:body},c);
 assert.equal(page(markdown).scoutFirstParty,true);
 assert.equal(page(markdown+'\nOther GmbH').scoutHold,'employer_conflict');
 assert.equal(purchasingDesks(c,[page(markdown)],'Structural steel fabrication')[0].desk,'Direktion Stahlbau');
 assert.equal(purchasingDesks(c,[page(markdown)],'other')[0].desk,'Zentraler Einkauf');
});
test('short-lived navigation belongs to the same legal identity, CRM and workspace',async t=>{
 const {DB,users}=await buyerJobsFixture(t);
 const row={workspace_id:workspaceId,id:'next',domain:c.domain},now=Date.now();
 DB.raw.prepare(`INSERT INTO buyer_research_jobs(id,workspace_id,requested_by,session_hash,domain,context_key,input_json,result_json,status,diagnostic_json)
 VALUES('old',?,?,?,?,'x',?,'{}','needs_review','[]')`).run(workspaceId,users.owner.id,users.owner.sessionTokenHash,c.domain,JSON.stringify({candidate:c}));
 DB.raw.prepare("INSERT INTO buyer_research_tasks(job_id,task_key,kind,request_value,status,result_json) VALUES('old','k','search','Free public index | DE | press','complete',?)").run(JSON.stringify({links:[],checked:now}));
 assert.equal((await recentNavigation(DB,row,c,now)).size,1);
 DB.raw.exec("INSERT INTO buyer_research_task_archive(job_id,task_key,workspace_id,result_json) SELECT t.job_id,t.task_key,j.workspace_id,t.result_json FROM buyer_research_tasks t JOIN buyer_research_jobs j ON j.id=t.job_id WHERE t.job_id='old';UPDATE buyer_research_tasks SET result_json='{\"pruned\":\"superseded_run\"}' WHERE job_id='old'");
 assert.equal((await recentNavigation(DB,row,c,now)).size,1,'read from the archive too');
 assert.equal((await recentNavigation(DB,row,c,now+600000)).size,0);
 assert.equal((await recentNavigation(DB,{...row,workspace_id:foreignWorkspaceId},c,now)).size,0);
 assert.equal((await recentNavigation(DB,row,{...c,crmId:'other'},now)).size,0);
});
test('line break variant and German contact heading require the exact employer',()=>{
 const candidate={...c,company:'Example Industriebauservice GmbH'};
 const page=markdown=>scoutAllowedPage({...home,markdown},candidate);
 assert.ok(page('**Example Industrie- bauservice GmbH**\n## Kontakt zu Example Industriebauservice GmbH').scoutFirstParty);
 assert.equal(page('**Other Industrie- bauservice GmbH**\n## Kontakt zu Example Industriebauservice GmbH').scoutHold,'employer_conflict');
 assert.equal(page('Example Industriebauservice GmbH\nExample Service GmbH').scoutHold,'employer_conflict');
});
