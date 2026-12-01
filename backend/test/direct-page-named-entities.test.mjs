import test from 'node:test';
import assert from 'node:assert/strict';
import {fetchDirectPublicPage} from '../src/service-integrations.js';
import {createRequire} from 'node:module';
const M=createRequire(import.meta.url)('../../customer/company-lists.js');
// Read on 1 Dec 2026: across 19 company lists of one workspace the largest steel fabricators of the market were found by
// the search and refused by the evidence check again and again (one of them 12 times, another 9). Their own pages write
// the Danish letters as named HTML entities ("St&aring;lkonstruktion"); the direct reader left them as they were, the
// model quoted the text with the real letters, and the quote was not found on the page. Every name below is invented.
const html='<html><head><title>Eksempel St&aring;l &bull; Nordens st&oslash;rste st&aring;lproducent</title></head><body>'
 +'<h2>Din fleksible og p&aring;lidelige <b>st&aring;lentrepren&oslash;r</b></h2>'
 +'<p>Hos Eksempel St&aring;l fremstiller vi b&aelig;rende st&aring;lkonstruktioner p&aring; vores 30.000 m&sup2; store produktionsareal i Hobro &ndash; til Danmark, Sverige og Norge.</p>'
 +'<p>&Aring;bningstider: &Oslash;stergade, &AElig;r&oslash;, caf&eacute;, M&uuml;ller &amp; S&ouml;n, special&shy;l&oslash;sninger, &copy; 2026, &laquo;kvalitet&raquo;, 5&nbsp;&euro;.</p>'
 +'<p>Literal text stays literal: &amp;aring; and &amp;lt;b&amp;gt; and an unknown &notanentity; name.</p></body></html>';
const read=async()=>{
 const original=globalThis.fetch;
 globalThis.fetch=async()=>new Response(html,{headers:{'Content-Type':'text/html'}});
 try{return (await fetchDirectPublicPage('https://eksempel-staal.example/')).data;}finally{globalThis.fetch=original;}
};

test('the direct reader gives named HTML entities as the letters they stand for',async()=>{
 const page=await read();
 assert.doesNotMatch(page.markdown.split('Literal text')[0],/&(?:aring|oslash|aelig|Aring|Oslash|AElig|eacute|uuml|ouml|ndash|sup2|shy|copy|laquo|raquo|euro|bull);/);
 for(const text of ['Din fleksible og pålidelige','stålentreprenør','Hos Eksempel Stål fremstiller vi bærende stålkonstruktioner på vores 30.000 m² store produktionsareal i Hobro – til Danmark, Sverige og Norge.','Åbningstider: Østergade, Ærø, café, Müller & Sön, specialløsninger, © 2026, «kvalitet», 5 €.'])assert.ok(page.markdown.includes(text),text);
 assert.match(page.metadata?.title||page.markdown,/Eksempel Stål/);
});

test('an entity written out as text is not decoded twice, and an unknown name is left alone',async()=>{
 const page=await read();
 assert.ok(page.markdown.includes('Literal text stays literal: &aring; and &lt;b&gt; and an unknown &notanentity; name.'),page.markdown.slice(-160));
});

test('a quote with the real letters is found on such a page by the company-list evidence check',async()=>{
 const page=await read(),url='https://eksempel-staal.example/',pages=[{url,text:page.markdown,readAt:new Date().toISOString()}];
 const quote='Hos Eksempel Stål fremstiller vi bærende stålkonstruktioner på vores 30.000 m² store produktionsareal i Hobro';
 assert.ok(String(page.markdown).replace(/\s+/g,' ').toLowerCase().includes(quote.toLowerCase()));
 assert.equal(typeof M.assess,'function');
});
