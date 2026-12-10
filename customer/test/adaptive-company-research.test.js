const test=require('node:test'),assert=require('node:assert/strict'),D=require('../discovery-engine.js'),C=require('../crm-engine.js');
function scenario(company='Stegra',domain='stegra.com'){
 const base='https://'+domain,doc='https://public-documents.example/'+domain+'/supplier-instructions.pdf',release='https://news.cision.com/'+company.toLowerCase().replace(/\W+/g,'-')+'/r/company-update,c123';
 const emails=['accounting','accounting.boden','accounting.jlwaterab','invoices.stegraab','invoices.stegra2','invoices.stegraboden','invoices.stegrabodenelectrolyzer','invoices.jlwaterab'].map(x=>x+'@'+domain);
 const pages=new Map([[base+'/',{markdown:`# ${company}\n[Contact](/contact)\n[Privacy](/privacy)`,links:[base+'/contact',base+'/privacy']}],[base+'/contact',{markdown:`# ${company} contact\n[Suppliers](/suppliers)\n[Register](https://survey.typeform.com/to/SupplierForm)\n[LinkedIn](https://www.linkedin.com/company/${company.toLowerCase()}/)`,links:[base+'/suppliers','https://survey.typeform.com/to/SupplierForm','https://www.linkedin.com/company/'+company.toLowerCase()+'/']}],[base+'/privacy',{markdown:`# Privacy\nContact web@${domain} about the website.`}],[base+'/suppliers',{markdown:`# Supplier instructions\n[Invoice PDF](${doc})`,links:[doc]}],[doc,{markdown:'# Supplier invoicing\n'+emails.join('\n')}],[release,{markdown:`# ${company} company update\nFor more information contact the company at press@${domain} or +46 76 842 81 04.\n[Company website](${base}/)`,links:[base+'/']}]]);
 return {candidate:{company,domain,website:base+'/',people:[],buyerSearchMode:'user_selected_target'},pages,doc,release,emails};
}
test('Stegra reference follows newly read supplier links and retrieves external documents plus company-published releases',async()=>{
 const f=scenario(),reads=[],queries=[];const out=await D.runOfficialContactResearch(f.candidate,{search:async q=>{queries.push(q);return q.includes('news.cision.com')?[{url:f.release,title:'Stegra company update'}]:[]},readPage:async url=>{reads.push(url);assert.ok(f.pages.has(url),url);return {...f.pages.get(url),url}}});
 assert.ok(reads.includes(f.doc),'officially linked external PDF must be read');assert.ok(reads.includes(f.release),'company publication must be read');
 const inventory=out.inventory;assert.equal(new Set(inventory.channels.filter(x=>x.kind==='email').map(x=>x.value)).size,10);assert.ok(inventory.routes.some(x=>x.kind==='phone'&&x.value.replace(/\D/g,'')==='46768428104'));assert.ok(inventory.routes.some(x=>x.kind==='form'&&x.value.includes('SupplierForm')));assert.ok(inventory.routes.some(x=>x.kind==='linkedin'));assert.equal(inventory.research.status,'complete');assert.ok(inventory.sourceEvidence.some(x=>x.url===f.doc&&x.linkedFrom==='https://stegra.com/suppliers'));assert.equal(inventory.channels.find(x=>x.value===f.emails[0]).purpose,'finance');
 assert.ok(queries.length>=4);assert.equal(inventory.contacts.some(x=>x.publicEmail===f.emails[0]),false);
 const restored=D.normalizeDiscoveryState({selectedProspects:[f.candidate]}).selectedProspects[0],saved=restored.buyerDiscovery.officialContactInventory;assert.deepEqual(saved.channels,inventory.channels);assert.deepEqual(saved.sourceEvidence,inventory.sourceEvidence);assert.deepEqual(C.mapDiscoveryCandidateToCrm(restored).intelligence.research_snapshot.buyerResearch.discovery.officialContactInventory,saved);
});
test('adaptive contact retrieval is company-independent and excludes untrusted sources or unsafe linked URLs',async()=>{
 const f=scenario('North Works','northworks.example'),bad='https://unrelated.example/contact';f.pages.get('https://northworks.example/suppliers').links.push('http://127.0.0.1/private','https://localhost/private','https://user:secret@external.example/contacts.pdf');
 const out=await D.runOfficialContactResearch(f.candidate,{search:async q=>q.includes('news.cision.com')?[{url:f.release},{url:bad}]:[{url:bad}],readPage:async url=>{assert.ok(f.pages.has(url),'unsafe or unrelated source fetched: '+url);return {...f.pages.get(url),url}}});
 assert.equal(out.inventory.channels.filter(x=>x.kind==='email').length,10);assert.ok(out.inventory.channels.every(x=>!x.url.includes('stegra.com')));
 const forged=D.officialCompanyContactInventory([{url:bad,markdown:'Email press@northworks.example',sourceRead:true,sourceEvidence:{kind:'company_linked',linkedFrom:'https://northworks.example/',linkQuote:'unrelated text'}}],f.candidate);assert.equal(forged.channels.length,0);
});
test('valid Gmail candidates normalize compound names and the exact generated query is required for reuse',()=>{
 const person={name:'Anna-Maria Smith-Jones'};const variants=D.gmailGuessCandidates(person);assert.ok(variants.length>=3);assert.ok(variants.every(x=>/^[a-z0-9.]+@gmail\.com$/.test(x.email)));assert.ok(variants.every(x=>x.status==='guessed'));const plan=D.buyerGmailResearchQueries({company:'North Works',domain:'northworks.example'},person);assert.equal(plan.length,3);for(const row of variants)assert.ok(plan[1].includes('"'+row.email+'"'));
});
test('actual Stegra source reference recovers the ten published organizational email channels with their purposes',async()=>{
 const fixture=require('./fixtures/stegra-public-contacts-20261030.json'),pages=new Map(fixture.pages.map(row=>[row.url,row])),candidate={company:'Stegra',domain:'stegra.com',website:'https://stegra.com/en',people:[],buyerSearchMode:'user_selected_target'},release=fixture.pages.find(row=>row.url.includes('news.cision.com')).url;
 const out=await D.runOfficialContactResearch(candidate,{search:async q=>q.includes('news.cision.com')?[{url:release}]:[],readPage:async url=>{const original=pages.get(url)||pages.get(url.replace('/en/supplier-info','/supplier-info'))||pages.get(url.replace('/en/privacy','/privacy'));return original?{...original,url}: {url,markdown:''};}});
 const values=new Set(out.inventory.channels.map(row=>row.value));for(const email of ['web@stegra.com','press@stegra.com','accounting@stegra.com','accounting.boden@stegra.com','accounting.jlwaterab@stegra.com','invoices.stegraab@stegra.com','invoices.stegra2@stegra.com','invoices.stegraboden@stegra.com','invoices.stegrabodenelectrolyzer@stegra.com','invoices.jlwaterab@stegra.com'])assert.ok(values.has(email),email);
 assert.ok(out.inventory.routes.some(row=>row.kind==='phone'&&row.value.replace(/\D/g,'')==='46768428104'));assert.ok(out.inventory.routes.some(row=>row.kind==='form'&&row.value.includes('TLMytpaH')));assert.equal(out.inventory.channels.find(row=>row.value==='invoices.stegraab@stegra.com').purpose,'invoices');
 const restored=D.normalizeDiscoveryState({selectedProspects:[candidate]}).selectedProspects[0].buyerDiscovery.officialContactInventory;assert.equal(restored.channels.length,out.inventory.channels.length);assert.equal(restored.sourceEvidence.length,out.inventory.sourceEvidence.length);
 assert.equal(out.inventory.research.status,'partial','missing fixture pages must not be described as checked');assert.equal(candidate.people.length,0);
});
test('an interrupted external document resumes with its official source chain after workspace reload',async()=>{
 const f=scenario();let failed=true,reads=[];
 const scan=async()=>D.runOfficialContactResearch(f.candidate,{search:async q=>q.includes('news.cision.com')?[{url:f.release}]:[],readPage:async url=>{reads.push(url);if(url===f.doc&&failed)throw Error('Source timed out');return {...f.pages.get(url),url}}});
 await scan();assert.equal(f.candidate.buyerDiscovery.officialContactInventory.research.status,'partial');f.candidate=D.normalizeDiscoveryState({selectedProspects:[f.candidate]}).selectedProspects[0];assert.ok(f.candidate.buyerDiscovery.officialContactInventory.research.pendingUrls.includes(f.doc));
 failed=false;reads=[];const out=await scan();assert.equal(reads[0],f.doc);assert.ok(out.inventory.channels.some(x=>x.value==='accounting@stegra.com'));assert.ok(out.inventory.channels.some(x=>x.value==='press@stegra.com'));assert.equal(out.inventory.research.status,'complete');
});
test('company publication attribution survives a brand name different from the domain prefix',async()=>{
 const f=scenario('North Works','nwindustrial.example');const out=await D.runOfficialContactResearch(f.candidate,{search:async q=>q.includes('news.cision.com')?[{url:f.release}]:[],readPage:async url=>({...f.pages.get(url),url})});
 const saved=D.normalizeDiscoveryState({selectedProspects:[f.candidate]}).selectedProspects[0].buyerDiscovery.officialContactInventory;assert.ok(out.inventory.channels.some(x=>x.value==='press@nwindustrial.example'));assert.ok(saved.channels.some(x=>x.value==='press@nwindustrial.example'));assert.deepEqual(saved.sourceEvidence,out.inventory.sourceEvidence);
});
test('a basic homepage contact never suppresses supplier and company-publication discovery',async()=>{
 const f=scenario('Acme','acme.example'),queries=[];f.pages.get('https://acme.example/').markdown+='\ninfo@acme.example +46 70 123 4567';await D.runOfficialContactResearch(f.candidate,{search:async q=>{queries.push(q);return q.includes('news.cision.com')?[{url:f.release}]:[]},readPage:async url=>({...f.pages.get(url),url})});assert.ok(queries.some(q=>q.includes('news.cision.com')));assert.ok(f.candidate.buyerDiscovery.officialContactInventory.channels.some(x=>x.value==='press@acme.example'));
});
test('more than one pass of sources finishes without re-reading completed URLs after reload',async()=>{
 let candidate={company:'Acme',domain:'acme.example',website:'https://acme.example/',people:[],buyerSearchMode:'user_selected_target'},reads=[];const urls=Array.from({length:30},(_,i)=>'https://acme.example/contact/'+i);
 const options={search:async()=>[],readPage:async url=>{reads.push(url);return {url,markdown:url==='https://acme.example/'?'# Acme\n'+urls.map(u=>'[Contact]('+u+')').join('\n'):'Company contact: info@acme.example +46 70 123 4567'}}};
 await D.runOfficialContactResearch(candidate,options);assert.equal(candidate.buyerDiscovery.officialContactInventory.research.status,'partial');candidate=D.normalizeDiscoveryState({selectedProspects:[candidate]}).selectedProspects[0];await D.runOfficialContactResearch(candidate,options);assert.equal(candidate.buyerDiscovery.officialContactInventory.research.status,'complete');assert.equal(new Set(reads).size,31);assert.equal(reads.length,31);
});
test('a joint company publication never attributes the partner press phone to the target company',()=>{
 const row={url:'https://news.cision.com/acme/r/partnership,c123',sourceRead:true,markdown:'# Acme announces partnership\n\nAcme media: press@acme.example +46 70 123 4567\n\nPartner media: media@partner.example +49 123 456 7890\n\n[Acme website](https://acme.example/)'};
 const inventory=D.officialCompanyContactInventory([row],{company:'Acme',domain:'acme.example'});assert.deepEqual(inventory.routes.filter(x=>x.kind==='phone').map(x=>x.value),['+46 70 123 4567']);
});
test('generated Gmail candidates respect username length and never use hyphens',()=>{
 for(const name of ['Al Li','Alexanderthegreatestnameinthehistory Longestfamilynameeverrecorded'])assert.deepEqual(D.gmailGuessCandidates({name}),[]);
});
test('published routes render with purpose and an inspectable official linking page',()=>{
 const fs=require('node:fs'),vm=require('node:vm'),source=fs.readFileSync(require.resolve('../discovery-ui.js'),'utf8'),ctx={LeadIntelDiscovery:D,esc:String};vm.createContext(ctx);vm.runInContext(source.slice(source.indexOf('function companyContactDossierHtml('),source.indexOf('function buyerOutcomeEvidenceHtml(')),ctx);
 const inventory={contacts:[],channels:[{kind:'email',value:'accounting@acme.example',url:'https://docs.example/invoice.pdf',purpose:'finance',sourceKind:'company_linked'}],routes:[{kind:'phone',value:'+46 70 123 4567',url:'https://acme.example/contact',purpose:'company_contact'},{kind:'form',value:'https://survey.typeform.com/to/abc',url:'https://acme.example/contact',purpose:'supplier_registration'}],sourceEvidence:[{url:'https://docs.example/invoice.pdf',linkedFrom:'https://acme.example/suppliers'}]};
 const html=ctx.companyContactDossierHtml({company:'Acme',domain:'acme.example',people:[],buyerDiscovery:{officialContactInventory:inventory}});assert.match(html,/1 email · 1 phone · 1 form/);assert.match(html,/tel:\+46701234567/);assert.match(html,/Official linking page/);assert.match(html,/supplier registration/);assert.doesNotMatch(html,/mailto:\+46|mailto:https/);
});
test('the entire allowed discovery queue survives reload rather than dropping sources after sixty pending URLs',async()=>{
 let candidate={company:'Acme',domain:'acme.example',website:'https://acme.example/',people:[],buyerSearchMode:'user_selected_target'},reads=[];const urls=Array.from({length:100},(_,i)=>'https://acme.example/contact/'+i),options={search:async()=>[],readPage:async url=>{reads.push(url);return {url,markdown:url==='https://acme.example/'?'# Acme\n'+urls.map(u=>'[Contact]('+u+')').join('\n'):'Company contact info@acme.example +46 70 123 4567'}}};
 for(let pass=0;pass<6;pass++){await D.runOfficialContactResearch(candidate,options);if(candidate.buyerDiscovery.officialContactInventory.research.status==='complete')break;candidate=D.normalizeDiscoveryState({selectedProspects:[candidate]}).selectedProspects[0];}
 assert.equal(candidate.buyerDiscovery.officialContactInventory.research.status,'complete');assert.equal(new Set(reads).size,101);assert.equal(reads.length,101);
});
test('an expired complete inventory rereads sources rather than renewing old receipts without research',async()=>{
 const f=scenario(),reads=[],queries=[];const options={search:async q=>{queries.push(q);return q.includes('news.cision.com')?[{url:f.release}]:[]},readPage:async url=>{reads.push(url);return {...f.pages.get(url),url}}};await D.runOfficialContactResearch(f.candidate,options);f.candidate.buyerDiscovery.officialContactInventory.checkedAt=new Date(Date.now()-31*86400000).toISOString();f.candidate=D.normalizeDiscoveryState({selectedProspects:[f.candidate]}).selectedProspects[0];reads.length=0;queries.length=0;await D.runOfficialContactResearch(f.candidate,options);assert.ok(reads.includes('https://stegra.com/'));assert.equal(queries.length,6);
});
test('refreshing expired evidence retains a fresh research ledger until all pending sources finish',async()=>{
 let candidate={company:'Acme',domain:'acme.example',website:'https://acme.example/',people:[],buyerSearchMode:'user_selected_target'},reads=[];const urls=Array.from({length:30},(_,i)=>'https://acme.example/contact/'+i),options={search:async()=>[],readPage:async url=>{reads.push(url);return {url,markdown:url==='https://acme.example/'?'# Acme\n'+urls.map(u=>'[Contact]('+u+')').join('\n'):'Company contact info@acme.example +46 70 123 4567'}}};
 await D.runOfficialContactResearch(candidate,options);const old=new Date(Date.now()-31*86400000).toISOString();candidate.buyerDiscovery.officialContactInventory.checkedAt=old;candidate.buyerDiscovery.officialContactInventory.research.startedAt=old;reads=[];
 for(let i=0;i<3;i++){candidate=D.normalizeDiscoveryState({selectedProspects:[candidate]}).selectedProspects[0];await D.runOfficialContactResearch(candidate,options);if(candidate.buyerDiscovery.officialContactInventory.research.status==='complete')break;}
 assert.equal(candidate.buyerDiscovery.officialContactInventory.research.status,'complete');assert.equal(reads.length,31);assert.equal(new Set(reads).size,31);
});
test('live-parity source ranking reads contact, privacy and supplier instructions before generic policy PDFs',async()=>{
 const domain='acme.example',base='https://'+domain,invoice='https://public-documents.example/invoice.pdf',reads=[],candidate={company:'Acme',domain,website:base+'/',people:[]};
 const policies=Array.from({length:25},(_,i)=>base+'/documents/code-of-conduct-'+i+'.pdf');const pages=new Map([[base+'/',{markdown:'# Acme\n[Contact](/get-in-touch)\n[Privacy](/privacy)\n[Suppliers](/supplier-info)\n'+policies.map(url=>'[Policy]('+url+')').join('\n')}],[base+'/get-in-touch',{markdown:'# Company contact\ncontact@acme.example'}],[base+'/privacy',{markdown:'# Privacy\nweb@acme.example'}],[base+'/supplier-info',{markdown:'# Supplier invoices\n[Invoice instructions]('+invoice+')'}],[invoice,{markdown:'Invoice questions accounting@acme.example'}]]);
 const result=await D.runOfficialContactResearch(candidate,{search:async()=>[],readPage:async url=>{reads.push(url);return {...(pages.get(url)||{markdown:'# Company policy'}),url}}});
 assert.ok(reads.includes(invoice),'The supplier invoice contact document must be read');assert.ok(!reads.some(url=>policies.includes(url)),'Generic policy documents are outside the mandatory contact frontier');assert.ok(result.inventory.channels.some(x=>x.value==='accounting@acme.example'));assert.deepEqual(new Set(reads.slice(1,4)),new Set([base+'/get-in-touch',base+'/privacy',base+'/supplier-info']));
});
test('company publication discovery searches the current contact domain rather than selecting only former-brand releases',async()=>{
 const f=scenario('Acme','acme.example');const result=await D.runOfficialContactResearch(f.candidate,{search:async q=>q.includes('news.cision.com')&&q.includes('press@acme.example')?[{url:f.release}]:[],readPage:async url=>({...f.pages.get(url),url})});assert.ok(result.inventory.channels.some(x=>x.value==='press@acme.example'));
});
test('successful canonical redirects do not leave an already read alias pending across reloads',async()=>{
 const base='https://acme.example',candidate={company:'Acme',domain:'acme.example',website:base+'/',people:[],buyerSearchMode:'user_selected_target'};const result=await D.runOfficialContactResearch(candidate,{search:async()=>[{url:base+'/contact'},{url:base+'/other-contact'}],readPage:async url=>url.endsWith('/contact')?{url:base+'/en/contact',markdown:'# Acme contact\ninfo@acme.example\n[Other]('+base+'/other-contact)'}:url.endsWith('/other-contact')?{url,markdown:'# Other contact\n[Contact]('+base+'/contact)'}:{url,markdown:'# Acme\n[Contact]('+base+'/contact)'}});assert.equal(result.inventory.research.status,'complete');assert.equal(result.inventory.research.pendingUrls.length,0);assert.equal(result.inventory.research.readPages,3,'canonical aliases are not additional page reads');
});
test('a fresh scan does not reuse expired successful read receipts when its next pass resumes',async()=>{
 let candidate={company:'Acme',domain:'acme.example',website:'https://acme.example/',people:[],buyerSearchMode:'user_selected_target'};const urls=Array.from({length:50},(_,i)=>'https://acme.example/contact/'+i),options={search:async()=>[],readPage:async url=>({url,markdown:url==='https://acme.example/'?'# Acme\n'+urls.map(u=>'[Contact]('+u+')').join('\n'):'info@acme.example'})};
 for(let i=0;i<3;i++)await D.runOfficialContactResearch(candidate,options);assert.equal(candidate.buyerDiscovery.officialContactInventory.research.readPages,51);candidate.buyerDiscovery.officialContactInventory.checkedAt=new Date(Date.now()-31*86400000).toISOString();
 await D.runOfficialContactResearch(candidate,options);candidate=D.normalizeDiscoveryState({selectedProspects:[candidate]}).selectedProspects[0];await D.runOfficialContactResearch(candidate,options);assert.equal(candidate.buyerDiscovery.officialContactInventory.research.readPages,48);assert.equal(candidate.buyerDiscovery.officialContactInventory.research.reads.filter(x=>x.status==='complete').length,48);
});
test('company route counts deduplicate phone formatting and LinkedIn trailing slashes across sources',()=>{
 const candidate={company:'Acme',domain:'acme.example'},rows=[{url:'https://acme.example/contact',sourceRead:true,markdown:'# Contact\npress@acme.example +46 76 842 81 04\n[LinkedIn](https://www.linkedin.com/company/acme/)'},{url:'https://acme.example/news',sourceRead:true,markdown:'# News\npress@acme.example +4676842 81 04\n[LinkedIn](https://www.linkedin.com/company/acme)'}];const inventory=D.officialCompanyContactInventory(rows,candidate);assert.equal(inventory.routes.filter(x=>x.kind==='phone').length,1);assert.equal(inventory.routes.filter(x=>x.kind==='linkedin').length,1);
});

test('a saved inventory from an older page reader is re-read, a current one is reused (readerVersion)',async()=>{
 const drive=async candidate=>{const reads=[];const out=await D.runOfficialContactResearch(candidate,{search:async q=>q.includes('news.cision.com')?[{url:scenario().release,title:'Stegra company update'}]:[],readPage:async url=>{reads.push(url);const f=scenario();return {...(f.pages.get(url)||{markdown:''}),url};}});return {reads,out};};
 const first=scenario();const {out}=await drive(first.candidate);
 assert.equal(out.inventory.research.readerVersion,D.OFFICIAL_CONTACT_RESEARCH_POLICY.readerVersion,'fresh research carries the reader version');
 // Same inventory, current reader: the saved reads are reused, nothing is fetched again.
 const reusedCandidate={...scenario().candidate,buyerDiscovery:{officialContactInventory:structuredClone(out.inventory)}};
 const reused=await drive(reusedCandidate);
 assert.equal(reused.reads.length,0,'a current-reader inventory is reused: '+reused.reads.join(','));
 // Same inventory captured by an older reader (no readerVersion): the pages are read again,
 // so a parser fix reaches saved companies instead of replaying stale conclusions for 30 days.
 const staleInventory=structuredClone(out.inventory);delete staleInventory.research.readerVersion;
 const staleCandidate={...scenario().candidate,buyerDiscovery:{officialContactInventory:staleInventory}};
 const stale=await drive(staleCandidate);
 assert.ok(stale.reads.length>0,'an older-reader inventory must be re-read');
 assert.equal(stale.out.inventory.research.readerVersion,D.OFFICIAL_CONTACT_RESEARCH_POLICY.readerVersion);
});
