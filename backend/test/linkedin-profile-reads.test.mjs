import test from 'node:test';import {PRUNED_TASK_BODY} from '../src/buyer-task-retention.js';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {createBuyerSourceSearch,namedProfileSearch,savedProfileTexts} from '../src/buyer-source-search.js';

// Every person and company here is invented.
const query='site:linkedin.com/in/ "Mette Lindgaard" "Nordhal A/S"';
const rows=[
 {url:'https://dk.linkedin.com/in/mette-lindgaard-1',title:'Mette Lindgaard - Indkøbschef hos Nordhal',description:'Indkøbschef'},
 {url:'https://dk.linkedin.com/in/mette-lindgaard-2',title:'Mette K. Lindgaard - Tandlæge',description:'Klinik'},
 {url:'https://dk.linkedin.com/in/soren-vestby',title:'Søren Vestby - Projektleder',description:'Projektleder hos Nordhal A/S'},
 {url:'https://dk.linkedin.com/in/jens-lindgaard',title:'Jens Lindgaard - Kok',description:'Restaurant'},
 {url:'https://dk.linkedin.com/in/karen-holm',title:'Karen Holm - Lærer',description:'Skole'}
];
function owner({fail=()=>false,...options}={}){
 const searches=[],reads=[];
 const search=createBuyerSourceSearch({},'w',{credential:async()=>({apiKey:'fixture'}),perplexityCredential:async()=>null,grounded:async()=>assert.fail('No grounded fallback expected'),fetchImpl:async(url,init)=>{
  const body=JSON.parse(init.body);
  if(String(url).endsWith('/search')){searches.push(body);return Response.json({success:true,data:rows,creditsUsed:2});}
  reads.push(body.url);if(fail(body.url))return new Response('{}',{status:500});
  return Response.json({success:true,data:{markdown:'# Profile of '+body.url,metadata:{sourceURL:body.url,creditsUsed:5}}});
 },...options});
 return {search,searches,reads};
}

test('a search for one person reads only that person at the company, not namesakes or colleagues',async()=>{
 const {search,searches,reads}=owner(),found=await search(query);
 assert.equal('scrapeOptions' in searches[0],false);
 assert.deepEqual(reads,[rows[0].url]);
 assert.equal(found.length,5,'every result is still returned');
 assert.match(found[0].markdown,/mette-lindgaard-1/);assert.equal(found[0].title,rows[0].title);
 assert.equal(found[4].markdown,undefined);assert.equal(found[4].searchProvider,'firecrawl');
});

test('while no result shows the person at the company every profile with the name is read, also for a first name only',()=>{
 const unclear=[{...rows[0],title:'Mette Lindgaard - Indkøbschef'},...rows.slice(1)],urls=(text,list)=>namedProfileSearch(text)(list).map(row=>row.url.split('/').at(-1));
 assert.deepEqual(urls(query,unclear),['mette-lindgaard-1','mette-lindgaard-2','soren-vestby']);
 assert.deepEqual(urls('site:linkedin.com/in/ "Mette" "Nordhal A/S" ("Indkøbschef")',unclear),['mette-lindgaard-1','mette-lindgaard-2','soren-vestby']);
 assert.deepEqual(urls('site:linkedin.com/in/ "Sören" "Nordhal A/S" ("Project Manager")',unclear),['soren-vestby']);
});

test('a profile is read once per job, also when an earlier slice read it',async()=>{
 const {search,reads}=owner({savedProfiles:async()=>new Map([['https://www.linkedin.com/in/soren-vestby','# Saved']])});
 await search(query);const again=await search('"Mette Lindgaard" "Nordhal A/S" site:linkedin.com/in');
 assert.equal(reads.length,1);assert.equal(again[2].markdown,'# Saved');assert.match(again[0].markdown,/mette-lindgaard-1/);
});

test('a profile that a search by role has read is not read again for its person',async()=>{
 const reads=[],search=createBuyerSourceSearch({},'w',{credential:async()=>({apiKey:'fixture'}),perplexityCredential:async()=>null,grounded:async()=>assert.fail('No grounded fallback expected'),fetchImpl:async(url,init)=>{
  const body=JSON.parse(init.body);if(!String(url).endsWith('/search')){reads.push(body.url);return Response.json({success:true,data:{markdown:'# Read'}});}
  return Response.json({success:true,data:rows.map(row=>body.scrapeOptions?{...row,markdown:'# By role'}:row)});
 }});
 await search('site:linkedin.com/in/ "Nordhal A/S" ("CEO")');const found=await search(query);
 assert.deepEqual(reads,[]);assert.equal(found[0].markdown,'# By role');
});

test('a profile that cannot be read keeps its excerpt and is tried again by the next search',async()=>{
 let down=true;const {search,reads}=owner({fail:url=>down&&/lindgaard-1/.test(url)});
 const first=await search(query);assert.equal(first[0].markdown,undefined);assert.equal(first[0].description,'Indkøbschef');
 down=false;assert.match((await search(query))[0].markdown,/lindgaard-1/);assert.equal(reads.length,2);
});

test('the credit limit stops the search as before',async()=>{
 let left=7;const meter={charge:async cost=>{left-=cost??0;},reserve(){if(left<=0)throw Object.assign(Error('Limit'),{code:'CREDIT_LIMIT'});}};
 const limited=createBuyerSourceSearch({},'w',{credential:async()=>({apiKey:'fixture'}),perplexityCredential:async()=>null,grounded:async()=>assert.fail('no'),savedProfiles:async()=>{throw Error('unavailable');},fetchImpl:async(url)=>{if(String(url).endsWith('/search'))return Response.json({success:true,data:rows});throw Object.assign(Error('Limit'),{code:'CREDIT_LIMIT'});},meter});
 await assert.rejects(limited(query),{code:'CREDIT_LIMIT'});
});

test('searches by role and for other pages keep reading their results',async()=>{
 for(const text of ['site:linkedin.com/in/ "Nordhal A/S" ("CEO" OR "Managing Director")','"Mette Lindgaard" "Nordhal A/S" (email OR phone OR kontakt)','site:linkedin.com/company/ "nordhal.dk"']){
  assert.equal(namedProfileSearch(text),null,text);
  const {search,searches,reads}=owner();await search(text);
  assert.deepEqual(searches[0].scrapeOptions.formats,['markdown'],text);assert.equal(reads.length,0);
 }
});

test('people who share the first word of a company named after a family are not taken for its staff',()=>{
 const list=[
  {url:'https://dk.linkedin.com/in/karen-vestby',title:'Karen Vestby - Lærer',description:'Karen Vestby, lærer i Aarhus'},
  {url:'https://dk.linkedin.com/in/karen-vestby-holm',title:'Karen Vestby Holm - Tilbudskoordinator',description:'Vestby-Lund A/S'},
  {url:'https://dk.linkedin.com/in/per-dahl',title:'Per Dahl - Formand hos Vestby-Lund',description:''}
 ];
 const read=text=>namedProfileSearch(text)(list).map(row=>row.url.split('/').at(-1));
 assert.deepEqual(read('site:linkedin.com/in/ "Karen" "Vestby-Lund A/S" ("Tilbudskoordinator")'),['karen-vestby-holm']);
 assert.deepEqual(read('site:linkedin.com/in/ "Per Dahl" "Vestby-Lund A/S"'),['per-dahl']);
});

test('the saved profiles of a job come from its own finished searches in the live database binding',async()=>{
 const sql=new DatabaseSync(':memory:');sql.exec('CREATE TABLE buyer_research_tasks (job_id TEXT,task_key TEXT,kind TEXT,status TEXT,result_json TEXT);CREATE TABLE buyer_research_task_archive (job_id TEXT,task_key TEXT,result_json TEXT)');
 let key=0;const add=(job,kind,status,rows)=>sql.prepare('INSERT INTO buyer_research_tasks VALUES (?,?,?,?,?)').run(job,'k'+(++key),kind,status,JSON.stringify({rows}));
 const row=(id,markdown,searchProvider='firecrawl')=>({url:'https://dk.linkedin.com/in/'+id,markdown,searchProvider});
 add('job-1','search','complete',[row('a','# A'),row('b',''),row('c','# Excerpt','perplexity')]);add('job-2','search','complete',[row('d','# D')]);add('job-1','search','running',[row('e','# E')]);
 // The Worker's database binding is DB: a fixture with any other name hides a wrong one.
 const DB={prepare:text=>({bind:(...values)=>({all:async()=>({results:sql.prepare(text).all(...values)})})})};
 assert.match(readFileSync(new URL('../wrangler.toml',import.meta.url),'utf8'),/binding = "DB"/);
 assert.deepEqual([...await savedProfileTexts({DB},'job-1')],[['https://dk.linkedin.com/in/a','# A']]);
 // 26 Dec 2026: a finished run's bodies move to the archive after a day. A run
 // opened again must still know the profiles it has read, or it pays to read them twice.
 sql.exec("INSERT INTO buyer_research_task_archive SELECT job_id,task_key,result_json FROM buyer_research_tasks WHERE job_id='job-1';UPDATE buyer_research_tasks SET result_json='"+PRUNED_TASK_BODY+"' WHERE job_id='job-1'");
 assert.deepEqual([...await savedProfileTexts({DB},'job-1')],[['https://dk.linkedin.com/in/a','# A']]);
});
