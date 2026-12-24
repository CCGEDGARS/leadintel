const test=require('node:test'),assert=require('node:assert/strict'),path=require('node:path');
const load=()=>{const file=path.resolve(__dirname,'../evidence-policy.js');delete require.cache[file];return require(file);};
// Every ranking looks up each company in CRM by its address, so the same addresses are read over and over.
test('an address is worked out once, however often a page asks',()=>{
 const P=load(),Original=globalThis.URL;let parsed=0;globalThis.URL=class extends Original{constructor(...args){super(...args);parsed++;}};
 try{for(let i=0;i<500;i++)for(let k=0;k<20;k++)assert.equal(P.companyDomain('https://www.Firm'+k+'.example/contact'),'firm'+k+'.example');}finally{globalThis.URL=Original;}
 assert.equal(parsed,20);
});
test('remembered answers equal fresh ones for every kind of input, also past the limit',()=>{
 const P=load(),inputs=['','  ',null,undefined,0,42,{},[],['a.example'],'a b','ftp://a.example','mailto:x@a.example','https://support.a.example/x','support.a.example','www.A.example.','http://a.example:8080/p?q=1','é.example','x'.repeat(2500)+'.example',new URL('https://www.b.example/x')];
 for(let round=0;round<2;round++)for(const value of inputs){const fresh=load();assert.equal(P.host(value),fresh.host(value));assert.equal(P.companyDomain(value),fresh.companyDomain(value));}
 for(let i=0;i<5200;i++)assert.equal(P.companyDomain('n'+i+'.example'),'n'+i+'.example');
 assert.equal(P.companyDomain('n1.example'),'n1.example');
});
