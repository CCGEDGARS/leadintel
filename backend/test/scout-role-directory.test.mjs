import test from 'node:test';
import assert from 'node:assert/strict';
import {roleDirectory} from '../src/scout-role-directory.js';
import '../../customer/contact-confirmation-policy.js';
const company={company:'Forge',domain:'forge.example'};
const a='Afdelingschef\nEmma Linden, el@forge.example\n+45 40 35 19 63';
const b='Projektleder\nErik Birch, eb@forge.example\n+45 40 35 19 64';
const page={url:'https://forge.example/team',sourceRead:true,markdown:a+'\n\n'+b};
test('exact repeated role-first blocks retain only their published channels and quotes',()=>{
 const rows=JSON.parse(JSON.stringify(roleDirectory([page,page],company)));
 assert.deepEqual(rows.map(p=>[p.name,p.title,p.publicEmail,p.publicPhone]),[['Emma Linden','Afdelingschef','el@forge.example','+45 40 35 19 63'],['Erik Birch','Projektleder','eb@forge.example','+45 40 35 19 64']]);
 for(const p of rows){
  assert.equal(p.publicNameUrl,page.url);
  assert.ok(page.markdown.replace(/\s+/g,' ').includes(p.publicPhoneEvidence.quote));
 }
 assert.deepEqual(roleDirectory([page],company,rows),[]);
});
test('reject mixed, duplicate, historical and unread sources',()=>{
 for(const patch of [{markdown:a},{markdown:a+'\n'+b.replace('19 64','19 63')},{markdown:a+'\n'+b.replace('eb@','el@')},{markdown:a+'\n'+b.replace('eb@forge','eb@other')},{markdown:'## Former staff\n'+page.markdown},{sourceRead:false},{archived:true},{url:'https://other.example/team'},{evidenceKind:'search_excerpt'},{scoutHold:'blocked'}])
  assert.deepEqual(roleDirectory([{...page,...patch}],company),[]);
});
