import test from 'node:test';
import assert from 'node:assert/strict';
import {rankScoutSources,scoutIndexSource,scoutPublisherOrder,scoutPriorityProofLink,scoutFreshwaterPriority,scoutHasMakerReadSignal} from '../src/scout-primary.js';

const task={market:'Norway',topic:'build',query:'totalentreprenør næringsbygg stålhaller referanser Norge'};
const rows=[
 {url:'https://references.no/prosjekt/a'},
 {url:'https://www.references.no/prosjekt/b'},
 {url:'https://references.no/prosjekt/c'},
 {url:'https://independent.no/kompetanse'},
 {url:'https://another.no/om'},
 {url:'https://directory.example.no/'},
 {url:'http://untrusted.no/'}
];
test('a publisher with many reference pages cannot fill the first read slots',()=>{
 const ranked=rankScoutSources(rows,task);
 assert.deepEqual(ranked.slice(0,3),[rows[0],rows[3],rows[4]]);
 assert.deepEqual(ranked.slice(3),[rows[1],rows[2],rows[5],rows[6]]);
 assert.equal(new Set(ranked).size,rows.length);
});
test('existing quality and query caps still hold; this is ordering, not identity or new reads',()=>{
 const extra=Array.from({length:10},(_,i)=>({url:'https://other'+i+'.no/'}));
 const ranked=rankScoutSources([...rows,...extra],task);
 assert.equal(ranked.length,10);
 assert.ok(ranked.every(hit=>[...rows,...extra].slice(0,10).includes(hit)));
 assert.equal(ranked.at(-2),rows[5]);
 assert.equal(ranked.at(-1),rows[6]);
 assert.equal(rankScoutSources(rows,{...task,market:'Not configured'}),rows);
});

test('Scout keeps directories for discovery after a reviewed publisher and its linked proof',()=>{
 const directory={url:'https://www.proff.no/bransjes%C3%B8k?q=filter'},network={url:'https://no.kompass.com/whatever'};
 const active={url:'https://example.no/technologies',page:{text:'Existing fetched evidence'}};
 const evidence={url:'https://company.no/om-oss/',depth:1,scoutPriorityProof:true};
 const fresh={url:'https://another.no/om-oss/'};
 const host=x=>new URL(x).hostname;
 const input=[directory,network,fresh,evidence,active];
 assert.equal(scoutIndexSource(directory.url),true);
 assert.equal(scoutIndexSource(network.url),true);
 assert.equal(scoutIndexSource(fresh.url),false);
 assert.deepEqual(scoutPublisherOrder(input,new Set(),host,undefined,x=>x.scoutPriorityProof===true),[active,evidence,fresh,directory,network]);
 assert.deepEqual(scoutPublisherOrder(input,new Set(),host),[active,fresh,evidence,directory,network]);
});
test('only same-company linked operating evidence can receive Scout follow-up priority',()=>{
 const start='https://company.no/products/';
 assert.equal(scoutPriorityProofLink(start,'https://company.no/om-oss/',['Norwegian production location remains unconfirmed']),true);
 assert.equal(scoutPriorityProofLink(start,'https://unrelated.no/om-oss/',['production location']),false);
 assert.equal(scoutPriorityProofLink(start,'https://company.no/om-oss/',['Who might buy this?']),false);
 assert.equal(scoutPriorityProofLink(start,'https://company.no/om-oss/#fake',['production location']),false);
 assert.equal(scoutPriorityProofLink('https://www.proff.no/bransjes%C3%B8k','https://www.proff.no/produksjon/',['production location']),false);
});

test('explicit bounded freshwater search prefers product pages without overriding publisher proof or other briefs',()=>{
 const criteria={markets:['Norway'],runToTarget:false,profiles:[{description:'Manufacturers of freshwater treatment equipment'}]};
 const localPlan=[{topic:'waterEquipmentMaker'}];
 const priority=scoutFreshwaterPriority(criteria,localPlan);
 const generic={url:'https://supplier.example/no/products/'}, product={url:'https://maker.example/en/drinking-water/'};
 const unrelated={url:'https://supplier.example/drinking-waterproof/'};
 const article={url:'https://press.example/news/drinking-water/'}, index={url:'https://no.kompass.com/drinking-water/'};
 const candidate={url:'https://other.example/offer',candidate:{}};
 const proof={url:'https://other.example/om-oss/',depth:1,scoutPriorityProof:true};
 const host=url=>new URL(url).hostname;
 const tasks=[generic,unrelated,article,product,index,candidate,proof];
 assert.equal(priority(unrelated),false);
 assert.equal(priority(article),false);
 assert.equal(priority(index),false);
 assert.deepEqual(scoutPublisherOrder(tasks,new Set(),host,undefined,t=>t===proof,priority),
  [candidate,proof,product,generic,unrelated,article,index]);
 assert.equal(scoutFreshwaterPriority({...criteria,runToTarget:true},localPlan)(product),false);
 assert.equal(scoutFreshwaterPriority({...criteria,markets:['Sweden']},localPlan)(product),false);
 assert.equal(scoutFreshwaterPriority({...criteria,profiles:[{description:'Wastewater equipment makers'}]},localPlan)(product),false);
 assert.equal(scoutFreshwaterPriority({...criteria,profiles:[...criteria.profiles,{description:'Steel producers'}]},localPlan)(product),false);
 assert.equal(scoutFreshwaterPriority(criteria,[{topic:'build'}])(product),false);
});

test('recovery results keep directory and social leads behind unread publisher evidence',()=>{
 const fallbackSocial={url:'https://www.facebook.com/example-maker/videos/123/',scoutRecoveryFirst:true};
 const fallbackMarket={url:'https://www.directindustry.com/prod/example-maker.html',scoutRecoveryFirst:true};
 const unrelatedRoster={url:'https://clinic.example/physician/example/',scoutRecoveryFirst:true};
 const weakFollowup={url:'https://linkedin.com/in/example',depth:1,context:[]};
 const knownIndex={url:'https://revenuebase.ai/companies/manufacturers/norway'};
 const fresh={url:'https://noka.com/leverandorer/'};
 const proof={url:'https://maker.example/om-oss/',depth:1,scoutPriorityProof:true};
 const host=url=>new URL(url).hostname;
 const prefer=(a,b)=>Number(Boolean(b.scoutRecoveryFirst))-Number(Boolean(a.scoutRecoveryFirst));
 const ordered=scoutPublisherOrder([fallbackSocial,fallbackMarket,unrelatedRoster,weakFollowup,knownIndex,fresh,proof],new Set(),host,prefer,x=>x.scoutPriorityProof===true);
 assert.deepEqual(ordered.slice(0,2),[proof,fresh]);
 assert.deepEqual(new Set(ordered),new Set([fallbackSocial,fallbackMarket,unrelatedRoster,weakFollowup,knownIndex,fresh,proof]),'Sources are deferred, not discarded');
 assert.equal(scoutIndexSource('https://facebook.com.manufacturer.example/about/'),false,'Only the exact network and its subdomains are classified');
 assert.equal(scoutIndexSource('https://maker.example/nyheter/ny-fabrikk'),false,'A publisher can publish its own operating evidence in a news section');
 assert.equal(scoutPriorityProofLink(fallbackSocial.url,'https://www.facebook.com/example-maker/factory/',['production location']),false,'Social profile must not be prioritized as same-publisher proof');
});

test('both the initial ranking and queue agree on which public sources are discovery-only',()=>{
 const noisy={url:'https://www.directindustry.com/prod/manufacturer.html'};
 const actual={url:'https://publisher.example/ferksvann/'};
 assert.deepEqual(rankScoutSources([noisy,actual],task),[actual,noisy]);
});

test('a same-publisher official proof link can be promoted but never a marketplace profile',()=>{
 const first='https://maker.example/';
 const product='https://maker.example/production/';
 const listing='https://www.directindustry.com/prod/maker/';
 assert.equal(scoutPriorityProofLink(first,product,['production location']),true);
 assert.equal(scoutPriorityProofLink(listing,'https://www.directindustry.com/production/',['production location']),false);
});

test('freshwater proof priority needs an explicit production clue, not just a reseller or an assembly claim about partners',()=>{
 const localPlan=[{topic:'waterEquipmentMaker'}], criteria={runToTarget:false,markets:['Norway']};
 assert.equal(scoutHasMakerReadSignal(criteria,localPlan,['Vi leverer produkter fra våre leverandører.']),false);
 assert.equal(scoutHasMakerReadSignal(criteria,localPlan,['Partners manufacture our components.']),false);
 assert.equal(scoutHasMakerReadSignal(criteria,localPlan,['We do not manufacture equipment.']),false);
 assert.equal(scoutHasMakerReadSignal(criteria,localPlan,['Løsningene består av egenproduserte produkter og utvalgte komponenter.']),true);
 assert.equal(scoutHasMakerReadSignal(criteria,localPlan,['Våre membranfilteranlegg bygges i egen regi.']),true);
 assert.equal(scoutHasMakerReadSignal(criteria,localPlan,['We manufacture our filtration equipment.']),true);
 assert.equal(scoutHasMakerReadSignal({...criteria,runToTarget:true},localPlan,[]),true,'Unbounded workflows retain their existing priority rule.');
 assert.equal(scoutHasMakerReadSignal(criteria,[{topic:'build'}],[]),true,'Unrelated niches retain their existing priority rule.');
});

test('freshwater triage favors a relevant maker clue over a country suffix or generic manufacturing',()=>{
 const water={market:'Norway',topic:'waterEquipmentMaker',query:'norske produsenter vannbehandlingsutstyr filtreringsanlegg egen produksjon industri Norge'};
 const localGeneric={url:'https://local.no/'};
 const unrelatedMaker={url:'https://machine.no/produkter',title:'Industrial pumps',description:'We manufacture our pumps. We resell water treatment equipment.'};
 const distributor={url:'https://supplier.no/produkter/filtrering',title:'Drikkevann',description:'Vi distribuerer filtreringsanlegg. Våre partnere produserer dem.'};
 const makerLocal={url:'https://filter.example/om-oss/',description:'Vi produserer våre filtreringsanlegg for drikkevann.'};
 const makerEnglish={url:'https://coast.example/about-us/',description:'We manufacture our industrial filtration skids for drinking water.'};
 const wrongSegment={url:'https://waste.no/produkter',description:'We manufacture our wastewater filtration skids.'};
 const social={url:'https://facebook.com/maker',description:makerLocal.description};
 const input=[localGeneric,unrelatedMaker,distributor,makerLocal,makerEnglish,wrongSegment,social];
 const ranked=rankScoutSources(input,water);
 assert.deepEqual(ranked.slice(0,2),[makerLocal,makerEnglish]);
 assert.equal(ranked.at(-1),social);
 assert.deepEqual(new Set(ranked),new Set(input),'Ranking must not add, accept or remove candidates');
 assert.equal(rankScoutSources(input,task)[0],localGeneric,'Unrelated niches keep existing ranking');
});

test('registries, business directories and social profiles stay outside publisher evidence in every supported market',()=>{
 for(const host of ['brreg.no','kvk.nl','bolagsverket.se','handelsregister.de','unternehmensregister.de','virk.dk','ytj.fi',
   'asiakastieto.fi','northdata.de','1881.no','gulesider.no','krak.dk','eniro.se','hitta.se','gelbeseiten.de',
   'dastelefonbuch.de','telefoonboek.nl','finder.fi','dnb.com','linktr.ee','threads.com','bsky.app','mastodon.social','t.me']){
  assert.equal(scoutIndexSource('https://www.'+host+'/production'),true,host);
  assert.equal(scoutIndexSource('https://'+host+'.manufacturer.example/production'),false,host);
 }
});
