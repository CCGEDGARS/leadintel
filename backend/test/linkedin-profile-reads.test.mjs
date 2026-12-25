import test from 'node:test';
import assert from 'node:assert/strict';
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

test('a search for one person reads the profiles at that company, not the namesakes, once the person is among them',async()=>{
 const {search,searches,reads}=owner(),found=await search(query);
 assert.equal('scrapeOptions' in searches[0],false);
 assert.deepEqual(reads.sort(),[rows[0].url,rows[2].url].sort());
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
 const first=await search(query);assert.equal(first[0].markdown,undefined);assert.equal(first[0].description,'Indkøbschef');assert.match(first[2].markdown,/soren-vestby/);
 down=false;assert.match((await search(query))[0].markdown,/lindgaard-1/);assert.equal(reads.length,3);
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

test('the saved profiles of a job come from its own finished searches',async()=>{
 const seen=[];const env={LEADINTEL_DB:{prepare:sql=>({bind:(...values)=>{seen.push(sql,values);return {all:async()=>({results:[{url:'https://dk.linkedin.com/in/a',markdown:'# A'}]})};}})}};
 assert.deepEqual([...await savedProfileTexts(env,'job-1')],[['https://dk.linkedin.com/in/a','# A']]);assert.deepEqual(seen[1],['job-1']);
});
