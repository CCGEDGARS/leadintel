import test from 'node:test';
import assert from 'node:assert/strict';
import {scoutAllowedPage,scoutPageHold,retainScoutBuyers} from '../src/scout-buyer-evidence.js';
import {fastCompanyPage} from '../src/fast-research-evidence.js';
import {PAGE_READER_VERSION} from '../src/service-integrations.js';
import {buyerJobsFixture,workspaceId} from './buyer-research-jobs-fixture.mjs';
import {upsertCrmCompany} from '../src/crm.js';

const c={company:'Exempel Stålhallar AB',domain:'exempel.se',market:'Sweden',buyerRoles:['Project Manager','Production Manager']};
const url='https://exempel.se/kontakt/';
const text='# Exempel Stålhallar AB\n## Saga Svensson\nEkonom\n## Per Andersson\nProduktionschef\n## Lina Lind\nProjektledare\n## Olof Andersson\nGrundare\n## Alice Lind\nByggnadssmed\n## Lilla Edet\nLindesberg\n## Upplands Väsby\nUpplands-Bro\n## NY SÄLJARE\nNY SÄLJARE';
const page={url,sourceRead:true,markdown:text+'\nCopyright Exempel AB 2026'};
test('copyright owner is not a staff employer and the source is unchanged',()=>{
 assert.equal(scoutPageHold(page,c),'');
 const people=[['Saga Svensson','Ekonom'],['Per Andersson','Produktionschef'],['Lina Lind','Projektledare'],['Olof Andersson','Grundare'],['Alice Lind','Byggnadssmed'],['Lilla Edet','Lindesberg'],['Upplands Väsby','Upplands-Bro'],['NY SÄLJARE','NY SÄLJARE']]
  .map(([name,title])=>({name,title,organization:c.company,identityStatus:'confirmed',publicNameUrl:url}));
 const result={...c,people};retainScoutBuyers(result,[scoutAllowedPage(page,c)]);
 assert.deepEqual(result.people.map(p=>p.name),['Per Andersson','Lina Lind','Saga Svensson','Olof Andersson','Alice Lind']);
 assert.equal(page.markdown,text+'\nCopyright Exempel AB 2026');
});
test('a different employer, conflicting subsidiary or missing full heading still blocks',()=>{
 for(const markdown of [page.markdown+'\nOther Employer AB',page.markdown+'\nArbetsgivare: Exempel AB',
  text+'\nExempel AB',text+'\nCopyright Other AB 2026',page.markdown.replace('# Exempel Stålhallar AB','# Kontakt'),
  text+'\nVD Exempel Group AB',text+'\nCopyright Exempel AB 2026\nExempel AB']){
  assert.equal(scoutPageHold({...page,markdown},c),'employer_conflict',markdown);
 }
 assert.equal(scoutPageHold({...page,markdown:text+'\nVD '+c.company},c),'');
 assert.equal(scoutPageHold({...page,markdown:'# Exempel AB'},{...c,company:'Exempel'}),'');
});
test('Step 2 and 4 can read a recent exact buyer page only within the same active CRM identity',async t=>{
 const f=await buyerJobsFixture(t);
 Object.assign(f.env,{SCOUT_DISCOVERY_MODE:'scout_first',SCOUT_DISCOVERY_INDEX:'openai',SCOUT_DISCOVERY_V2:'on',SCOUT_DISCOVERY_WORKSPACE:workspaceId});
 const user=f.users.owner;
 const crm=await upsertCrmCompany(f.DB,{workspaceId,userId:user.id,role:'owner'},{company:c.company,domain:c.domain});
 const candidate={...c,crmId:crm.company.id};
 const sql=q=>f.DB.raw.prepare(q);
 sql("INSERT INTO buyer_research_jobs(id,workspace_id,requested_by,session_hash,domain,context_key,input_json,status) VALUES('reuse',?,?,?,?,?,?,'needs_review')").run(workspaceId,user.id,user.sessionTokenHash,c.domain,'key',JSON.stringify({candidate}));
 const full={...page,extractedAt:new Date().toISOString(),metadata:{source:'direct-fallback',statusCode:200,sourceURL:url},readerVersion:PAGE_READER_VERSION};
 sql("INSERT INTO buyer_research_tasks(job_id,task_key,request_value,kind,status,result_json) VALUES('reuse','task',?,'read','complete',?)").run(url,JSON.stringify(full));
 const read=()=>fastCompanyPage(f.env,workspaceId,url,c.domain);
 assert.equal((await read()).data.markdown,full.markdown);
 // A finished run's bodies move to the archive after a day (26 Dec 2026): the page is still lent.
 f.DB.raw.exec("INSERT INTO buyer_research_task_archive(job_id,task_key,workspace_id,result_json) SELECT t.job_id,t.task_key,j.workspace_id,t.result_json FROM buyer_research_tasks t JOIN buyer_research_jobs j ON j.id=t.job_id WHERE t.job_id='reuse';UPDATE buyer_research_tasks SET result_json='{\"pruned\":\"superseded_run\"}' WHERE job_id='reuse'");
 assert.equal((await read()).data.markdown,full.markdown);
 f.DB.raw.exec("UPDATE buyer_research_tasks SET result_json=(SELECT result_json FROM buyer_research_task_archive WHERE job_id='reuse') WHERE job_id='reuse';DELETE FROM buyer_research_task_archive");
 assert.equal(await fastCompanyPage(f.env,'storage-w2',url,c.domain),null);
 assert.equal(await fastCompanyPage(f.env,workspaceId,url+'other',c.domain),null);
 for(const change of [{sourceRead:false},{readerVersion:'legacy'},{extractedAt:'2020-01-01'},{url:url+'other'},{scoutHold:'employer_conflict'}]){
  sql("UPDATE buyer_research_tasks SET result_json=? WHERE job_id='reuse'").run(JSON.stringify({...full,...change}));
  assert.equal(await read(),null);
 }
 sql("UPDATE buyer_research_tasks SET result_json=? WHERE job_id='reuse'").run(JSON.stringify(full));
 sql("UPDATE crm_companies SET company_name='New owner' WHERE id=?").run(candidate.crmId);
 assert.equal(await read(),null);
});
