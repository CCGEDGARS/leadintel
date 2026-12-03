import test from 'node:test';
import assert from 'node:assert/strict';
import {companyEmailPattern,patternAddress,checkPatternEmails} from '../src/buyer-email-pattern.js';

const found=email=>({status:'found',email,domain:'exaco.com'});
const exaco=()=>({domain:'exaco.com',company:'EXACO',people:[
 {id:'s',name:'Scott Richey',title:'General Manager',waterfallEmail:found('scott@exaco.com')},
 {id:'a',name:'Andrew Cook',title:'Founder',waterfallEmail:found('andrew@exaco.com')},
 {id:'k',name:'Kim Cook',title:'Founder',waterfallEmail:found('kim.cook@exaco.com')},
 {id:'c',name:'Claudia Hausken',title:'Customer Service Manager',waterfallEmail:found('claudia@exaco.com')},
 {id:'m',name:'Michael',title:'Sales Manager',identityStatus:'pending'},
 {id:'j',name:'Jodie',title:'Marketing',identityStatus:'pending'}
]});

test('the EXACO addresses give the first-name pattern and first-name staff get an address',()=>{
 const pattern=companyEmailPattern(exaco());
 assert.equal(pattern.shape,'first');assert.equal(pattern.count,3);assert.equal(pattern.total,4);
 assert.equal(patternAddress({name:'Michael'},pattern),'michael@exaco.com');
 assert.equal(patternAddress({name:'José'},pattern),'jose@exaco.com');
});

test('no pattern without two agreeing examples and a two-thirds majority',()=>{
 const c=exaco();c.people=c.people.slice(0,1).concat([{id:'k',name:'Kim Cook',title:'Founder',waterfallEmail:found('kim.cook@exaco.com')}]);
 assert.equal(companyEmailPattern(c),null);
});

test('mailbox check: deliverable only when a made-up address is rejected; catch-all stays unconfirmed',async()=>{
 const asked=[];
 const verify=async(_env,_ws,emails)=>{asked.push(...emails);return emails.map(email=>({status:email.startsWith('zz-')?'invalid':email==='michael@exaco.com'?'deliverable':'invalid'}));};
 const c=exaco();
 const summary=await checkPatternEmails({}, {workspaceId:'w'},c,c.people,{verify,random:()=>'r'});
 assert.deepEqual(asked,['zz-r-check@exaco.com','michael@exaco.com','jodie@exaco.com']);
 assert.equal(summary.deliverable,1);
 assert.equal(c.people[4].patternEmail.mailbox,'deliverable');assert.equal(c.people[5].patternEmail.mailbox,'invalid');
 assert.deepEqual(c.people[4].patternEmail.examples,['scott@exaco.com','andrew@exaco.com','claudia@exaco.com']);
 const again=await checkPatternEmails({}, {workspaceId:'w'},c,c.people,{verify,random:()=>'r'});
 assert.equal(again.checked,0,'a checked address is not paid for twice');
 const d=exaco();
 const all=await checkPatternEmails({}, {workspaceId:'w'},d,d.people,{verify:async(_e,_w,emails)=>emails.map(()=>({status:'deliverable'})),random:()=>'r'});
 assert.equal(all.status,'catch_all');assert.equal(d.people[4].patternEmail.mailbox,'catch_all');
});

test('the Nordisk Staal initials addresses give the initials pattern (owner run, 3 Dec)',()=>{
 const found=email=>({status:'found',email,domain:'nordisk-staal.dk'});
 const c={domain:'nordisk-staal.dk',company:'Nordisk Staal',people:[
  {id:'1',name:'Jan Sørensen',title:'CEO',waterfallEmail:found('js@nordisk-staal.dk')},
  {id:'2',name:'Jesper Themsen',title:'Production Director',waterfallEmail:found('jt@nordisk-staal.dk')},
  {id:'3',name:'Claus',title:'Project Manager',identityStatus:'pending'}
 ]};
 const pattern=companyEmailPattern(c);
 assert.equal(pattern.shape,'initials');assert.equal(pattern.count,2);
 assert.equal(patternAddress({name:'Claus Mathiesen'},pattern),'cm@nordisk-staal.dk');
 assert.ok(!patternAddress({name:'Claus'},pattern),'no address while the surname is unknown');
});
