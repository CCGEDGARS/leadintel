import test from 'node:test';
import assert from 'node:assert/strict';
import {buyerJobsFixture,workspaceId} from './buyer-research-jobs-fixture.mjs';
import {marketMapPage,recordMarketMap} from '../src/company-market-map.js';
import {accountsOf,companyAccounts,readAccounts,runCompanyAccounts} from '../src/company-accounts.js';

// The shape is that of a filed Danish XBRL file; the company, its numbers and its register number are invented.
const NOW=Date.parse('2026-12-26T12:00:00Z'),DAY=864e5,CVR='11223344',PERIOD={cvr:CVR,from:'2025-01-01',to:'2025-12-31'};
const context=(id,start,end,extra='')=>`<xbrli:context id="${id}"><xbrli:entity><xbrli:identifier scheme="http://www.dcca.dk/cvr">${CVR}</xbrli:identifier></xbrli:entity><xbrli:period>${start?`<xbrli:startDate>${start}</xbrli:startDate><xbrli:endDate>${end}</xbrli:endDate>`:`<xbrli:instant>${end}</xbrli:instant>`}</xbrli:period>${extra}</xbrli:context>`;
const money=(tag,ref,value,unit='dkk')=>`<c:${tag} decimals="0" contextRef="${ref}" unitRef="${unit}">${value}</c:${tag}>`;
const xml=(facts,number=CVR)=>`<?xml version="1.0" encoding="UTF-8"?><xbrli:xbrl xmlns:xbrli="x" xmlns:c="c" xmlns:e="e">
${context('old','2001-01-01','2001-12-31')}${context('now','2025-01-01','2025-12-31')}${context('before','2024-01-01','2024-12-31')}${context('end','','2025-12-31')}
${context('part','','2025-12-31','<xbrli:scenario><xbrldi:explicitMember dimension="c:ClassesOfEquityDimension">c:ContributedCapitalMember</xbrldi:explicitMember></xbrli:scenario>')}
<xbrli:unit id="dkk"><xbrli:measure>iso4217:DKK</xbrli:measure></xbrli:unit><xbrli:unit id="eur"><xbrli:measure>iso4217:EUR</xbrli:measure></xbrli:unit><xbrli:unit id="n"><xbrli:measure>xbrli:pure</xbrli:measure></xbrli:unit>
<e:IdentificationNumberCvrOfReportingEntity contextRef="now">${number}</e:IdentificationNumberCvrOfReportingEntity>${facts}</xbrli:xbrl>`;
const FACTS=[money('GrossProfitLoss','old','777000'),money('GrossProfitLoss','now','8100200'),money('GrossProfitLoss','before','7400100'),money('ProfitLoss','now','-310400'),money('ProfitLoss','now','-310400'),
 money('Equity','part','500000'),money('Equity','end','2900700'),money('AverageNumberOfEmployees','now','17','n')].join('\n');

test('figures come from the reporting year and the year before, never from an older year or a part of a figure',()=>{
 assert.deepEqual(readAccounts(xml(FACTS),PERIOD),[{from:'2025-01-01',to:'2025-12-31',gross:8100200,currency:'DKK',result:-310400,equity:2900700,staff:17},{from:'2024-01-01',to:'2024-12-31',gross:7400100,currency:'DKK'}]);
});
test('a figure the file gives twice with two values, or without a currency, is left out',()=>{
 const [year]=readAccounts(xml(FACTS+money('Revenue','now','50000000')+money('Revenue','now','90000000')+money('GrossResult','before','1','n')),PERIOD);
 assert.ok(!('revenue' in year));assert.equal(year.gross,8100200);
 assert.equal(readAccounts(xml(money('Revenue','now','40000000','eur')),PERIOD)[0].currency,'EUR');
 assert.equal(readAccounts(xml(money('Revenue','now','40000000','n')),PERIOD).length,0);
});
test('a quarter that ends with the year before is not mixed into that year',()=>{
 const quarter=context('quarter','2024-10-01','2024-12-31'),year=money('GrossProfitLoss','before','7400100');
 for(const facts of [year+money('AverageNumberOfEmployees','quarter','9','n'),money('AverageNumberOfEmployees','quarter','9','n')+year])
  assert.deepEqual(readAccounts(xml(quarter+facts),PERIOD),[{from:'2024-01-01',to:'2024-12-31',gross:7400100,currency:'DKK'}]);
});
test('a file without readable figures is opened once and not again',async()=>{
 const s=service({[CVR]:[filed(CVR)]},xml('')),row=await companyAccounts(CVR,{fetcher:s.fetcher,now:NOW});assert.equal(row.status,'unread');
 assert.equal((await companyAccounts(CVR,{fetcher:s.fetcher,now:NOW+90*DAY,old:row})).status,'unread');
 assert.equal(s.asked.filter(url=>!url.includes('_search')).length,1);
});
test('a file of another company gives nothing',()=>assert.equal(readAccounts(xml(FACTS,'99887766'),PERIOD),null));

const file=name=>'http://regnskaber.virk.dk/1/'+name;
const filed=(cvr,{year='2025',at=year==='2025'?'2026-06-20T08:00:00Z':'2025-06-20T08:00:00Z',files=['a.xhtml','a.xml']}={})=>({_source:{cvrNummer:Number(cvr),offentliggoerelsestype:'regnskab',offentliggoerelsesTidspunkt:at,regnskab:{regnskabsperiode:{startDato:year+'-01-01',slutDato:year+'-12-31'}},
 dokumenter:files.map(f=>({dokumentUrl:/^http/.test(f)?f:file(f),dokumentMimeType:f.endsWith('.pdf')?'application/pdf':f.endsWith('.xhtml')?'application/xhtml+xml':'application/xml',dokumentType:'AARSRAPPORT'}))}});
// Answers by register number (a list of filings or a status) and counts what is asked and whether two calls overlap.
const service=(answers,body=xml(FACTS))=>{
 const asked=[];let open=0,most=0;
 const fetcher=async url=>{
  asked.push(url);most=Math.max(most,++open);await new Promise(r=>setTimeout(r,1));open--;
  const answer=url.includes('_search')?answers[url.match(/cvrNummer:(\d+)/)[1]]??[]:body;
  return typeof answer==='number'?new Response('',{status:answer}):new Response(typeof answer==='string'?answer:JSON.stringify({hits:{hits:answer}}));
 };
 return {fetcher,asked,most:()=>most};
};
test('the latest filed year is opened, and a file read before is not asked for again',async()=>{
 const s=service({[CVR]:[filed(CVR,{year:'2024',files:['old.xml']}),filed(CVR)]}),row=await companyAccounts(CVR,{fetcher:s.fetcher,now:NOW});
 assert.equal(row.status,'read');assert.deepEqual(row.source,{url:file('a.xhtml'),filedAt:'2026-06-20'});assert.deepEqual(s.asked.slice(1),[file('a.xml')]);
 const again=await companyAccounts(CVR,{fetcher:s.fetcher,now:NOW+90*DAY,old:{...row,failure:'HTTP 503',failedAt:'x'}});assert.ok(!('failure' in again));
 assert.deepEqual(again.years,row.years);assert.equal(s.asked.length,3,'only the list of filings was asked for');
});
test('no filing means none, a document without data is named, and an address elsewhere is never opened',async()=>{
 const s=service({'11111111':[],'22222222':[filed('22222222',{files:['b.pdf']})],'33333333':[filed('33333333',{files:['https://elsewhere.example/a.xml',file('x'.repeat(400)+'.xml')]})]});
 assert.equal((await companyAccounts('11111111',{fetcher:s.fetcher,now:NOW})).status,'none');
 const document=await companyAccounts('22222222',{fetcher:s.fetcher,now:NOW});assert.equal(document.status,'file_only');assert.equal(document.source.url,file('b.pdf'));
 assert.equal((await companyAccounts('33333333',{fetcher:s.fetcher,now:NOW})).status,'unread');
 assert.ok(s.asked.every(url=>url.includes('_search')));
});

async function map(t,companies){
 const f=await buyerJobsFixture(t);
 await recordMarketMap(f.env,workspaceId,'l1',{name:'L',markets:['Denmark'],profiles:[{id:'icp-core'}]},{seen:[],reviews:[],results:companies.map(([domain,cvr,score=85],i)=>({domain,company:'Firma '+i,score,checkedAt:'2026-12-20T10:00:00Z',...(cvr?{register:{registry:cvr.includes(':')?cvr.split(':')[0]:'DK-CVR',id:cvr.split(':').pop(),ownerConfirmed:true}}:{})}))});
 f.DB.raw.prepare("INSERT INTO company_lists(id,workspace_id,requested_by,session_hash,status,input_json,state_json,updated_at) VALUES('l1',?,?,'x','complete','{}','{}','2026-12-20 10:00:00')").run(workspaceId,f.users.owner.id);
 return {f,rows:()=>f.DB.raw.prepare('SELECT * FROM company_accounts ORDER BY cvr').all().map(r=>({...r,row:JSON.parse(r.row_json)}))};
}
test('the hourly run asks for kept Danish companies one at a time, and the company map shows what they filed',async t=>{
 const {f,rows}=await map(t,[['a.example',CVR,90],['b.example','11111111',84],['c.example','',88],['d.example','DE-HR:55667788',86]]),s=service({[CVR]:[filed(CVR)]});
 const result=await runCompanyAccounts(f.env,{now:NOW,fetcher:s.fetcher});
 assert.deepEqual({read:result.read,none:result.none,due:result.due,stored:result.stored},{read:1,none:1,due:2,stored:2});assert.equal(s.most(),1,'never two calls at once');
 assert.ok(rows().every(r=>r.row_json.length<1000&&!/Firma|example|workspace/.test(r.row_json)),'a shared row says nothing about the customer who has the company');
 const shown=Object.fromEntries((await marketMapPage(f.env,workspaceId,'Denmark')).companies.map(c=>[c.domain,c.accounts]));
 assert.equal(shown['a.example'].years[0].gross,8100200);assert.equal(shown['a.example'].url,file('a.xhtml'));assert.equal(shown['b.example'].none,true);
 assert.equal(shown['c.example'],undefined);assert.equal(shown['d.example'],undefined);
 assert.equal((await accountsOf(f.env,'another-workspace',['a.example'])).size,0);
 const calls=s.asked.length;await runCompanyAccounts(f.env,{now:NOW+DAY,fetcher:s.fetcher});assert.equal(s.asked.length,calls,'nobody is asked for again the next day');
});
test('a refusal stops the reading for a month; two companies without an answer end the run',async t=>{
 const {f,rows}=await map(t,[['a.example',CVR,90],['b.example','11111111',84],['c.example','22222222',83]]);
 let s=service({[CVR]:503,'11111111':503});assert.equal((await runCompanyAccounts(f.env,{now:NOW,fetcher:s.fetcher})).unanswered,2);assert.equal(s.asked.length,2);
 assert.equal(rows()[0].row.failure,'HTTP 503');assert.equal((await accountsOf(f.env,workspaceId,['a.example'])).size,0,'silence is not shown as "none filed"');
 s=service({'22222222':403});await runCompanyAccounts(f.env,{now:NOW,fetcher:s.fetcher});assert.equal(s.asked.length,1);
 s=service({[CVR]:[filed(CVR)]});assert.equal((await runCompanyAccounts(f.env,{now:NOW+10*DAY,fetcher:s.fetcher})).refused,'waiting');assert.equal(s.asked.length,0);
 assert.equal((await runCompanyAccounts(f.env,{now:NOW+31*DAY,fetcher:s.fetcher})).read,1);
});
