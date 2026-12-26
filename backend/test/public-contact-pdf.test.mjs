import test from 'node:test';import assert from 'node:assert/strict';import {fetchDirectPublicPage,readPublicBuyerPage} from '../src/service-integrations.js';
function pdf(text='Published business contact accounting@company.example'){
 const stream=`BT /F1 12 Tf 40 100 Td (${text}) Tj ET`,objects=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Count 1 /Kids [4 0 R] >>','<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>','<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 200] /Resources << /Font << /F1 3 0 R >> >> /Contents 5 0 R >>',`<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`];
 let s='%PDF-1.4\n';const offsets=[0];for(const [i,obj]of objects.entries()){offsets.push(Buffer.byteLength(s));s+=`${i+1} 0 obj\n${obj}\nendobj\n`;}const pos=Buffer.byteLength(s);s+='xref\n0 6\n0000000000 65535 f \n'+offsets.slice(1).map(n=>String(n).padStart(10,'0')+' 00000 n \n').join('')+`trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${pos}\n%%EOF`;return new TextEncoder().encode(s);
}
test('a public supplier PDF is read directly with no provider credential or enrichment call',async()=>{
 const original=globalThis.fetch,calls=[];globalThis.fetch=async url=>{calls.push(String(url));return new Response(pdf(),{headers:{'Content-Type':'application/pdf'}})};
 try{const result=await readPublicBuyerPage({},'workspace','https://company.example/supplier.pdf');assert.match(result.data.markdown,/accounting@company\.example/);assert.equal(result.data.metadata.source,'direct-pdf');assert.equal(result.data.metadata.totalPages,1);assert.equal(result.data.metadata.sourceURL,'https://company.example/supplier.pdf');assert.deepEqual(calls,['https://company.example/supplier.pdf']);assert.equal(result.researchTrace[0].status,'succeeded');assert.ok(result.researchTrace.filter(x=>x.provider!=='direct').every(x=>x.status==='skipped'));}finally{globalThis.fetch=original;}
});
test('a claimed PDF with an invalid signature cannot become contact evidence',async()=>{
 const original=globalThis.fetch;globalThis.fetch=async()=>new Response('Invented address accounting@company.example',{headers:{'Content-Type':'application/pdf'}});
 try{await assert.rejects(fetchDirectPublicPage('https://company.example/supplier.pdf'),/PDF signature/);}finally{globalThis.fetch=original;}
});
test('the official contact pass can read a larger catalogue without a paid extractor',async t=>{
 const contact='Sales Manager: Dana Smith - dana@company.example';
 const bytes=Buffer.concat([pdf(contact),Buffer.alloc(2_000_001,32)]);
 t.mock.method(globalThis,'fetch',async()=>new Response(bytes,{headers:{'Content-Type':'application/pdf','Content-Length':String(bytes.length)}}));
 const url='https://company.example/dealer-guide.pdf';
 await assert.rejects(fetchDirectPublicPage(url),/too large/);
 const result=await readPublicBuyerPage({},'workspace',url,{contactDocument:true});
 assert.ok(result.data.markdown.includes(contact));assert.equal(result.data.metadata.source,'direct-pdf');
});

test('official Find buyers PDF uses the bounded contact reader, with Firecrawl absent',async t=>{
 const {officialBuyerPdf}=await import('../src/shortlist-documents.js');
 const url='https://company.example/team.pdf?lang=en';
 const bytes=Buffer.concat([pdf('Sales Manager: Ada Noren - ada@company.example'),Buffer.alloc(2_000_001,32)]);
 t.mock.method(globalThis,'fetch',async()=>new Response(bytes,{headers:{'Content-Type':'application/pdf'}}));
 const read=domain=>readPublicBuyerPage({},'w',url,{skipFirecrawl:true,contactDocument:officialBuyerPdf(url,domain)});
 await assert.rejects(read('elsewhere.example'),e=>e.researchTrace[0].code==='PUBLIC_EXTRACTION_PDF_SIZE');
 const result=await read('company.example');
 assert.match(result.data.markdown,/Ada Noren - ada@company\.example/);
 assert.equal(result.data.metadata.sourceURL,url);
});

test('declared oversize, invalid content and refusal stay distinct',async t=>{
 const replies=[new Response('x',{headers:{'Content-Type':'application/pdf','Content-Length':'12000001'}}),
  new Response('x',{headers:{'Content-Type':'application/pdf'}}),new Response('',{status:403})];
 const fetch=t.mock.method(globalThis,'fetch',async()=>replies.shift());
 const read=()=>readPublicBuyerPage({},'w','https://company.example/team.pdf',{contactDocument:true,stopOnRefusal:true,skipFirecrawl:true});
 for(const kind of ['pdf_size','pdf_content'])await assert.rejects(read(),e=>e.researchTrace[0].failureKind===kind);
 await assert.rejects(read(),{code:'SCOUT_SOURCE_REFUSED'});
 assert.equal(fetch.mock.callCount(),3);
});

test('skip speculative technical files but retain named search hits and ambiguous brochures',async()=>{
 const {reviewShortlistDocuments}=await import('../src/shortlist-documents.js');
 const candidate={domain:'company.example',buyerDiscovery:{pool:[]},people:[{id:'a',name:'Ada',title:'Sales Manager',identityStatus:'pending',companyContactSource:'official_staff'}]};
 const root='https://company.example/',reads=[];
 const run=search=>reviewShortlistDocuments(candidate,{rows:[{url:root,sourceRead:true,links:['datasheet.pdf','wiring-diagram.pdf','brochure.pdf']}],read:async url=>{reads.push(url);},search});
 await run();
 assert.deepEqual(reads,[root+'brochure.pdf']);
 await run(async()=>[{url:root+'datasheet.pdf'}]);
 assert.deepEqual(reads.slice(1),[root+'datasheet.pdf',root+'brochure.pdf']);
});
