import test from 'node:test';
import assert from 'node:assert/strict';
import {storageDb} from './workspace-storage-fixture.mjs';
import {sha256} from '../src/security.js';
import {handleCrmRoute} from '../src/crm-routes.js';
import {isContactSuppressed} from '../src/contact-suppression.js';

// Audit 7 Dec 2026, finding 1: a reply recorded by hand in Delivery must reach the same do-not-contact list
// that Send all, automation and follow-ups consult; before this, only mailbox-synced replies did.
async function fixture(){
 const DB=storageDb(),env={DB};
 DB.raw.prepare("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES(?,'storage-owner','2099-01-01')").run(await sha256('manual-opt-out'));
 DB.raw.exec("INSERT INTO crm_companies(id,workspace_id,normalized_domain,company_name,lifecycle_status,first_seen_at,last_seen_at,created_at,updated_at) VALUES('opt-co','storage-w1','buyer.example','Buyer Company','prospect','now','now','now','now')");
 const reply=(category,recipient='Buyer@Buyer.example')=>handleCrmRoute(new Request('https://fixture/api/crm/companies/opt-co/activities?workspace_id=storage-w1',{method:'POST',headers:{Cookie:'leadintel_session=manual-opt-out','Content-Type':'application/json'},body:JSON.stringify({id:'manual-reply-'+category,type:'email.reply_received',channel:'manual',direction:'inbound',summary:'Reply recorded',metadata:{category,recipient,reply_id:'r-'+category}})}),env,{});
 return {DB,reply};
}
test('a hand-recorded unsubscribe reply suppresses the exact recipient for every later send',async()=>{
 const f=await fixture();
 const response=await f.reply('unsubscribe');assert.equal(response.status,200);const body=await response.json();
 assert.equal(body.suppressed,'buyer@buyer.example');
 assert.equal(await isContactSuppressed(f.DB,'storage-w1','buyer@buyer.example'),true);
 assert.equal(await isContactSuppressed(f.DB,'storage-w2','buyer@buyer.example'),false,'other workspaces are untouched');
 assert.equal(f.DB.raw.prepare("SELECT COUNT(*) n FROM crm_activities WHERE activity_type='email.reply_received'").get().n,1,'the reply is still in CRM history');
 const again=await f.reply('unsubscribe');assert.equal(again.status,200,'recording it twice stays safe');
});
test('other reply categories do not suppress',async()=>{
 const f=await fixture();
 for(const category of ['positive','not_now','objection','neutral']){const response=await f.reply(category);assert.equal(response.status,200);assert.equal((await response.json()).suppressed,undefined);}
 assert.equal(await isContactSuppressed(f.DB,'storage-w1','buyer@buyer.example'),false);
});
