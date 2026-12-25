import test from 'node:test';
import assert from 'node:assert/strict';
import {buildCompanyBrief,briefPageCandidates,ownershipSignals,validateBrief} from '../src/website-company-brief.js';

// Benchmark docs/benchmarks/exaco-com-2026-11-30.md, Step 2. Page text and search excerpts as read on
// 30 November 2026 (shortened). The namesake row is the kind of noise the benchmark lists as a trap.
const home={url:'https://exaco.com/',text:'Premium European Greenhouses - EXACO. Exaco is the exclusive U.S. distributor of Janssens, Riga and Alton greenhouses. Visit our Austin-area showroom with 14 models.',links:['https://exaco.com/history/','https://exaco.com/meet-our-staff/','https://exaco.com/contact-us/','https://exaco.com/product_category/greenhouses/','https://facebook.com/exaco']};
const pages={
 'https://exaco.com/history/':'## About Exaco\n\nAs the founder of Exaco, Andrew Cook has made it his mission to bring European gardening culture to North America. Exaco sells to retailers in all 50 states and most Canadian provinces.',
 'https://exaco.com/meet-our-staff/':'Exaco, a small family-run business started in 1988, prides itself on providing individualized service.',
 'https://exaco.com/contact-us/':'EXACO Trading Co. 16001 Impact Way, Pflugerville, TX 78660. Toll free (877) 760-8500 · Local (512) 407-8500'
};
const searchRows=[
 {url:'https://www.linkedin.com/posts/ryan-sullivan-b2253a1_northparkgroup-arcadiaglasshouse-exaco-activity-7466171506268598272-HuVH',title:"RYAN SULLIVAN's Post",description:'North Park Group portfolio company Arcadia GlassHouse has acquired Exaco Trading Co — a leading greenhouse distribution business based in Austin'},
 {url:'https://www.execo.com/news/acquisition',title:'Execo acquires legal workflow startup',description:'Execo announced the acquisition of a document platform.'},
 {url:'https://communityimpact.com/pflugerville-hutto/business/greenhouse-wholesaler-exaco-trading-co-opens-showroom-in-pflugerville/',title:'Greenhouse wholesaler Exaco Trading Co. opens showroom',description:'Exaco opened a showroom in Pflugerville.'}
];
const company={name:'EXACO',domain:'exaco.com'};
const services=ai=>({read:async url=>({data:{markdown:pages[url]||''}}),publicIndex:async()=>searchRows,timeoutMs:5000,...(ai?{}:{})});

test('official about, team and contact pages are chosen from homepage links on the same domain',()=>{
 assert.deepEqual(briefPageCandidates(home.url,home.links,'exaco.com'),['https://exaco.com/history/','https://exaco.com/meet-our-staff/','https://exaco.com/contact-us/']);
});

test('ownership excerpts must name the exact company; namesakes are dropped',()=>{
 const urls=ownershipSignals(searchRows,'EXACO').map(row=>row.url);
 assert.equal(urls.length,1);assert.match(urls[0],/ryan-sullivan/);
});

test('the brief keeps only fields whose quote appears in the cited source and records the acquisition',async()=>{
 let prompt='';
 const ai={generate:async options=>{prompt=options.prompt;const id=url=>prompt.match(new RegExp('\\[(S\\d+)\\] '+url.replace(/[.*+?^${}()|[\]\\/]/g,'\\$&')))[1];
  return {text:JSON.stringify({
   whatTheyDo:{text:'Exclusive US distributor of European greenhouses (Janssens, Riga, Alton).',source:id('https://exaco.com/'),quote:'exclusive U.S. distributor of Janssens, Riga and Alton greenhouses'},
   businessModel:{text:'Sells to retailers in all 50 states and most Canadian provinces; showroom near Austin.',source:id('https://exaco.com/history/'),quote:'sells to retailers in all 50 states and most Canadian provinces'},
   size:{text:'Small family-run business.',source:id('https://exaco.com/meet-our-staff/'),quote:'a small family-run business started in 1988'},
   founded:{text:'1988',source:id('https://exaco.com/meet-our-staff/'),quote:'started in 1988'},
   headquarters:{text:'16001 Impact Way, Pflugerville, TX 78660',source:id('https://exaco.com/contact-us/'),quote:'16001 Impact Way, Pflugerville, TX 78660'},
   phones:{text:'(877) 760-8500, (512) 407-8500',source:id('https://exaco.com/contact-us/'),quote:'Toll free (877) 760-8500 · Local (512) 407-8500'},
   ownership:{text:'Acquired by Arcadia GlassHouse, a North Park Group portfolio company.',source:id('https://www.linkedin.com/posts/ryan-sullivan'),quote:'Arcadia GlassHouse has acquired Exaco Trading Co'}
  })};}};
 const brief=await buildCompanyBrief({},'ws',{company,homepage:home,metered:true,ai,signal:new AbortController().signal,services:services()});
 assert.equal(brief.status,'complete');
 assert.deepEqual(Object.keys(brief.fields).sort(),['businessModel','founded','headquarters','ownership','phones','size','whatTheyDo']);
 assert.match(brief.fields.ownership.text,/Arcadia GlassHouse/);assert.match(brief.fields.ownership.url,/linkedin\.com\/posts\/ryan-sullivan/);
 assert.ok(!prompt.includes('execo.com'),'namesake excerpt never reaches the model');
 assert.ok(brief.receipts.some(r=>r.provider==='public_index'&&r.status==='succeeded'));
});

test('invented quotes and ownership claims about another company are discarded',()=>{
 const sources=[{id:'S1',url:'https://exaco.com/',text:'Exaco sells greenhouses.',kind:'official_page'},{id:'S2',url:'https://x.example/',text:'Arcadia GlassHouse expands in Ohio.',kind:'search_excerpt'}];
 const fields=validateBrief({whatTheyDo:{text:'Sells greenhouses',source:'S1',quote:'Exaco sells greenhouses'},size:{text:'500 staff',source:'S1',quote:'employs 500 people'},ownership:{text:'Owned by Arcadia',source:'S2',quote:'Arcadia GlassHouse expands in Ohio'}},sources,company);
 assert.deepEqual(Object.keys(fields),['whatTheyDo']);
});

test('without an AI engine the brief reports the gap and still lists ownership search results',async()=>{
 const brief=await buildCompanyBrief({},'ws',{company,homepage:home,metered:true,ai:null,signal:new AbortController().signal,services:services()});
 assert.equal(brief.status,'partial');assert.equal(brief.ownershipSignals.length,1);
 assert.ok(brief.gaps.some(gap=>/Connect an AI engine/.test(gap)));
});

// Live run 30 Nov 2026: LinkedIn profiles at "Exaco Sp. z o.o." (Poland) were accepted as EXACO (Texas) staff.
test('a profile employer with a different legal form than the official pages is a namesake',async()=>{
 const {readPublicProfilePeople,officialLegalForms}=await import('../src/public-profile-people.js');
 await import('../../customer/discovery-engine.js');const D=globalThis.LeadIntelDiscovery;
 const cand={company:'EXACO',domain:'exaco.com'};
 const official={url:'https://exaco.com/contact-us/',sourceRead:true,markdown:'EXACO Trading Co. 16001 Impact Way, Pflugerville, TX 78660'};
 const profile=(name,employer,role)=>({url:'https://www.linkedin.com/in/'+name.toLowerCase().replace(/\s+/g,'-')+'-1',title:name+' - '+role+' | LinkedIn',sourceRead:true,markdown:'# '+name+'\n\n- **'+role+'**\n**'+employer+'**\nMarch 2014 - Present\n'});
 assert.deepEqual([...officialLegalForms([official],cand,D)],['co']);
 const rows=[official,profile('Maciej Krasuski','Exaco Sp. z o.o.','CEO'),profile('Scott Richey','Exaco','General Manager')];
 assert.deepEqual(readPublicProfilePeople(rows,cand,{D}).people.map(p=>p.name),['Scott Richey']);
 assert.deepEqual(readPublicProfilePeople(rows.slice(1),cand,{D}).people.map(p=>p.name),['Maciej Krasuski','Scott Richey'],'without official pages the form is unknown and nothing changes');
});

test('Norwegian and Swedish official pages are recognized (Ercon focus, 3 Dec: om-oss, ansatte, medarbetare, kontakt-oss)',()=>{
 const no=['https://smed.no/om-oss/','https://smed.no/ansatte/','https://smed.no/kontakt-oss/','https://smed.no/prosjekter/'];
 assert.deepEqual(briefPageCandidates('https://smed.no/',no,'smed.no'),['https://smed.no/om-oss/','https://smed.no/ansatte/','https://smed.no/kontakt-oss/']);
 const se=['https://verk.se/om-foretaget/','https://verk.se/medarbetare/','https://verk.se/kontakta-oss/'];
 assert.deepEqual(briefPageCandidates('https://verk.se/',se,'verk.se'),['https://verk.se/om-foretaget/','https://verk.se/medarbetare/','https://verk.se/kontakta-oss/']);
 // The Danish forms that worked before still work.
 const dk=['https://smede.dk/om-os/','https://smede.dk/medarbejdere/','https://smede.dk/kontakt/'];
 assert.deepEqual(briefPageCandidates('https://smede.dk/',dk,'smede.dk'),['https://smede.dk/om-os/','https://smede.dk/medarbejdere/','https://smede.dk/kontakt/']);
});

test('the ownership search uses the trading name from the company pages (EXACO missed its acquisition on 3 Dec)',async()=>{
 const {ownershipSearchName,ownershipQuery,ownershipSignals}=await import('../src/website-company-brief.js');
 const home={url:'https://exaco.com/',markdown:'Premium European Greenhouses. EXACO® and EXACO TRADING® are nationally registered trademarks | Copyright© 2016-present, Track Trading Co.'};
 const name=ownershipSearchName({name:'EXACO',domain:'exaco.com'},[home]);
 assert.equal(name.toLowerCase(),'exaco trading');
 assert.match(ownershipQuery(name),/^"EXACO TRADING" acquired/i);
 assert.equal(ownershipSearchName({name:'Forge',domain:'forge.example'},[{url:'https://forge.example/',markdown:'Forge makes tools.'}]),'Forge');
 const rows=[{url:'https://www.linkedin.com/posts/ryan-sullivan-b2253a1_x',title:"RYAN SULLIVAN's Post",description:'North Park Group portfolio company Arcadia GlassHouse has acquired Exaco Trading Co — a leading greenhouse distribution business based in Austin'}];
 assert.equal(ownershipSignals(rows,'EXACO').length,1);
});

// Firecrawl's plan ends on 3 Jan 2027, and the free public index refused every search in November 2026.
test('without the public index and Firecrawl the ownership question goes to Perplexity, once',async()=>{
 const asked=[],results=searchRows.map(row=>({url:row.url,title:row.title,snippet:row.description}));
 const run=firecrawl=>buildCompanyBrief({},'ws',{company,homepage:home,metered:true,ai:null,signal:new AbortController().signal,services:{...services(),
  publicIndex:async()=>{throw Error('unavailable');},
  credential:async(env,workspace,provider)=>{if(provider==='firecrawl'&&!firecrawl)throw Error('not connected');return {apiKey:'test',provider};},
  firecrawl:async()=>firecrawl(),
  perplexity:async(env,workspace,options)=>{asked.push(options.query);return Response.json({results});}}});
 let brief=await run(null);
 assert.equal(brief.ownershipSignals.length,1);assert.equal(asked.length,1);
 brief=await run(()=>Response.json({error:'Insufficient credits'},{status:402}));
 assert.equal(brief.ownershipSignals.length,1);assert.equal(asked.length,2);
 brief=await run(()=>Response.json({data:{web:searchRows}}));
 assert.equal(brief.ownershipSignals.length,1);assert.equal(asked.length,2,'not asked while Firecrawl answers');
});
