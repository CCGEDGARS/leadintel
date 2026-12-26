const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {JSDOM}=require('jsdom');
const A=require('../account-source-card.js');
const root=path.join(__dirname,'..');

const sheet=rows=>[{name:'Sheet',rows}];
const wait=()=>new Promise(resolve=>setTimeout(resolve,5));

test('an open public site gets no account note; a known or marked site does',()=>{
  assert.equal(A.panel({url:'https://example.com/',authMode:'public'}),'');
  assert.match(A.panel({url:'https://example.com/',authMode:'subscription'}),/needs your own account/);
  const lursoft=A.panel({url:'https://company.lursoft.lv/en/',authMode:'public'},['Latvia']);
  assert.match(lursoft,/needs your own account/);assert.match(lursoft,/€21 a month \(checked 26 Dec 2026\)/);assert.match(lursoft,/do not allow automatic collection/);
  assert.equal(A.facts('https://notlursoft.lv/'),null);
});

test('Open site is a plain new-tab link and no password is asked for',()=>{
  const document=new JSDOM(A.panel({url:'https://datapeeps.dk/',authMode:'subscription'},['Denmark'])).window.document,link=document.querySelector('a');
  assert.equal(link.href,'https://datapeeps.dk/');assert.equal(link.target,'_blank');assert.match(link.rel,/noopener/);
  assert.equal(document.querySelector('input[type=password]'),null);
});

test('the card says what was really read without an account, and nothing before a test',()=>{
  const base={url:'https://datapeeps.dk/',authMode:'subscription'};
  assert.match(A.panel({...base,accessStatus:'not_tested'}),/Not tested yet/);
  assert.match(A.panel({...base,accessStatus:'partial',extractableFields:['company_name','news']}),/could read part of this page: company name, news\./);
  assert.match(A.panel({...base,accessStatus:'no_access',extractableFields:['news']}),/could not read this page\./);
});

test('a site without file export offers no upload',()=>{
  const html=A.panel({url:'https://projektagenten.dk/',authMode:'subscription'},['Denmark']);
  assert.match(html,/offers no file export/);assert.doesNotMatch(html,/data-account-toggle|data-account-upload/);
});

test('text from the source record is escaped',()=>{
  assert.doesNotMatch(A.panel({url:'https://example.com/"><img src=x>',authMode:'subscription',accessStatus:'full',extractableFields:['<img src=x>']},['<img src=x>']),/<img/);
});

test('company websites come from the website column, not from the column of profile links',()=>{
  const found=A.companySites(sheet([
    ['Export 26-12-2026'],['CVR-nr.','Navn','Profil','Hjemmeside','LinkedIn'],
    ['1','Alfa Stål ApS','https://datapeeps.dk/virksomhed/1','www.alfa-staal.example','https://linkedin.com/company/a'],
    ['2','Beta Montage A/S','https://datapeeps.dk/virksomhed/2','https://beta-montage.example/kontakt','https://linkedin.com/company/b'],
    ['3','Gamma ApS','https://datapeeps.dk/virksomhed/3','','https://linkedin.com/company/c'],
    ['4','Alfa Stål Afd. 2','https://datapeeps.dk/virksomhed/4','alfa-staal.example','']
  ]),'https://datapeeps.dk/');
  assert.deepEqual(found.sites,['alfa-staal.example','beta-montage.example']);
  assert.equal(found.repeated,1);assert.equal(found.fromEmail,0);
});

test('a missing website is taken from the company e-mail, never from a private or shared mailbox',()=>{
  const found=A.companySites(sheet([
    ['Virksomhed','E-mail'],['A','kontakt@a-smede.example'],['B','b@gmail.com'],['C','c@mail.dk'],['D','d@bogholder.example'],['E','e@bogholder.example'],['F','f@bogholder.example'],['G','']
  ]));
  assert.deepEqual(found.sites,['a-smede.example']);assert.equal(found.fromEmail,1);assert.equal(found.without,6);assert.equal(found.rows,7);
});

test('three contacts of one company still give its website',()=>{
  for(const head of [['Virksomhed','Person','E-mail'],['Kunde','Person','E-mail']]){
    const found=A.companySites(sheet([head,['Alfa','Anna','anna@alfa.example'],['Alfa','Bo','bo@alfa.example'],['Alfa','Carl','carl@alfa.example']]));
    assert.deepEqual(found.sites,['alfa.example']);assert.equal(found.repeated,2);assert.equal(found.without,0);
  }
});

test('dates, numbers and company forms are no websites, and an empty file finds nothing',()=>{
  assert.deepEqual(A.companySites(sheet([['Navn','Dato'],['Stål A/S','01.02.2026'],['Smed ApS','1.250,50']])).sites,[]);
  assert.deepEqual(A.companySites([]).sites,[]);assert.match(A.preview(A.companySites([])),/No company websites were found/);
});

test('a large file is capped, the rest is reported, and each call stays inside the server limits',()=>{
  const rows=Array.from({length:1600},(_,i)=>[`https://www.${'x'.repeat(40)}${i}.example`]),found=A.companySites(sheet(rows));
  assert.equal(found.sites.length,A.CAP);assert.equal(found.left,100);assert.match(A.preview(found),/the last 100 are left out/);
  const parts=A.batches(found.sites);assert.deepEqual(parts.flat(),found.sites);
  for(const sites of parts){assert.ok(sites.length<=500);assert.ok(JSON.stringify({action:'offer_sites',market:'Denmark',sites}).length<24000);}
});

function setup({api,workspace={id:'w1'},rows=[['Website'],['a.example'],['b.example']]}={}){
  const source={id:'s1',url:'https://datapeeps.dk/',authMode:'subscription'};
  const {window}=new JSDOM(`<div id="m"><article data-source-id="s1">${A.panel(source,['Denmark','Germany'])}</article></div>`);
  const modal=window.document.getElementById('m'),find=name=>modal.querySelector(`[data-account-${name}]`),said=[];
  globalThis.LeadIntelXlsx={read:()=>({SheetNames:['S'],Sheets:{S:{}}}),utils:{sheet_to_json:()=>rows}};
  A.bind(modal,{api,toast:text=>said.push(text),workspaceId:()=>workspace.id,source:()=>source});
  const change=node=>node.dispatchEvent(new window.Event('change',{bubbles:true}));
  return {find,said,async file(){Object.defineProperty(find('file'),'files',{configurable:true,value:[{arrayBuffer:async()=>new ArrayBuffer(1)}]});change(find('file'));await wait();},
    market(value){find('market').value=value;change(find('market'));},right(){find('right').checked=true;change(find('right'));},async add(){find('add').click();await wait();}};
}

test('nothing is sent before the file, the country and the right to use it are all there',async()=>{
  const calls=[],page=setup({api:async(route,options)=>{calls.push([route,JSON.parse(options.body)]);return {added:1,known:1,notCompanies:0};}});
  assert.equal(page.find('upload').hidden,true);page.find('toggle').click();assert.equal(page.find('upload').hidden,false);
  await page.file();assert.match(page.find('status').textContent,/2 rows read, 2 company websites found/);assert.equal(page.find('add').disabled,true);
  page.market('Denmark');assert.equal(page.find('add').disabled,true);page.right();assert.equal(page.find('add').disabled,false);
  await page.add();
  assert.deepEqual(calls,[['/api/company-lists',{action:'offer_sites',market:'Denmark',sites:['a.example','b.example']}]]);
  assert.match(page.find('status').textContent,/1 company was added for Denmark\. 1 was already known\. They are not checked yet/);
  assert.equal(page.find('add').disabled,true,'the same file is not sent twice');
});

test('a changed workspace sends nothing',async()=>{
  const workspace={id:'w1'},calls=[],page=setup({workspace,api:async()=>{calls.push(1);return {};}});
  await page.file();page.market('Denmark');page.right();workspace.id='w2';await page.add();
  assert.equal(calls.length,0);assert.match(page.find('status').textContent,/workspace changed/);
});

test('the file cannot be changed while it is being sent',async()=>{
  let answer;const page=setup({api:()=>new Promise(resolve=>{answer=resolve;})});
  await page.file();page.market('Denmark');page.right();await page.add();
  assert.equal(page.find('file').disabled,true);assert.equal(page.find('market').disabled,true);
  answer({added:2});await wait();assert.equal(page.find('file').disabled,false);assert.match(page.find('status').textContent,/2 companies were added/);
});

test('a refused call is shown and can be tried again',async()=>{
  const page=setup({api:async()=>{throw new Error('Sign in to manage Intelligence Sources');}});
  await page.file();page.market('Denmark');page.right();await page.add();
  assert.match(page.find('status').textContent,/Sign in/);assert.equal(page.find('add').disabled,false);
});

test('Preferred Sources shows the card, binds it and marks a known site as an account site',()=>{
  const ui=fs.readFileSync(path.join(root,'intelligence-sources-ui.js'),'utf8');
  assert.match(ui,/^import '\.\/account-source-card\.js\?v=/);
  const {window}=new JSDOM('<div id="website-scanning-monitor"></div>',{url:'https://app.example/',runScripts:'outside-only'});
  window.CSS={escape:String};window.localStorage.setItem('leadintel_customer_v2_state',JSON.stringify({targetMarkets:['Latvia']}));
  window.LeadIntelServerBridge={session:{authenticated:true},workspace:{id:'w1'}};const posts=[];
  window.fetch=async(url,options)=>{if(options.method==='POST'){posts.push(JSON.parse(options.body));return {ok:true,json:async()=>({source:{id:'s2',name:'Lursoft',url:'https://www.lursoft.lv/',authMode:'subscription'}})};}return {ok:true,json:async()=>({sources:[{id:'s1',name:'Open site',url:'https://example.com/',authMode:'public'}]})};};
  window.eval(fs.readFileSync(path.join(root,'account-source-card.js'),'utf8'));window.eval(ui.replace(/^import .*$/m,''));
  return (async()=>{
    await window.LeadIntelIntelligenceSources.open();const d=window.document;
    assert.equal(d.querySelectorAll('.source-card').length,1);assert.equal(d.querySelectorAll('[data-account-source]').length,0);
    d.querySelector('#preferred-source-url').value='https://www.lursoft.lv/';
    d.querySelector('#source-intel-quick-add').dispatchEvent(new window.Event('submit',{bubbles:true,cancelable:true}));await wait();
    assert.equal(posts[0].auth_mode,'subscription');assert.equal(d.querySelectorAll('[data-account-source]').length,1);
    d.querySelector('[data-account-toggle]').click();assert.equal(d.querySelector('[data-account-upload]').hidden,false);assert.equal(d.querySelector('[data-account-market]').value,'Latvia');
  })();
});
