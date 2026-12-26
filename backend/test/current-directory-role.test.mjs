import test from 'node:test';
import assert from 'node:assert/strict';
import '../../customer/discovery-engine.js';
import {reconcileDirectoryRoles} from '../src/current-directory-role.js';
const D=globalThis.LeadIntelDiscovery;
const fixture=()=>{
 const domain='harbor.example',name='Ada Noren',email='ada@'+domain;
 const page=(path,title,archive)=>({url:'https://'+domain+'/'+path,sourceRead:true,
  markdown:'**'+name+'**\n'+title+'\nMobile +1 202 555 0110\n['+email+']('+ (archive?'https://web.archive.org/web/20200302141159/':'')+'mailto:'+email+')'});
 const pages=[page('project','CEO',true),page('contact-us/','Engineer',false)];
 const person={id:'a',publicName:name,name,title:'CEO',publicNameUrl:pages[0].url,organization:'Harbor',companyContactSource:'official_staff',publicEmail:email,publicPhone:'+12025550110',identitySource:'public'};
 const officialStaffRoster=pages.map((p,i)=>({name,title:i?'Engineer':'CEO',url:p.url}));
 const candidate={domain,company:'Harbor',people:[person],buyerDiscovery:{officialStaffRoster,pool:[person]}};
 return {candidate,pages,person};
};
test('direct directory card supersedes conflicting archived card with same identity in either page order',()=>{
 for(const reverse of [true,false]){
  const {candidate,pages,person}=fixture(),before=structuredClone(candidate.buyerDiscovery.officialStaffRoster);
  const url=pages[1].url;
  reconcileDirectoryRoles(candidate,reverse?pages.reverse():pages,{},D);
  const after=JSON.parse(JSON.stringify(candidate));
  for(const p of [after.people[0],after.buyerDiscovery.pool[0]]){
   assert.equal(p.title,'Engineer');assert.equal(p.publicNameUrl,url);
   assert.equal(p.publicEmail,person.publicEmail);assert.equal(p.publicPhone,person.publicPhone);
  }
  assert.deepEqual(after.buyerDiscovery.officialStaffRoster,before);
 }
});
test('leave manual decisions, missing proof, foreign pages and different mailboxes alone',()=>{
 for(const mutate of [
  ({person})=>person.kept=true,({person})=>person.identitySource='manual',
  ({pages})=>pages[1].sourceRead=false,({pages})=>pages[1].url='https://other.example/team',
  ({pages})=>pages[1].markdown=pages[1].markdown.replaceAll('ada@','eva@'),
  ({pages})=>pages[0].markdown=pages[0].markdown.replace('web.archive.org','other.example'),
  ({pages})=>pages[1].markdown=pages[1].markdown.replace('Mobile','**Other Person**')
 ]){
  const f=fixture();mutate(f);
  const before=structuredClone(f.candidate);
  reconcileDirectoryRoles(f.candidate,f.pages,{},D);
  assert.deepEqual(f.candidate,before);
 }
});
