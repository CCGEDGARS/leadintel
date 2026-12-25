import test from 'node:test';
import assert from 'node:assert/strict';
import {buyerJobsFixture,workspaceId} from './buyer-research-jobs-fixture.mjs';
import {createCopilotResearchJob,readCopilotResearchJob,runCopilotResearchJobs} from '../src/copilot-research-jobs.js';
import {fetchDirectPublicPage} from '../src/service-integrations.js';
import * as P from '../src/copilot-research-plan.js';
import * as S from '../src/copilot-research-sources.js';

// Fictional show and companies; the entry shape is the one measured on a real US list on 25 December 2026.
const LIST='https://exhibitors.radio-expo.example/';
const NAMES=[...Array.from({length:120},(_,i)=>`Company ${String.fromCharCode(65+Math.floor(i/6))}${i}`),'West Tower Supply, Inc.','Nordic Radio'];
const site=name=>name.toLowerCase().replace(/[^a-z0-9]+/g,'')+'.example';
const about=name=>name.startsWith('West')?'Wholesale of wireless network products from many makers. ':'Land mobile radio products. '.repeat(18);
const entry=(name,i)=>`[${name}](${LIST}#)\n${about(name)}\n**Address**\n1 Main Street\nUnited States of America\n**Website**\n[www.${site(name)}](https://www.${site(name)}/)\n| ${1000+i} |`;
const FULL='[Home](https://radio-expo.example/)\n'+NAMES.map(entry).join('\n');
const QUESTION='Which US trade show should Nordic Radio attend in 2027, who exhibits there, and which public buyers outside the hall should they meet?';
const PLAN={personName:'',companyName:'Nordic Radio',companyDomain:'rival.example',role:'',publicBuyers:{country:'United States',terms:['microwave radio']},parts:[
 {question:'Who exhibits at Radio Expo 2027?',queries:['Radio Expo 2027 exhibitor list']},{question:'Which counties plan to buy microwave radio links?',queries:['county microwave radio plan']}]};

async function run(t,extra={}){
 const f=await buyerJobsFixture(t),conversationId=crypto.randomUUID(),log={searches:[],reads:[],lists:0,asked:null,review:null,evidence:null};
 f.DB.raw.prepare('INSERT INTO copilot_conversations(id,workspace_id,created_by,title) VALUES(?,?,?,?)').run(conversationId,workspaceId,f.users.owner.id,'Research');
 const services={
  plan:async()=>PLAN,
  search:async query=>{log.searches.push(query);const n=log.searches.length;
   if(/exhibitor list/.test(query))return {results:[{url:LIST,title:'Exhibitors',description:'All exhibitors'}]};
   if(/West Tower/.test(query))return {results:[{url:'https://dealers.example/nordic',title:'Dealers',description:'Dealers'}]};
   return {results:[{url:`https://portal${n}.example/bid`,title:'Portal',description:'Repeated bid'},{url:`https://county${n}.example.gov/bid`,title:'County',description:'County bid'}]};},
  read:async url=>{log.reads.push(url);
   if(url===LIST)return {url,title:'Radio Expo exhibitors',markdown:FULL.slice(0,60000)};
   if(url==='https://rival.example/')return {url,title:'Rival Links',markdown:'Rival Links builds microwave links for every carrier in the country.'};
   return {url,title:'Page',markdown:url.includes('dealers')?'Nordic Radio products are sold by West Tower Supply in all states.':'The county plans $1,890,000 for microwave radio replacement in 2027.'};},
  readList:async()=>{log.lists++;return {data:{markdown:FULL}};},
  extract:async prompt=>({quotes:[prompt.page.text],links:[]}),
  exhibitors:async prompt=>{log.asked=prompt;const at=name=>NAMES.indexOf(name)+1;return {relevant:[at('West Tower Supply, Inc.'),at('Nordic Radio'),9999],check:[at('West Tower Supply, Inc.')]};},
  review:async prompt=>{log.review=prompt;return {parts:prompt.parts.map(part=>({id:part.id,status:'answered',missing:''})),queries:[],reads:[]};},
  answer:async evidence=>{log.evidence=evidence;return {answer:'Go [1].',research_status:'complete',synthesis_completed:true};},...extra};
 const job=await createCopilotResearchJob(f.env,{workspaceId,conversationId,userId:f.users.owner.id,sessionHash:f.users.owner.sessionTokenHash,question:QUESTION,conversation:[],screen:{step:1}});
 let row;for(let i=0;i<14;i++){await runCopilotResearchJobs(f.env,{jobId:job.id,services});row=await readCopilotResearchJob(f.env,workspaceId,job.id);if(!['queued','running'].includes(row.status))break;}
 return {row,log,state:JSON.parse(f.DB.raw.prepare('SELECT state_json FROM copilot_research_jobs WHERE id=?').get(job.id).state_json)};
}

test('the whole exhibitor list reaches the answer with booths, also the part after the ordinary page limit',async t=>{
 assert.ok(FULL.length>65000&&!FULL.slice(0,60000).includes('West Tower'));
 const {row,log}=await run(t);assert.equal(row.status,'complete',JSON.stringify([row.label,row.answer]));
 assert.equal(log.lists,1);assert.equal(log.asked.exhibitors.length,NAMES.length);assert.equal(log.asked.subject_company,'Nordic Radio');
 const source=log.evidence.results.find(item=>item.exhibitors);assert.equal(source.exhibitors,NAMES.length);
 assert.match(source.description,/Most relevant[^]*West Tower Supply, Inc\. \| booth 1120 \| westtowersupplyinc\.example \| [^\n]*Wholesale/);
 for(const name of NAMES)assert.ok(source.description.includes(name),name);
 assert.ok(source.description.length<=S.LIST_LIMITS.sourceChars);
 const reviewed=log.review.sources.find(item=>item.url===LIST);assert.ok(reviewed.text.includes('Company T119'));
});

test('an exhibitor that may already sell the company is searched, and the match with another source is named by code',async t=>{
 const {log,state}=await run(t);
 assert.ok(log.searches.includes('West Tower Supply, Inc. Nordic Radio distributor products'));
 const match=log.evidence.exhibitors_named_elsewhere.find(item=>item.name==='West Tower Supply, Inc.');
 assert.equal(match.booth,'1120');assert.ok(match.named_in.every(id=>/dealers\.example/.test(log.evidence.results[id-1].url)));
 assert.equal(state.plan.exhibitors.rows[0].entry,undefined,'the entries are not kept after sorting');
});

test('a failing sort or a failing second read keeps the list that was read',async t=>{
 const {row,log}=await run(t,{exhibitors:async()=>{throw Error('down');},readList:async()=>{throw Error('refused');}});
 assert.equal(row.status,'complete');const source=log.evidence.results.find(item=>item.exhibitors);
 assert.ok(source.exhibitors>50&&source.exhibitors<NAMES.length);assert.match(source.description,/Company A0 \| booth 1000/);
});

test('US public buyers are searched in each kind of public paper, the buyer\'s own site read first',async t=>{
 const {log}=await run(t),wanted=S.publicBuyerQueries({terms:['microwave radio']});
 for(const query of wanted)assert.ok(log.searches.includes(query),query);
 for(const word of ['request for proposals','capital improvement plan','board approves','bid'])assert.ok(wanted.some(query=>query.includes(word)));
 const paper=log.searches.indexOf(wanted[0])+1,reads=log.reads;
 assert.ok(reads.indexOf(`https://county${paper}.example.gov/bid`)<reads.indexOf(`https://portal${paper}.example/bid`));
 assert.ok(log.evidence.today);
});

test('no fixed US searches for another country, no terms, or a question without public buyers',()=>{
 for(const publicBuyers of [undefined,{country:'Denmark',terms:['steel hall']},{country:'US',terms:[]},{country:'',terms:['radio']}])assert.equal(S.publicBuyerPlan({publicBuyers}),null);
 assert.deepEqual(S.publicBuyerPlan({publicBuyers:{country:'USA',terms:['Steel Bridge','steel bridge','x','y']}}),{country:'US',terms:['steel bridge','x']});
 assert.ok(S.publicBuyerQueries({terms:['steel bridge']},new Date('2028-05-01')).every(query=>/2028|2029/.test(query)));
});

test('a guessed website that never names the company is not evidence about it',async t=>{
 const {log,state}=await run(t);assert.ok(log.reads.includes('https://rival.example/'));
 assert.ok(!log.evidence.results.some(source=>source.url==='https://rival.example/'));assert.equal(state.target.companyDomain,'');
 assert.equal(S.namesCompany('Welcome to SAFTEHNIKA','SAF Tehnika'),true);assert.equal(S.namesCompany('We are safe','SAF Tehnika'),false);
});

test('a page with a few partner links is not an exhibitor list, and booths are read in both printed forms',()=>{
 const few=NAMES.slice(0,8).map(entry).join('\n').replaceAll(LIST,'https://maker.example/partners');
 assert.deepEqual(S.exhibitorRows('https://maker.example/partners',few),[]);
 assert.equal(S.exhibitorRows(LIST,NAMES.slice(0,8).map(entry).join('\n')).length,8);
 const labelled=S.exhibitorRows('https://show.example/exhibitors',['Alfa','Beta','Gamma','Delta','Epsilon'].map((name,i)=>`### ${name} Corp\nBooth: A-1${i}\n[Visit website](https://${name.toLowerCase()}.example/)`).join('\n'));
 assert.deepEqual(labelled.map(row=>row.booth),['A-10','A-11','A-12','A-13','A-14']);
});

test('a long document is offered to the model by relevance, and a passage deep inside it still counts',()=>{
 const deep='Emergency Services replaces the microwave radio backhaul for $2,400,000 in fiscal year 2028.',body='Cover page. '+'Roads and parks program text. '.repeat(6000)+deep+' More text. '.repeat(4000);
 const plan=P.readPlan({parts:[{question:'Which counties plan microwave radio replacement?',queries:['x']}]});plan.publicBuyers={terms:['microwave radio']};
 const prompt=JSON.parse(P.extractPrompt({plan,url:'https://county.example.gov/cip.pdf',title:'CIP',body,links:[]}));
 assert.ok(prompt.page.text.length<=S.PROMPT_CHARS);assert.ok(prompt.page.text.startsWith('Cover page.'));assert.ok(prompt.page.text.includes('microwave radio backhaul'));
 assert.equal(P.pageNotes({quotes:[deep]},body,plan),deep);
});

function pdf(pages){
 const objects=['<< /Type /Catalog /Pages 2 0 R >>',`<< /Type /Pages /Count ${pages} /Kids [${Array.from({length:pages},(_,i)=>`${4+i*2} 0 R`).join(' ')}] >>`,'<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];
 for(let i=0;i<pages;i++){const stream=`BT /F1 12 Tf 40 100 Td (Budget page ${i+1}) Tj ET`;objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 200] /Resources << /Font << /F1 3 0 R >> >> /Contents ${5+i*2} 0 R >>`,`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);}
 let out='%PDF-1.4\n';const at=[];objects.forEach((object,i)=>{at.push(out.length);out+=`${i+1} 0 obj\n${object}\nendobj\n`;});const start=out.length;
 return Buffer.from(out+`xref\n0 ${objects.length+1}\n0000000000 65535 f \n`+at.map(n=>String(n).padStart(10,'0')+' 00000 n \n').join('')+`trailer\n<< /Size ${objects.length+1} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF`);
}
test('a budget of more than 40 pages is read for a question and says how far; other callers still refuse it',async t=>{
 let pages=60;t.mock.method(globalThis,'fetch',async()=>new Response(pdf(pages),{headers:{'Content-Type':'application/pdf'}}));
 const url='https://county.example.gov/cip.pdf';await assert.rejects(fetchDirectPublicPage(url),/40-page/);
 const whole=await fetchDirectPublicPage(url,{longDocument:true});assert.match(whole.data.markdown,/Budget page 60/);assert.equal(whole.data.metadata.title,'cip.pdf');
 pages=170;const part=await fetchDirectPublicPage(url,{longDocument:true});assert.match(part.data.markdown,/Budget page 150/);assert.doesNotMatch(part.data.markdown,/Budget page 151/);assert.match(part.data.metadata.title,/pages 1 to 150 of 170 read/);
});

// The shape of a footer that a page note dropped on 25 December 2026; the companies are fictional.
test('the country of a seller printed in the footer reaches the review and the answer',async t=>{
 const footer='Nordic Radio links are in stock.\n[+44 (0)1635 000000](tel:+441635000000)\nWest Tower Supply Ltd is a distributor, operating across the UK and Ireland.\nRegistered in England & Wales\nRegistered Office: 1 Kennet Side, Newbury, RG14 5PX';
 const {log}=await run(t,{read:async url=>url===LIST?{url,title:'Exhibitors',markdown:FULL.slice(0,60000)}:{url,title:'Page',markdown:url.includes('dealers')?footer:'The county plans $1,890,000 for microwave radio replacement in 2027.'},
  extract:async prompt=>({quotes:[prompt.page.text.split('\n')[0]],links:[]})});
 for(const text of [log.review.sources.find(item=>item.url.includes('dealers')).text,log.evidence.results.find(item=>item.url.includes('dealers')).description]){
  assert.match(text,/Registered Office: 1 Kennet Side, Newbury, RG14 5PX/);assert.match(text,/operating across the UK and Ireland/);assert.match(text,/country code \+44\b/);assert.match(text,/Nordic Radio links are in stock/);
 }
});
test('a printed base is copied only where a page prints one',()=>{
 const base=(body,url='https://dealer.example/')=>S.printedBase(url,body);
 assert.match(base('West Tower\n12 Main Street, Plano, TX 75074'),/Plano, TX 75074/);
 assert.match(base('2395 Meadow Blvd.\nMississauga, Ontario L5N 7W6'),/Ontario L5N 7W6/);
 assert.match(base('[Call](tel:+19205550100)'),/country code \+1\./);assert.match(base('Tel. +371 67000000'),/country code \+371\./);
 assert.equal(base('Radios operating in the 11 GHz band, based in part on open standards. Order 12345.'),'');
 assert.equal(base('12 Main Street, Plano, TX 75074','https://county.example.gov/bid'),'');assert.equal(base('12 Main Street, Plano, TX 75074','https://dealer.example/list.pdf'),'');
});
test('the report keeps a decision apart from the purchase it pays for, and a partner in its own country',()=>{
 assert.match(P.REPORT_SYSTEM,/request for reimbursement are different decisions/);assert.match(P.REPORT_SYSTEM,/based elsewhere counts for that country only when a source says/);
 assert.match(P.EXTRACT_SYSTEM,/exactly what was voted on or approved/);assert.match(P.REVIEW_SYSTEM,/country it is based in or sells to/);
});
