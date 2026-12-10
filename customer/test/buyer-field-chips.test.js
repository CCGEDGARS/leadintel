const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),{JSDOM}=require('jsdom');
const D=require('../discovery-engine.js');
const source=fs.readFileSync(require.resolve('../discovery-ui.js'),'utf8');
// Owner spec 10 Dec 2026: five status chips on the opened buyer profile.
// Green = found free, amber = searching, grey = not found (email/phone chips
// start the explicit paid lookup), name chips never paid, lock reason visible.
function chips({person,email='',contact={},loading=false,conflict=false}={}){
 const candidate={domain:'example.com',company:'Example',crmId:'c1',people:[person],peopleStatus:loading?'loading':'complete',publicContactStatus:loading?'loading':'complete'};
 const ctx={
  LeadIntelDiscovery:D,esc:v=>String(v??'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'),
  selectedBuyerKey:(c,p)=>String(p.id),enrichmentPending:new Set(),bridge:()=>({conflict}),crmAuthenticated:()=>true,
  verifiedBuyerEmail:()=>email,buyerActionIdentity:()=>'identity',
  window:{LeadIntelWebsiteScanning:{safeUrl:v=>v||''}},
 };
 vm.createContext(ctx);
 vm.runInContext(source.slice(source.indexOf('function buyerFieldChips('),source.indexOf('async function recheckBuyerContact(')),ctx);
 const html=ctx.buyerFieldChips(candidate,person,contact);
 const dom=new JSDOM(`<div id="host">${html}</div>`);
 return {dom,doc:dom.window.document};
}
const fullPerson=(extra={})=>({id:'1',name:'Karsten Vejsgård',publicName:'Karsten Vejsgård',publicNameUrl:'https://example.com/kontakt',title:'Procurement Director',matchedBuyerRole:'Procurement Director',organization:'Example',...extra});
test('found fields show green with values; a missing phone is a live paid-search chip',()=>{
 const {dom,doc}=chips({person:fullPerson({publicLinkedinUrl:'https://www.linkedin.com/in/karsten'}),email:'kav@example.com'});
 const status=id=>doc.querySelector(`[data-chip="${id}"]`).dataset.chipStatus;
 assert.equal(status('first-name'),'found');assert.equal(status('surname'),'found');
 assert.equal(status('work-email'),'found');assert.equal(status('linkedin'),'found');
 assert.match(doc.querySelector('[data-chip="work-email"]').textContent,/kav@example\.com/);
 const phone=doc.querySelector('[data-chip="work-phone"] button.buyer-chip');
 assert.ok(phone,'missing phone renders as a clickable chip');
 assert.equal(doc.querySelector('[data-chip="work-phone"]').dataset.chipStatus,'missing');
 assert.equal(phone.disabled,false);
 assert.equal(phone.getAttribute('data-prospect-enrich-phone'),'example.com');
 assert.match(phone.title,/Apollo first, then Treg/);
 assert.equal(doc.querySelector('.buyer-chip-lock'),null,'no lock message when the full name is confirmed');
 dom.window.close();
});
test('a first-name-only person locks the paid chips with a visible reason; name chips are never paid',()=>{
 const {dom,doc}=chips({person:fullPerson({name:'Claus',publicName:'Claus'})});
 assert.equal(doc.querySelector('[data-chip="surname"]').dataset.chipStatus,'missing');
 assert.match(doc.querySelector('[data-chip="surname"]').textContent,/Never a paid lookup/);
 assert.equal(doc.querySelector('[data-chip="surname"] button'),null,'the surname chip never starts a paid search');
 for(const id of ['work-email','work-phone']){
  const li=doc.querySelector(`[data-chip="${id}"]`),button=li.querySelector('button.buyer-chip');
  assert.equal(li.dataset.chipStatus,'locked');
  assert.equal(button.disabled,true);
  assert.match(button.title,/Full name not confirmed/);
 }
 assert.match(doc.querySelector('.buyer-chip-lock').textContent,/Paid e-mail and phone need a full name/);
 const refresh=doc.querySelector('[data-chip="linkedin"] button.buyer-chip');
 assert.ok(refresh,'LinkedIn chip stays a free Refresh action');
 assert.equal(refresh.disabled,false);
 assert.equal(refresh.getAttribute('data-recheck-buyer'),'example.com');
 dom.window.close();
});
test('running free research shows amber pending chips instead of paid buttons',()=>{
 const {dom,doc}=chips({person:fullPerson(),loading:true});
 for(const id of ['work-email','work-phone','linkedin'])
  assert.equal(doc.querySelector(`[data-chip="${id}"]`).dataset.chipStatus,'pending',id+' is pending');
 assert.match(doc.querySelector('[data-chip="work-email"]').textContent,/Searching…/);
 dom.window.close();
});
test('a probable surname from contact-data sites says so on the chip',()=>{
 const {dom,doc}=chips({person:fullPerson({nameVerification:'probable'})});
 assert.equal(doc.querySelector('[data-chip="surname"]').dataset.chipStatus,'found');
 assert.match(doc.querySelector('[data-chip="surname"]').textContent,/Probable · from contact-data sites/);
 dom.window.close();
});
test('a provider-listed phone stays amber and unconfirmed, with the paid lookup as the action (Codex P2, PR 1219)',()=>{
 const {dom,doc}=chips({person:fullPerson(),contact:{phone_number:'+45 11 22 33 44',phone_status:'provider_listed',source:'apollo'}});
 const cell=doc.querySelector('[data-chip="work-phone"]');
 assert.equal(cell.dataset.chipStatus,'listed','a listing is never green');
 assert.match(cell.textContent,/\+45 11 22 33 44/);
 assert.match(cell.textContent,/ownership unconfirmed/);
 const button=cell.querySelector('button.buyer-chip');
 assert.ok(button,'the paid confirmation stays one click away');
 assert.equal(button.getAttribute('data-prospect-enrich-phone'),'example.com');
 dom.window.close();
});
