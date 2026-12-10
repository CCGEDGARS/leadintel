import test from 'node:test';
import assert from 'node:assert/strict';
import '../../customer/discovery-engine.js';
import {fetchDirectPublicPage} from '../src/service-integrations.js';
import {websiteOfficialStaff,officialStaffRoster} from '../src/website-contact-staff.js';

const D=globalThis.LeadIntelDiscovery;

// Live finding, vesti-olsen.dk/kontakt 10 Dec 2026: WordPress contact grids wrap the person's
// name in a heading inside the card's anchor. The direct reader broke those anchors across
// lines ("[\n### Frederik Vesti Olsen\n](url)"), so the staff reader saw no cards and the live
// Find buyers run showed "no direct line published" for 15 published phones — while the
// Firecrawl fallback's markdown, which the saved fixtures use, kept each link on one line.
const card=(slug,name,title,phone,email)=>`
<div class="col-12 col-md-3 pb-7">
 <a href="https://example-byg.dk/medarbejdere/${slug}/" class="hover-zoom"></a>
 <div class="card"><a href="https://example-byg.dk/medarbejdere/${slug}/" class="hover-zoom">
  <div class="image-container"><img src="https://example-byg.dk/${slug}.jpg" alt="${name}">
   <h3 class="h3 title text2xl">${name}</h3>
  </div>
 </a><div class="contact-info-wrapper"><a href="https://example-byg.dk/medarbejdere/${slug}/">
  <div class="titles pb-4"><div class="position-font-size"><p>${title}</p></div></div>
 </a>
 <a href="tel:${phone}">${phone}</a>
 <a href="mailto:${email}">${email}</a>
 </div></div>
</div>`;
const page='<!doctype html><html><head><title>Kontakt</title></head><body><h2>Direktionen</h2>'
  +card('frederik-eksempel','Frederik Eksempel','Direktør','24 89 87 52','frederik@example-byg.dk')
  +card('jan-eksempel','Jan Eksempel','Beregner','23 41 86 58','je@example-byg.dk')
  +'</body></html>';

test('a heading-in-anchor staff card read directly keeps the name, title, phone and email on its own lines',async()=>{
 const original=globalThis.fetch;
 globalThis.fetch=async()=>new Response(page,{status:200,headers:{'content-type':'text/html; charset=UTF-8'}});
 let data;try{data=(await fetchDirectPublicPage('https://example-byg.dk/kontakt/')).data;}finally{globalThis.fetch=original;}
 assert.ok(!/\[[^\]]*\n[^\]]*\]\(/.test(data.markdown),'a link label spans lines');
 const read={url:data.metadata.url,markdown:data.markdown,sourceRead:true,extractedAt:new Date().toISOString(),metadata:data.metadata};
 const input={company:'Example Byg A/S',domain:'example-byg.dk'};
 const people=D.mergeBuyerPool([],websiteOfficialStaff(read,input),{});
 const candidate={...input,people,buyerDiscovery:{pool:people}};
 const contact=name=>D.confirmedBuyerContactData(candidate,people.find(p=>(p.publicName||p.name)===name));
 assert.equal(people.length,2);
 assert.equal(officialStaffRoster([read],input,[],people).length,2);
 assert.equal(contact('Frederik Eksempel').phone,'24 89 87 52');
 assert.equal(contact('Frederik Eksempel').email,'frederik@example-byg.dk');
 assert.equal(contact('Jan Eksempel').phone,'23 41 86 58');
 assert.equal(people.find(p=>(p.publicName||p.name)==='Jan Eksempel').title,'Beregner');
});

// Codex P1 on PR 1226: isolating every anchor would tear "Telefon: [40 13 00 01](tel:…)" off its
// label line, which nestedStaffCards needs whole. An inline link stays beside its label.
test('an inline Telefon label keeps its tel link on the same line and the published phone survives',async()=>{
 const inlinePage='<!doctype html><html><head><title>Kontakt</title></head><body><div class="card">'
  +'<h3>Bente Eksempel</h3><p>Indkøbschef</p>'
  +'<p>Telefon: <a href="tel:40130001">40 13 00 01</a></p>'
  +'<p>E-mail: <a href="mailto:be@example-byg.dk">be@example-byg.dk</a></p>'
  +'</div></body></html>';
 const original=globalThis.fetch;
 globalThis.fetch=async()=>new Response(inlinePage,{status:200,headers:{'content-type':'text/html; charset=UTF-8'}});
 let data;try{data=(await fetchDirectPublicPage('https://example-byg.dk/kontakt/')).data;}finally{globalThis.fetch=original;}
 assert.match(data.markdown,/Telefon: \[40 13 00 01\]\(tel:40130001\)/);
 const read={url:data.metadata.url,markdown:data.markdown,sourceRead:true,extractedAt:new Date().toISOString(),metadata:data.metadata};
 const input={company:'Example Byg A/S',domain:'example-byg.dk'};
 const people=D.mergeBuyerPool([],websiteOfficialStaff(read,input),{});
 const candidate={...input,people,buyerDiscovery:{pool:people}};
 const bente=D.confirmedBuyerContactData(candidate,people.find(p=>(p.publicName||p.name)==='Bente Eksempel'));
 assert.equal(bente.phone,'40 13 00 01');
 assert.equal(bente.email,'be@example-byg.dk');
});
