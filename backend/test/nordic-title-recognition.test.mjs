import test from 'node:test';
import assert from 'node:assert/strict';
import {websiteStaffCards} from '../src/website-contact-staff.js';
import {managementShortlist} from '../src/website-management.js';

// Danish, Norwegian and Swedish staff pages publish titles in the local
// language. These used to be dropped because only English words and a few
// Danish terms counted as a role (7 Dec 2026).
const nordic=[['Ola Nordmann','Innkjøpssjef'],['Kari Hansen','Daglig leder'],['Lars Berg','Produksjonssjef'],['Johan Ström','Inköpschef'],['Søren Larsen','Indkøbschef'],['Jens Nielsen','Værkfører'],['Hilde Bakke','Styreleder']];
const flat=rows=>'# Ledelse\n\n'+rows.map(([n,t])=>`## ${n}\n${t}\n`).join('\n');
// Nested cards (name heading, title subheading) also need a published work
// email, phone or LinkedIn profile, as before.
const nested=rows=>'# Våre ansatte\n\n'+rows.map(([n,t])=>`## ${n}\n### ${t}\nE-post: ${n.split(' ')[0].toLowerCase().normalize('NFKD').replace(/[^a-z]/g,'')}@firma.example\n`).join('\n');

test('staff cards keep Danish, Norwegian and Swedish titles on official pages',()=>{
 for(const path of ['/om-oss/ansatte','/ledelse','/kontakt','/om-os/medarbejdere','/om-oss/styret']){
  for(const markdown of [flat(nordic),nested(nordic)]){
   const cards=websiteStaffCards({url:'https://firma.example'+path,markdown,sourceRead:true},{domain:'firma.example'});
   const titles=new Map(cards.map(p=>[p.name,p.title]));
   for(const [name,title] of nordic)assert.equal(titles.get(name),title,`${path}: ${name} (${title}) lost`);
  }
 }
});

test('local title words do not turn an ordinary page into a staff list',()=>{
 const markdown='# Produkter\n\n## Stålkonstruktioner\nVi leder markedet\n\n## Service\nAnsvarlig rådgivning\n';
 const cards=websiteStaffCards({url:'https://firma.example/produkter',markdown,sourceRead:true},{domain:'firma.example'});
 assert.deepEqual(cards,[]);
});

test('manager shortlist keeps local titles and ranks buyers above board roles',()=>{
 const titles=['Daglig leder','Innkjøpssjef','Innkjøpsansvarlig','Produksjonssjef','Driftssjef','Verkstedsjef','Inköpschef','Platschef','Indkøbschef','Værkfører','Adm. direktør','Verkställande direktör','Styreleder','Avdelingsleder produksjon'];
 const names=['Ola Nordmann','Kari Hansen','Lars Berg','Anne Lund','Per Olsen','Nina Holm','Johan Ström','Eva Nyberg','Mette Jensen','Jens Nielsen','Bo Kristensen','Sara Lind','Hilde Bakke','Trond Vik'];
 const people=titles.map((title,i)=>({name:names[i],title,identityOrigin:'official',publicNameUrl:'https://firma.example/om-oss/ansatte'}));
 const out=managementShortlist(people,20,''),order=out.map(p=>p.title);
 for(const title of titles)assert.ok(order.includes(title),`${title} lost from shortlist`);
 for(const buyer of ['Innkjøpssjef','Inköpschef','Indkøbschef','Produksjonssjef'])assert.ok(order.indexOf(buyer)<order.indexOf('Styreleder'),`${buyer} ranked below the board chair`);
});

test('local foreman words do not match inside English titles',()=>{
 const people=[['Anna Smith','Purchasing Manager'],['Ben Carter','CEO'],['Cara Lee','Performance Marketing Manager']].map(([name,title])=>({name,title,identityOrigin:'official',publicNameUrl:'https://firma.example/team'}));
 assert.deepEqual(managementShortlist(people,2,'').map(p=>p.title).sort(),['CEO','Purchasing Manager']);
 const nordic=[['Anna Lund','Produktionsförman'],['Per Olsen','Verkstadsförman']].map(([name,title])=>({name,title,identityOrigin:'official',publicNameUrl:'https://firma.example/om-oss/ansatte'}));
 assert.equal(managementShortlist(nordic,5,'').length,2);
});
