import test from 'node:test';
import assert from 'node:assert/strict';
import {recoveryRoute} from '../src/scout-recovery.js';
const root='https://fixture.dk/';
const candidate={company:'Fixture A/S',domain:'fixture.dk',buyerRoles:['Project Manager']};
const home={url:root,scoutFirstParty:true,sourceRead:true,
 links:['procurement','purchasing','einkauf','indkob','team#leaders','team','https://outside.dk/team','kontakt?token=x']};
test('already covered and irrelevant routes do not crowd out the staff page',()=>{
 const select=(changes={},attempted=[])=>recoveryRoute(candidate,[{...home,...changes}],attempted,new Map());
 assert.equal(select(),root+'team');
 assert.equal(select({},[root+'team']),undefined);
 assert.equal(select({sourceRead:false}),undefined);
 assert.equal(select({scoutHold:'publisher_refused'}),undefined);
 assert.equal(select({},[root,root+'contact',root+'staff']),undefined);
 assert.equal(recoveryRoute({...candidate,buyerRoles:['Purchasing']},[home],[],new Map()),root+'procurement');
});
