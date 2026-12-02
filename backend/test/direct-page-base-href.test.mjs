import test from 'node:test';
import assert from 'node:assert/strict';
import {fetchDirectPublicPage} from '../src/service-integrations.js';

// Live on 2 Dec 2026 (Buyers job a92e7f43): a company's pages carry <base href="https://en.…/"> and link "p/contact".
// The direct reader resolved such links against the page's own address, so every section page gave
// "/c/competencies/p/contact", "/c/cases/p/career", "/p/career/p/privacy-policy" …: about twenty addresses that do not
// exist were queued and read in the official phase. A document's links resolve against its base address, as in a browser.
async function read(url,html){
 const original=globalThis.fetch;globalThis.fetch=async()=>new Response(html,{headers:{'Content-Type':'text/html'}});
 try{return (await fetchDirectPublicPage(url)).data;}finally{globalThis.fetch=original;}
}
const body='<h1>Bending</h1><p>We bend sheet metal for industrial customers every day.</p><p><a href="p/contact">Contact us today</a> <a href="/p/career">Career</a></p>';
const page='https://buyer.example/c/competencies/bending';

test('links resolve against the document\'s base address',async()=>{
 const data=await read(page,'<html><head><base href="https://buyer.example/"><title>Bending</title></head><body>'+body+'</body></html>');
 assert.deepEqual(data.links,['https://buyer.example/p/contact','https://buyer.example/p/career']);
 assert.match(data.markdown,/\(https:\/\/buyer\.example\/p\/contact\)/);
 assert.doesNotMatch(data.markdown+data.links.join(' '),/competencies\/p\//);
});

test('a relative base address is itself resolved against the page',async()=>{
 const data=await read(page,'<html><head><BASE target="_self" href=\'/en/\'></head><body>'+body+'</body></html>');
 assert.deepEqual(data.links,['https://buyer.example/en/p/contact','https://buyer.example/p/career']);
});

test('without a base address links resolve against the page, as before',async()=>{
 const data=await read(page,'<html><head><title>Bending</title></head><body>'+body+'</body></html>');
 assert.deepEqual(data.links,['https://buyer.example/c/competencies/p/contact','https://buyer.example/p/career']);
});

test('a base address that is not a public web address is ignored',async()=>{
 const data=await read(page,'<html><head><base href="javascript:void(0)"></head><body>'+body+'</body></html>');
 assert.deepEqual(data.links,['https://buyer.example/c/competencies/p/contact','https://buyer.example/p/career']);
});
