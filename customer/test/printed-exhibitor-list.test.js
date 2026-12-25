const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const M=require('../event-campaigns.js'),E=require('../discovery-engine.js');

// Fictional show and companies; the entry shape is the one measured on a real US list on 25 December 2026.
const page='https://exhibitors.musterexpo.example/';
const entry=(name,country,site,extra='')=>`[${name}](${page}#)\n${extra}**Address**\n1 Main Street\n${country}\n**Website**\n[www.${site}](https://www.${site}/)\n| 12 |`;
const list=['[Home](https://musterexpo.example/) [Register](https://musterexpo.example/register/)',
 entry('Seller Radio','Latvia','seller-radio.example'),
 entry('Anker GmbH','Germany','anker.example'),
 entry('Bergfunk Systems','United States of America','bfs-radio.example'),
 `[No Site Ltd](${page}#)\n**Address**\nUnited States of America\n**Website**\n[exhibitors.musterexpo.example](${page})`,
 entry('Cedar Towers, LLC','United States of America','cedartowers.example','Master distributor for county utilities.\n'),
 entry('Delta Link','Canada','deltalink.example'),
 entry('Eagle Utilities','United States of America','eagle.example'),
 '[Privacy](https://musterexpo.example/privacy/) [www.organiser.example](https://www.organiser.example/) [Facebook](https://www.facebook.com/muster)'].join('\n');

test('every company printed with its own website is read once, with its source',()=>{
 const rows=M.printedExhibitors(page,list);
 assert.deepEqual(rows.map(r=>r.name+'='+r.domain),['Seller Radio=seller-radio.example','Anker GmbH=anker.example','Bergfunk Systems=bfs-radio.example','Cedar Towers, LLC=cedartowers.example','Delta Link=deltalink.example','Eagle Utilities=eagle.example']);
 assert.ok(rows.every(r=>r.sourceUrl===page));
 assert.doesNotMatch(rows[2].text,/No Site/);
});
test('the table form with pictures and line breaks gives the same companies',()=>{
 const table=list.replace(/\n(?!\[)/g,'<br>').replace(/^\[(.+?)\]\((.+?#)\)/gm,'| ![$1](https://cdn.example/logo.jpg)[![toggle](https://exhibitors.musterexpo.example/plus.png)](https://exhibitors.musterexpo.example/#) [$1]($2)');
 assert.deepEqual(M.printedExhibitors(page,table).map(r=>r.name),M.printedExhibitors(page,list).map(r=>r.name));
});
test('headings can carry the names, and a website link can say Visit website',()=>{
 const body=['Alfa','Beta','Gamma','Delta','Epsilon'].map(n=>`### ${n} Corp\nBooth 4\n[Visit website](https://${n.toLowerCase()}.example/)`).join('\n');
 assert.deepEqual(M.printedExhibitors('https://show.example/exhibitors',body).map(r=>r.name),['Alfa Corp','Beta Corp','Gamma Corp','Delta Corp','Epsilon Corp']);
});
test('an ordinary page with a few outside links is not a list',()=>{
 assert.deepEqual(M.printedExhibitors(page,list.split('\n').slice(0,16).join('\n')),[]);
 assert.deepEqual(M.printedExhibitors('not a url',list),[]);assert.deepEqual(M.printedExhibitors(page,''),[]);
});
test('order: the seller is out, the event country first, then shared words',()=>{
 const rows=M.rankPrintedExhibitors(M.printedExhibitors(page,list),{country:'USA',wanted:'distributors and utilities',ownDomain:'www.seller-radio.example'});
 assert.deepEqual(rows.map(r=>r.name),['Cedar Towers, LLC','Eagle Utilities','Bergfunk Systems','Anker GmbH','Delta Link']);
});
test('list pages come from the event links; directories, PDFs, exhibitor services and a countrywide search give none',()=>{
 const event={id:'e',name:'Muster Expo',country:'United States',audienceMode:'both',sourceUrls:[page,'https://musterexpo.example/exhibitor-application/','https://musterexpo.example/exhibitor-list.pdf','https://www.f.example/f-exhibitors/list-of-exhibitors/','https://musterexpo.example/speakers/'].join('\n')};
 assert.deepEqual(M.printedListPages(event),[page]);
 assert.deepEqual(M.printedListPages({...event,audienceMode:'outside'}),[]);
});

const ui=fs.readFileSync(path.join(__dirname,'../discovery-ui.js'),'utf8'),start=ui.indexOf('async function printedListMentions('),source=ui.slice(start,ui.indexOf('\n}\n',start)+2);
function run(replies){
 const calls=[],discovery={providerFallbacks:[]};
 const context=vm.createContext({window:{LeadIntelEventCampaigns:M},discovery,URL,INTELLIGENCE_PROXY:'https://proxy.example',DISCOVERY_REQUEST_TIMEOUT_MS:1000,canonicalDomain:E.canonicalDomain,
  withDiscoveryDeadline:operation=>operation(undefined),fetchDiscoveryResource:async(_,init)=>{const body=JSON.parse(init.body);calls.push(body);const reply=replies[calls.length-1];if(reply instanceof Error)throw reply;return {ok:reply.status===200,status:reply.status,json:async()=>reply.body};}});
 vm.runInContext(source,context);
 return context.printedListMentions({id:'e',country:'United States',audienceMode:'participants',sourceUrls:page},'United States',3,{aborted:false},{website:'https://seller-radio.example',idealCustomer:'utilities'}).then(rows=>({rows:JSON.parse(JSON.stringify(rows)),calls,discovery}));
}
const good={status:200,body:{success:true,data:{markdown:list}}};
test('the free direct read is enough when it shows the list, and carries the printed website',async()=>{
 const {rows,calls,discovery}=await run([good]);
 assert.equal(calls.length,1);assert.equal(calls[0].exhibitorList,true);assert.equal(rows.length,3);assert.equal(discovery.providerFallbacks.length,0);
 assert.deepEqual(rows[0],{company:'Cedar Towers, LLC',market:'United States',sourceUrl:page,printedDomain:'cedartowers.example'});
});
test('a refused direct read asks the ordinary route; an unreadable list is recorded, never shown as empty',async()=>{
 const second=await run([{status:422,body:{}},good]);assert.equal(second.calls.length,2);assert.equal(second.calls[1].exhibitorList,undefined);assert.equal(second.rows.length,3);
 const none=await run([{status:422,body:{}},Object.assign(new Error('busy'),{status:502})]);
 assert.deepEqual(none.rows,[]);assert.deepEqual(JSON.parse(JSON.stringify(none.discovery.providerFallbacks)),[{queryId:'event-exhibitor-list',status:502}]);
});

const now=new Date().toISOString(),text='Bergfunk Systems designs radio networks for utilities in the United States. Our offices are in Denver, Colorado and we build networks for county agencies across the country.';
const rowsFor=listedBy=>{
 const query=E.buildCandidateVerificationQueries([{domain:'bfs-radio.example',company:'Bergfunk Systems',market:'United States',sourceUrl:page,...(listedBy?{listedBy}:{})}],{},{},1,{includeIndependent:false})[0];
 return E.normalizeCompanySearchResults({results:[{url:'https://www.bfs-radio.example/',title:'Radio networks',markdown:text,sourceRead:true,verifiedAt:now}]},query).map(row=>({...row,verifiedAt:now}));
};
test('a printed name and website pair is kept although the name differs from the address; without it, it is not',()=>{
 const find=rows=>E.buildPotentialCompanyCandidates(rows,{priorityOffers:'radio links',idealCustomer:'utilities'},{},[],5);
 assert.equal(find(rowsFor('')).length,0);
 const [kept]=find(rowsFor(page));assert.equal(kept.company,'Bergfunk Systems');assert.equal(kept.domain,'bfs-radio.example');
 const saved=E.normalizeDiscoveryState({potentialMatches:[kept]}).potentialMatches[0];
 assert.ok(saved.evidence.some(e=>e.listedBy===page&&e.listedName==='Bergfunk Systems'));
});
test('the pair proves nothing for another company, or when the page is the company speaking for itself',()=>{
 const find=rows=>E.buildPotentialCompanyCandidates(rows,{priorityOffers:'radio links'},{},[],5);
 assert.equal(find(rowsFor(page).map(r=>({...r,company:'Other Firm'}))).length,0);
 assert.equal(find(rowsFor('https://www.bfs-radio.example/partners')).length,0);
});
