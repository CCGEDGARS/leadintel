import {test} from 'node:test';
import assert from 'node:assert/strict';
import {decodePageBytes,fetchDirectPublicPage} from '../src/service-integrations.js';

// https://vilstrup-smedje.dk/ on 24 Dec 2026: a windows-1252 page whose only encoding statement is its meta tag.
const page=charset=>'<!DOCTYPE html><html><head><meta http-equiv="Content-Type" content="text/html; charset='+charset+'"><title>Velkommen | Smedje A/S</title></head><body><h1>Velkommen til Smedje A/S</h1><div>Vi er et firma der prioriterer høj kvalitet. Med mange års erfaring, på siden. Indkøbschef Søren Kjær, Größe, Straße.</div></body></html>';
const withFetch=async(handler,run)=>{const original=globalThis.fetch;globalThis.fetch=handler;try{return await run();}finally{globalThis.fetch=original;}};

test('a windows-1252 page keeps its Danish and German letters when only the meta tag names the encoding',async()=>{
  const bytes=Buffer.from(page('windows-1252'),'latin1');
  const result=await withFetch(async()=>new Response(bytes,{status:200,headers:{'content-type':'text/html'}}),()=>fetchDirectPublicPage('https://smedje.example/'));
  assert.match(result.data.markdown,/høj kvalitet/);
  assert.match(result.data.markdown,/Indkøbschef Søren Kjær, Größe, Straße/);
  assert.doesNotMatch(result.data.markdown,/\uFFFD/);
});

test('the Content-Type header names the encoding when the page does not',()=>{
  const bytes=Buffer.from('<html><body>Jørgen Ærø, værksted</body></html>','latin1');
  assert.match(decodePageBytes(bytes,'text/html; charset=ISO-8859-1'),/Jørgen Ærø, værksted/);
});

test('an older page that names no encoding is read as windows-1252, never with lost letters',()=>{
  const text=decodePageBytes(Buffer.from('<html><body>Smedearbejde på værkstedet</body></html>','latin1'),'text/html');
  assert.match(text,/på værkstedet/);assert.doesNotMatch(text,/\uFFFD/);
});

test('a UTF-8 page stays UTF-8, also when it wrongly declares an older encoding',()=>{
  const bytes=new TextEncoder().encode(page('iso-8859-1'));
  assert.match(decodePageBytes(bytes,'text/html; charset=iso-8859-1'),/Indkøbschef Søren Kjær, Größe, Straße/);
  assert.match(decodePageBytes(new TextEncoder().encode(page('utf-8')),'text/html; charset=utf-8'),/høj kvalitet/);
});

test('another declared encoding is used as declared, and an unknown name falls back without failing',()=>{
  // "Zażółć" in windows-1250 (Polish).
  const polish=new Uint8Array([0x5a,0x61,0xbf,0xf3,0xb3,0xe6]);
  assert.equal(decodePageBytes(polish,'text/html; charset=windows-1250'),'Zażółć');
  assert.equal(typeof decodePageBytes(polish,'text/html; charset=no-such-encoding'),'string');
});
