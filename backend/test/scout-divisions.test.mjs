import test from 'node:test';
import assert from 'node:assert/strict';
import {divisionCards,divisionLinks} from '../src/scout-divisions.js';
import '../../customer/contact-confirmation-policy.js';
const c={company:'Forge',domain:'forge.example'};
const a='  * ###### Department Director\n\n* * *\n\nEmma Linden\n+45 2123 4567\nel@forge.example';
const b='  * ###### Regional Manager\n\n* * *\n\nAnna Berg\n+45 2123 4568\nab@forge.example';
const p={url:'https://forge.example/contact',sourceRead:true,markdown:a+'\n\n'+b};
test('use only published same-origin division links within three slots',()=>{
 const links=divisionLinks([{...p,markdown:'[Key persons West](https://other.example/contact) [Key contacts](/logout) '+[1,2,3,4].map(i=>'[Key persons East](/contact?group='+i+')').join(' ')}],c);
 assert.deepEqual(links,[1,2,3].map(i=>p.url+'?group='+i));
});
test('keep section titles and named phones without crossing a separator',()=>{
 const found=divisionCards([p,p],c);
 assert.deepEqual(found.map(r=>[r.name,r.title,r.publicPhone]),[['Emma Linden','Department Director','+45 2123 4567'],['Anna Berg','Regional Manager','+45 2123 4568']]);
 for(const r of found)assert.equal(r.publicNameUrl,p.url);
 for(const patch of [{sourceRead:false},{archived:true},{markdown:a},{markdown:p.markdown.replace('4567','4568')},{markdown:'## Former staff\n'+p.markdown},{url:'https://else.example/team'}])
  assert.deepEqual(divisionCards([{...p,...patch}],c),[]);
});
