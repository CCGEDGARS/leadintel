import test from 'node:test';
import assert from 'node:assert/strict';
import {contentFirst} from '../src/page-main-content.js';

// Shape of Per Aarsleff's about page as the direct reader returns it (24 Dec 2026): a menu of several hundred link
// lines, then the company text and the head-office address. The reading limit kept only the menu.
const menu=Array.from({length:400},(_,i)=>`[Competence ${i}](https://contractor.example/world/area-${i}/competence-level-${i})`).join('\n');
const body='# About Contractor\nContractor A/S employs 8,900 people.\n[Read the annual report](https://contractor.example/report) for the figures.\n#### Head office\nMain Street 1, 8260 Viby J';
const page='Contractor A/S - About\n'+menu+'\n'+body;

test('a page under the limit is returned unchanged',()=>{
 const short='Contractor A/S\n'+menu.slice(0,3000)+'\n'+body;
 assert.equal(contentFirst(short),short);
});
test('on a page over the limit the long menu moves behind the content and nothing is lost',()=>{
 assert.ok(page.length>16000&&!page.slice(0,16000).includes('8,900'));
 const out=contentFirst(page),cut=out.slice(0,16000);
 for(const fact of ['Contractor A/S - About','employs 8,900 people','Main Street 1, 8260 Viby J','[Read the annual report]'])assert.ok(cut.includes(fact),fact);
 assert.ok(out.indexOf('Head office')<out.indexOf('[Competence 0]'));
 assert.deepEqual(out.split('\n').filter(Boolean).sort(),page.split('\n').filter(Boolean).sort());
});
test('a long page without a menu is returned unchanged',()=>{
 const prose=Array.from({length:500},(_,i)=>`Paragraph ${i} describes the work with a [link](https://contractor.example/${i}) inside the sentence.`).join('\n');
 assert.equal(contentFirst(prose),prose);
});
test('over the limit, picture addresses and link tooltips go first, so the footer address stays in the cut',()=>{
 const card=i=>`![Referenz ${i}](https://muster-stahlbau.de/fileadmin/_processed_/${'a'.repeat(120)}/bild(${i}).webp)\n\n[Projekt ${i}](https://muster-stahlbau.de/projekt-${i}/ "Zum Projekt ${i} mit langem Hinweis")\n\nHalle ${i} wurde fertig.`;
 const body=Array.from({length:70},(_,i)=>card(i)).join('\n\n')+'\n\nMusterweg 3\n12345 Musterstadt',out=contentFirst(body);
 assert.ok(body.length>16000&&!body.slice(0,16000).includes('12345 Musterstadt'));
 assert.ok(out.slice(0,16000).includes('12345 Musterstadt'));
 for(let i=0;i<70;i++)assert.ok(out.includes(`[Projekt ${i}](https://muster-stahlbau.de/projekt-${i}/)`)&&out.includes(`Halle ${i} wurde fertig.`));
 assert.ok(!out.includes('.webp')&&!out.includes('Hinweis'));
});
test('a long menu and many pictures on one page: the text and the footer address both stay in the cut',()=>{
 const menu=Array.from({length:120},(_,i)=>`- [Leistung ${i}](https://muster-stahlbau.de/leistungen/leistung-nummer-${i}/unterseite-${i} "Leistung ${i}")`).join('\n');
 const cards=Array.from({length:60},(_,i)=>`![Halle ${i}](https://muster-stahlbau.de/bilder/${'b'.repeat(140)}-${i}.jpg)\n\nHalle ${i} steht seit Mai.`).join('\n\n');
 const page=menu+'\n\nWir bauen Stahlhallen.\n\n'+cards+'\n\nMusterweg 3\n12345 Musterstadt',cut=contentFirst(page).slice(0,16000);
 assert.ok(!page.slice(0,16000).includes('12345 Musterstadt'));
 for(const text of ['Wir bauen Stahlhallen.','Halle 59 steht seit Mai.','12345 Musterstadt'])assert.ok(cut.includes(text),text);
 assert.ok(contentFirst(page).includes('](https://muster-stahlbau.de/leistungen/leistung-nummer-119/unterseite-119)'));
});
