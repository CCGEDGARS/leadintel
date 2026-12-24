const test=require('node:test'),assert=require('node:assert/strict');
globalThis.window=globalThis;require('../evidence-policy.js');const D=require('../discovery-engine.js');
test('address answers are the same on the first, repeated and refilled reads',()=>{
 const cases=[['https://www.Example.com/a','example.com'],['  example.com ','example.com'],['www.example.com/x?y=1','example.com'],['',''],[null,''],[undefined,''],['not a url','']];
 const expect=()=>{for(const [input,domain]of cases)assert.equal(D.canonicalDomain(input),domain,String(input));};
 expect();expect();
 for(let i=0;i<9000;i++)assert.equal(D.canonicalDomain('https://www.site'+i+'.example/p'),'site'+i+'.example');
 expect();
 const long='https://example.com/'+'x'.repeat(900);assert.equal(D.canonicalDomain(long),'example.com');assert.equal(D.canonicalDomain(long),'example.com');
});
