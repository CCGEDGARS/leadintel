import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {outboundRecipientLocked,outboundRecipientAllowed,assertOutboundRecipientAllowed} from '../src/outbound-email.js';

test('recipient lock follows the global-stop rule: only an exact "off" opens it once the variable exists',()=>{
 assert.equal(outboundRecipientLocked({}),false);
 assert.equal(outboundRecipientLocked({OUTBOUND_RECIPIENT_LOCK:'off'}),false);
 for(const value of ['test_only','on','','OFF','of'])assert.equal(outboundRecipientLocked({OUTBOUND_RECIPIENT_LOCK:value}),true,value);
});

test('a locked server only allows listed test addresses, case- and space-insensitive',()=>{
 const env={OUTBOUND_RECIPIENT_LOCK:'test_only',OUTBOUND_TEST_RECIPIENTS:' Test@Inbox.example , second@inbox.example'};
 assert.equal(outboundRecipientAllowed(env,'test@inbox.example'),true);
 assert.equal(outboundRecipientAllowed(env,' SECOND@inbox.example '),true);
 for(const recipient of ['buyer@prospect.example','','inbox.example',undefined])assert.equal(outboundRecipientAllowed(env,recipient),false,String(recipient));
 assert.equal(outboundRecipientAllowed({OUTBOUND_RECIPIENT_LOCK:'test_only'},'test@inbox.example'),false);
 assert.equal(outboundRecipientAllowed({OUTBOUND_RECIPIENT_LOCK:'off'},'buyer@prospect.example'),true);
 assert.throws(()=>assertOutboundRecipientAllowed(env,'buyer@prospect.example'),e=>e.code==='OUTBOUND_RECIPIENT_LOCKED'&&e.deliveryNotAttempted===true&&e.retryable===false);
 assert.doesNotThrow(()=>assertOutboundRecipientAllowed(env,'test@inbox.example'));
});

test('production config ships with the lock on and only the owner test inbox listed',()=>{
 const toml=fs.readFileSync(new URL('../wrangler.toml',import.meta.url),'utf8');
 assert.match(toml,/^OUTBOUND_RECIPIENT_LOCK = "test_only"$/m);
 assert.match(toml,/^OUTBOUND_TEST_RECIPIENTS = "euntals@gmail\.com"$/m);
});
