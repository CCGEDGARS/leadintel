const test=require('node:test'),assert=require('node:assert/strict'),D=require('../discovery-engine.js');
// 23 Dec 2026, Danish buyer search: the company's cookie policy linked to the privacy statements of the services it
// uses; all were read as the company's own documents. Names below are fictional.
const candidate=()=>({company:'Nordlys Staal',domain:'nordlys-staal.example',website:'https://nordlys-staal.example/',people:[]});
const run=async pages=>{const reads=[];await D.runOfficialContactResearch(candidate(),{search:async()=>[],readPage:async url=>{reads.push(url);const markdown=pages[url];if(markdown===undefined)throw Error('not found');return {url,markdown};}});return reads;};
test('privacy statements of outside services linked from a policy page are not read',async()=>{
  const reads=await run({
    'https://nordlys-staal.example/':'# Nordlys Staal\n[Contact](https://nordlys-staal.example/kontakt/) [Cookie policy](https://nordlys-staal.example/cookie-policy/) [Privacy Policy](https://policies.tracker.example/privacy)',
    'https://nordlys-staal.example/kontakt/':'# Kontakt\ninfo@nordlys-staal.example',
    'https://nordlys-staal.example/cookie-policy/':'# Cookie policy\nWe use Cookiehjelp. [Privacy Statement](https://cookiehjelp.example/legal/privacy-statement/) and [contact the vendor](https://cookiehjelp.example/contact/)',
    'https://cookiehjelp.example/legal/privacy-statement/':'Cookiehjelp B.V. | Owner and Data Controller',
    'https://cookiehjelp.example/contact/':'vendor','https://policies.tracker.example/privacy':'tracker'});
  assert.ok(reads.includes('https://nordlys-staal.example/kontakt/'));
  assert.deepEqual(reads.filter(url=>!url.includes('nordlys-staal.example')),[]);
});
test('a document on another host that the company links for supplier invoices is still read',async()=>{
  const reads=await run({
    'https://nordlys-staal.example/':'# Nordlys Staal\n[Contact](/get-in-touch)\n[Suppliers](/supplier-info)',
    'https://nordlys-staal.example/get-in-touch':'# Company contact\ncontact@nordlys-staal.example',
    'https://nordlys-staal.example/supplier-info':'# Supplier invoices\n[Invoice instructions](https://public-documents.example/invoice.pdf)',
    'https://public-documents.example/invoice.pdf':'Invoice questions accounting@nordlys-staal.example'});
  assert.ok(reads.includes('https://public-documents.example/invoice.pdf'),reads.join(' '));
});
