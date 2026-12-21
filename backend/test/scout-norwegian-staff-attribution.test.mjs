import test from 'node:test';
import assert from 'node:assert/strict';
import {readPublishedRoster,mergePublishedStaff} from '../src/website-contact-staff.js';

const domain='factory.example',home='https://'+domain+'/',directory=home+'kontakt/';
const roleA='Produksjonssjef / COO',roleB='Teknisk sjef / CTO';
const actualA='ole.anton.stoylen@factory.example',actualB='jens.arne.strandabo@factory.example';
const card=(name,title,mail)=>'### '+name+'\n'+title+'\n[arrow_forward +47 22334455](tel:+4722334455)\n[arrow_forward Send mail](mailto:'+mail+')\n';
const markdown='# Kontakt\n'+card('Ole Anton Støylen',roleA,actualA)+card('Jens Arne Strandabø',roleB,actualB);

async function roster(text=markdown,source=directory){
 const roles=['Production Manager','Technical Director'];
 const c={domain,company:'Fixture Factory',website:home,market:'Norway',buyerRoles:roles,buyerSearchMode:'user_selected_target',people:[]};
 const out=await readPublishedRoster(c,async url=>url===home?{markdown:'# Fixture Factory',links:[directory],metadata:{sourceURL:home}}:{scoutFirstParty:true,markdown:text,metadata:{sourceURL:source}});
 mergePublishedStaff(c,out,{targetMarkets:'Norway',decisionMakers:roles.join(', ')});
 return {out,c};
}
test('official Norwegian roster keeps two exact full-name mailto addresses with their own role and source',async()=>{
 const {out}=await roster();
 const contacts=new Map(out.people.filter(p=>p.publicEmailUrl===directory).map(p=>[p.title,p.publicEmail]));
 assert.equal(contacts.get(roleA),actualA);
 assert.equal(contacts.get(roleB),actualB);
 assert.ok(out.roster.some(p=>p.title===roleA&&p.url===directory));
 assert.ok(out.roster.some(p=>p.title===roleB&&p.url===directory));
});
test('staff contacts stay unconfirmed across cards, off-domain, or if the card publishes competing stock aliases',async()=>{
 for(const bad of [
  markdown.replace(actualA,actualB),
  markdown.replace(actualA,actualA.replace(domain,'outside.example')),
  markdown.replace(actualA+')',actualA+')\n[arrow_forward Send mail](mailto:sales@factory.example)'),
  markdown.replace(actualA+')','info@factory.example)'),
  markdown+'\n'+card('Ole Anton Støylen',roleA,'helpdesk@factory.example'),
  markdown.replace('[arrow_forward Send mail](mailto:'+actualA+')','Contact our colleague at '+actualA)
 ]){
  const {out}=await roster(bad);
  assert.ok(!out.people.some(p=>p.title===roleA&&p.publicEmailUrl===directory));
 }
 const {out}=await roster(markdown,'https://different.example/kontakt/');
 assert.equal(out.people.length,0);
});
