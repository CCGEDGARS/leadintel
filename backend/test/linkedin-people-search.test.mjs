import test from 'node:test';
import assert from 'node:assert/strict';
import '../../customer/discovery-engine.js';
import {createBuyerSourceSearch,linkedinProbe} from '../src/buyer-source-search.js';
import {profileSearchParts,peopleQueries,peopleRows,profileTitle} from '../src/linkedin-people-search.js';
import {readPublicProfilePeople,unbroken} from '../src/public-profile-people.js';
import {requestPerplexitySearch} from '../src/perplexity-request.js';

// All people and companies here are invented. The layouts are those of live answers (22 to 25 Dec 2026).
const D=globalThis.LeadIntelDiscovery,KEY={apiKey:'pplx-fixture'};
const profile=(slug,...lines)=>({url:'https://www.linkedin.com/in/'+slug,title:lines[0].replace(/\*/g,'')+' | LinkedIn',snippet:lines.join('\n')});
const LIVE=[
 profile('mette-holmgaard','**Mette Holmgaard**','**Indkøbschef**','**Indkøbschef hos Berg-Holm A/S**','Denmark','...','### Experience','- **Indkøbschef**','**Berg-Holm A/S**','March 2019 - Present','- **Indkøber**','**Berg-Holm A/S**','May 2012 - March 2019 · 6 years 10 months'),
 profile('jens-ravnkilde','**Jens Ravnkilde**','**Projektleder**','Region Zealand, Denmark','### Experience','- **Projektleder**','**Andetfirma ApS**','January 2022 - Present','- **Formand**','**Berg-Holm A/S**','April 2015 - December 2021 · 6 years 8 months'),
 profile('karla-tofte','**Karla Tofte**','**Projektleder**','...','### Experience','- **Entrepriseleder**','**Berg-Holm A/S**','July 2020 - July 2024 · 4 years'),
 profile('stranger-one','**Ulla Fremmed**','**Direktør**','**Direktør hos Noget Helt Andet A/S**')
];

test('a profile search is put into plain words: name, company and the titles people print',()=>{
 assert.deepEqual(profileSearchParts('site:linkedin.com/in/ "Berg-Holm A/S" ("Head of Procurement" OR "Indkøbschef")'),{name:'',company:'Berg-Holm A/S',titles:['Head of Procurement','Indkøbschef']});
 assert.deepEqual(profileSearchParts('"Mette Holmgaard" "Berg-Holm A/S" site:linkedin.com/in "bergholm.example"'),{name:'Mette Holmgaard',company:'Berg-Holm A/S',titles:[]});
 assert.equal(profileSearchParts('site:linkedin.com/company/ "bergholm.example"'),null);
 assert.equal(profileSearchParts('"Berg-Holm A/S" direktør'),null);
 assert.deepEqual(peopleQueries({name:'Mette Holmgaard',company:'Berg-Holm A/S',titles:[]}),['Mette Holmgaard Berg-Holm']);
 assert.deepEqual(peopleQueries({name:'Mette',company:'Berg-Holm A/S',titles:['Purchasing Manager','Indkøber']}),['Mette Berg-Holm','Mette Indkøber Berg-Holm','Mette Purchasing Manager Berg-Holm']);
 const many=peopleQueries(profileSearchParts('site:linkedin.com/in/ "Berg-Holm A/S" ("CEO" OR "Chief Executive Officer" OR "Managing Director" OR "Owner" OR "Administrerende direktør" OR "Direktør" OR "Ejer" OR "Medejer")'));
 assert.deepEqual(many,['Ejer Berg-Holm','Medejer Berg-Holm','Direktør Berg-Holm','CEO Berg-Holm','Owner Berg-Holm']);
});

// Review of 26 Dec 2026 (finding 10): a profile that only mentions the company (a job that ended there) counted as
// "somebody at the company", so the web search for today's staff was skipped.
test('only a job held at the company now answers a profile search',async()=>{
 const {worksAtCompany,namesCompany}=await import('../src/linkedin-people-search.js');
 const rows=peopleRows(LIVE.map(row=>({...row,markdown:row.snippet})),{name:'',company:'Berg-Holm A/S'});
 assert.deepEqual(rows.map(row=>worksAtCompany(row,'Berg-Holm A/S')),rows.map(row=>/^Mette Holmgaard/.test(row.title)));
 assert.equal(rows.filter(row=>!/^Mette/.test(row.title)).some(row=>namesCompany(row,'Berg-Holm A/S')),true,'the former colleague still names the company');
 assert.equal(worksAtCompany({title:'Karla Tofte'},'Berg-Holm A/S'),false);
});

test('the title names the job held now, never one that has ended',()=>{
 const title=row=>profileTitle({...row,markdown:row.snippet},'Berg-Holm A/S');
 assert.deepEqual(LIVE.map(title),['Mette Holmgaard - Indkøbschef at Berg-Holm A/S','Jens Ravnkilde - Projektleder at Andetfirma ApS','Karla Tofte - formerly Entrepriseleder at Berg-Holm A/S','Ulla Fremmed - Direktør hos Noget Helt Andet A/S']);
 // No dates: the top of the profile says whether the job is held now. A long name broken over two lines is one name.
 assert.equal(title(profile('a','**Olaf Beispiel**','**Metallbauer**','**metallbauer bei Beispiel GmbH & Co.','KG**','### Experience','- **metallbauer**','**Beispiel GmbH & Co.','KG**','### Skills')),'Olaf Beispiel - metallbauer at Beispiel GmbH & Co. KG');
 assert.equal(title(profile('b','**Olaf Beispiel**','Germany','Olaf Beispiel is a LinkedIn member, based in Germany.')),'Olaf Beispiel');
 assert.equal(title(profile('c','**Olaf Beispiel**','**at Beispiel AG**','Germany')),'Olaf Beispiel - Beispiel AG');
});

test('the buyer reader gets the current people and refuses those who left or work elsewhere',()=>{
 const read=rows=>D.tracePublicBuyers(rows.map(row=>({...row,description:row.snippet.slice(0,300),markdown:row.snippet})),'Berg-Holm A/S',{companyDomain:'bergholm.example',collectAllCompanyContacts:true,includeIndexedCompanyContacts:true}).people.map(p=>[p.name,p.title]);
 assert.deepEqual(read(LIVE),[]);
 assert.deepEqual(read(LIVE.map(row=>({...row,title:profileTitle({...row,markdown:row.snippet},'Berg-Holm A/S')}))),[['Mette Holmgaard','Indkøbschef']]);
 // The same title from a web index: a hyphen inside the company's name separates nothing.
 assert.deepEqual(read([{url:'https://dk.linkedin.com/in/bo-lyngby',title:'Bo Lyngby - Projektleder hos Berg-Holm A/S | LinkedIn',snippet:''}]),[['Bo Lyngby','Projektleder']]);
});

test('profiles of the company come first, then namesakes; strangers only when there is nobody else',()=>{
 const rows=[LIVE[3],LIVE[0],{...LIVE[0],url:'https://dk.linkedin.com/in/mette-holmgaard'},{url:'https://example.com/x',title:'x',snippet:''},profile('mette-h2','**Mette Holmgaard**','Norway')].map(row=>({...row,markdown:row.snippet}));
 assert.deepEqual(peopleRows(rows,{name:'Mette Holmgaard',company:'Berg-Holm A/S'}).map(row=>row.url.split('/').pop()),['mette-holmgaard','mette-h2']);
 assert.deepEqual(peopleRows([rows[0]],{name:'',company:'Berg-Holm A/S'}).length,1);
});

test('the people index answers first; Firecrawl and an AI search are not asked',async()=>{
 const sent=[],trace=[];
 const search=createBuyerSourceSearch({},'w',{credential:async()=>({apiKey:'fixture'}),perplexityCredential:async()=>KEY,observe:row=>trace.push(row),grounded:async()=>assert.fail('No AI search expected'),fetchImpl:async(url,init)=>{
  if(String(url).includes('firecrawl')){sent.push('firecrawl');return new Response('{}',{status:402});}
  const body=JSON.parse(init.body);sent.push(body);return Response.json({results:LIVE});
 }});
 const rows=await search('site:linkedin.com/in/ "Berg-Holm A/S" ("Head of Procurement" OR "Indkøbschef")');
 assert.deepEqual(rows.map(row=>row.title),['Mette Holmgaard - Indkøbschef at Berg-Holm A/S','Jens Ravnkilde - Projektleder at Andetfirma ApS','Karla Tofte - formerly Entrepriseleder at Berg-Holm A/S']);
 assert.equal(rows[0].searchProvider,'perplexity');
 assert.deepEqual(sent,[{query:['Indkøbschef Berg-Holm','Head of Procurement Berg-Holm'],max_results:20,search_type:'people'}]);
 await search('site:linkedin.com/in/ "Mette Holmgaard" "Berg-Holm A/S"');
 assert.deepEqual(sent.slice(1),[{query:['Mette Holmgaard Berg-Holm'],max_results:20,search_type:'people'}]);
});

test('when the people index has nobody the web index is asked once',async()=>{
 const types=[];
 const search=createBuyerSourceSearch({},'w',{credential:async()=>{throw Error('no key');},perplexityCredential:async()=>KEY,grounded:async()=>assert.fail('No AI search expected'),fetchImpl:async(url,init)=>{const {search_type}=JSON.parse(init.body);types.push(search_type||'web');return Response.json({results:search_type?[]:LIVE.slice(0,1)});}});
 assert.equal((await search('site:linkedin.com/in/ "Mette Holmgaard" "Berg-Holm A/S"'))[0].title,'Mette Holmgaard - Indkøbschef at Berg-Holm A/S');
 assert.deepEqual(types,['people','web']);
});

test('only a people search may ask for more than twenty results',async()=>{
 const asked=[],send=options=>requestPerplexitySearch({},'w',{credential:KEY,query:'x',maxResults:50,fetchImpl:async(url,init)=>{asked.push(JSON.parse(init.body));return Response.json({results:[]});},...options});
 await send({});await send({searchType:'people'});
 assert.deepEqual(asked,[{query:'x',max_results:20},{query:'x',max_results:50,search_type:'people'}]);
});

test('the owner check runs profile searches only',async()=>{
 assert.deepEqual(await linkedinProbe({},'w',{queries:['"Berg-Holm" direktør','site:linkedin.com/company/ "x"'],without:'firecrawl'}),{results:[]});
});

test('Firecrawl is asked when the people index knows nobody at the company, and the namesakes stay when it finds nothing',async()=>{
 for(const found of [true,false]){
  const sent=[];
  const search=createBuyerSourceSearch({},'w',{credential:async()=>({apiKey:'fixture'}),perplexityCredential:async()=>KEY,grounded:async()=>assert.fail('No AI search expected'),fetchImpl:async(url,init)=>{
   if(String(url).includes('firecrawl')){sent.push('firecrawl');return Response.json({success:true,data:{web:found?[{url:'https://dk.linkedin.com/in/ida-fixture',title:'Ida Fixture - CEO - Nordlyng A/S',description:'CEO at Nordlyng A/S'}]:[]}});}
   sent.push(JSON.parse(init.body).search_type||'web');return Response.json({results:sent.at(-1)==='people'?LIVE:[]});
  }});
  const rows=await search('site:linkedin.com/in/ "Nordlyng A/S" ("CEO")');
  assert.deepEqual(sent.slice(0,2),['people','firecrawl']);
  assert.equal(rows[0].searchProvider,found?'firecrawl':'perplexity');
 }
});

test('a job title broken over two lines after a dot is still read',()=>{
 assert.equal(unbroken('**Adm.\ndirektør** for driften\n\n**Dansk**'),'**Adm. direktør** for driften\n\n**Dansk**');
 assert.equal(unbroken('**Ida**\n\n**Bo**'),'**Ida**\n\n**Bo**');
 const rows=[profile('ida-fixture','**Ida Fixture**','**Adm.','direktør**','### Experience','- **Adm.','direktør**','**Berg-Holm A/S**','March 2019 - Present')].map(row=>({...row,markdown:row.snippet}));
 assert.deepEqual(readPublicProfilePeople(rows,{company:'Berg-Holm A/S'}).people.map(({name,title})=>[name,title]),[['Ida Fixture','Adm. direktør']]);
});
