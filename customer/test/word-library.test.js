const test=require('node:test'),assert=require('node:assert/strict'),path=require('node:path'),D=require('../discovery-engine.js');
// The foreign word library (docs/word-library/). Every local word that once caused a mistake is a case in
// cases.json and is run here through the same ranking and page-address checks the product uses, so the mistake cannot
// come back unnoticed. A "waiting" case is a measured miss that is not fixed yet: it must still miss, so the day the
// word is added this test asks for the case to be marked live (and the register never claims a fix that is not there).
const library=require('../../docs/word-library/cases.json');
const profile={decisionMakers:library.profileRoles};
// A case may bring its own buyer roles ("roles"): a title such as "Category Manager" only counts for a seller whose profile
// asks for it. Such a case expects "any" (the title fills one of those roles) or "none".
const role=(title,roles)=>D.selectDecisionMakers([{id:'p',name:'Anna Eksempel',title}],roles?{decisionMakers:roles}:profile,20)[0]?.matchedBuyerRole||'';
const families={Executive:/Executive leadership/,Procurement:/Procurement/,Operations:/Operations|Production|Workshop/,Project:/Project|Site|Installation/,Technical:/Technical/};
const page={'staff-page':pathname=>D.localStaffPath(pathname)?'staff':'none','contact-page':pathname=>D.localContactPath(pathname)?'contact':'none','about-page':pathname=>D.localAboutPath(pathname)?'about':'none',management:title=>D.managementTitle(title)?'management':'none',
  heading:text=>D.hasFullBuyerName(text)?'none':'not-a-name',
  // The words a public profile snippet prints around the current job: the label before the employer ("Erfaring: X")
  // and the word for "until now" in a job entry ("feb. 2021 – nu"). Read on an invented person and company.
  'profile-label':label=>D.tracePublicBuyers([{url:'https://dk.linkedin.com/in/anna-eksempel',title:'Anna Eksempel - Formand | LinkedIn',description:'Formand · '+label+': Eksempel Gruppen a/s · Sted: Odense'}],'Eksempel Gruppen a/s',{decisionMakers:'Formand',companyDomain:'eksempelgruppen.dk'}).people.length?'employer':'none',
  'profile-current-job':word=>D.tracePublicBuyers([{url:'https://dk.linkedin.com/in/anna-eksempel',title:'Anna Eksempel - Formand, værksted ...',description:'Formand. Eksempel Gruppen a/s. feb. 2021 – '+word+' 5 ... '}],'Eksempel Gruppen a/s',{decisionMakers:'Formand',companyDomain:'eksempelgruppen.dk'}).people.length?'current':'none'};
const reads=(entry,example)=>{
  if(entry.kind==='title'){const got=role(example,entry.roles);return entry.expect==='none'?!got:entry.expect==='any'?Boolean(got)&&got!=='Executive leadership':families[entry.expect].test(got);}
  return page[entry.kind](example)===entry.expect;
};

test('every case in the word library is complete and names no person or contact',()=>{
  const ids=new Set();
  for(const entry of library.cases){
    assert.match(entry.id||'',/^[a-z0-9-]{3,60}$/,'id: '+entry.id);assert.ok(!ids.has(entry.id),'duplicate id '+entry.id);ids.add(entry.id);
    assert.ok(['title','staff-page','contact-page','about-page','management','heading','profile-label','profile-current-job'].includes(entry.kind),entry.id+': kind');
    assert.ok(['live','waiting'].includes(entry.status),entry.id+': status');
    assert.ok(entry.kind==='title'?entry.expect==='none'||(entry.roles?entry.expect==='any':Boolean(families[entry.expect])):['staff','contact','about','management','not-a-name','employer','current','none'].includes(entry.expect),entry.id+': expect');
    assert.ok(Array.isArray(entry.examples)&&entry.examples.length,entry.id+': examples');
    for(const field of ['language','seen','mistake'])assert.ok(String(entry[field]||'').trim(),entry.id+': '+field);
    if(entry.status==='live')assert.ok(String(entry.fixedIn||'').trim(),entry.id+': a live case names the change that fixed it');
    // General words only. An e-mail address, a phone number or a web address in an example is a leaked contact.
    for(const example of entry.examples)assert.doesNotMatch(example,/@|\d{4,}|https?:|www\./i,entry.id+': '+example);
  }
});

for(const entry of library.cases.filter(item=>item.status==='live'))test('word library, live: '+entry.id,()=>{
  for(const example of entry.examples)assert.ok(reads(entry,example),entry.language+' "'+example+'" must read as '+entry.expect+' (case '+entry.id+': '+entry.mistake+')');
});

for(const entry of library.cases.filter(item=>item.status==='waiting'))test('word library, waiting: '+entry.id,()=>{
  const fixed=entry.examples.filter(example=>reads(entry,example));
  assert.equal(fixed.length<entry.examples.length,true,'case '+entry.id+' now reads correctly: set its status to "live" and name the change in "fixedIn" (docs/word-library/cases.json)');
});

// Search and ranking must know the same words. Scout asks the web for local titles (backend/src/scout-local-search.js);
// on 23 Dec 2026 eight of them ("Supply Chain Manager" in every market, "Projekt Manager", "Korjaamopäällikkö" ...)
// got no role from the ranking, so a person found under that title was dropped again.
test('every title Scout searches for gets a buyer role from the ranking',async()=>{
  globalThis.LeadIntelDiscovery=D;
  const search=await import(require('node:url').pathToFileURL(path.join(__dirname,'../../backend/src/scout-local-search.js')).href);
  const buyerRoles=library.profileRoles.split(/;\s*/);
  for(const market of ['Denmark','Germany','Sweden','Norway','Netherlands','Finland']){
    const unranked=search.localRoles({market,buyerRoles}).filter(title=>!role(title));
    assert.deepEqual(unranked,[],market+': searched but not ranked');
  }
});

// Search words and page phrases (docs/word-library/search-words.json): partner names, page names, signals and deal
// terms per language. Only "live" words may be read by the product; "draft" and "sourced" words wait for a checked
// source and a reader. The same honesty rule as for titles: a live word must be read, a waiting word must not be.
const searchWords=require('../../docs/word-library/search-words.json');
const Market=require('../market-engine.js');
const partnerProfile=text=>Market.channelProject({idealCustomer:text});
test('every search-word entry is complete, uses a known partner kind and names no company, person or contact',()=>{
  const ids=new Set();
  for(const entry of searchWords.entries){
    assert.match(entry.id||'',/^[a-z0-9-]{3,80}$/,'id: '+entry.id);assert.ok(!ids.has(entry.id),'duplicate id '+entry.id);ids.add(entry.id);
    assert.match(entry.language||'',/^[a-z]{2}$/,entry.id+': language');
    assert.ok(['partner-name','partner-page','partner-signal','deal-term','profile-term','buyer-type','event-term','call-us','size-list','guard'].includes(entry.use),entry.id+': use');
    if(entry.partnerKind)assert.ok(Object.hasOwn(Market.PARTNER_KINDS,entry.partnerKind),entry.id+': partner kind must be one the Setup step offers');
    assert.ok(['draft','sourced','live'].includes(entry.status),entry.id+': status');
    assert.ok(String(entry.source||'').trim(),entry.id+': source');
    if(entry.status==='live')for(const field of ['readBy','fixedIn'])assert.ok(String(entry[field]||'').trim(),entry.id+': a live entry names '+field);
    assert.ok(Array.isArray(entry.words)&&entry.words.length,entry.id+': words');
    for(const word of entry.words)assert.doesNotMatch(word,/@|\d{4,}|https?:|www\.|\.[a-z]{2,3}\b/i,entry.id+': '+word);
  }
});
test('a word is filed once per language and use, and never both as a guard and as a search word',()=>{
  const seen=new Map();
  for(const entry of searchWords.entries)for(const word of entry.words){
    const key=entry.language+'|'+word.toLowerCase(),before=seen.get(key)||[];
    for(const other of before){
      assert.ok(other.use!==entry.use,word+' is filed twice as '+entry.use+' ('+other.id+', '+entry.id+')');
      assert.ok((other.use==='guard')===(entry.use==='guard'),word+' is both a guard and a search word ('+other.id+', '+entry.id+')');
    }
    seen.set(key,[...before,entry]);
  }
});
test('live profile words switch partner search on, guards do not, and waiting words are not read yet',()=>{
  const live=searchWords.entries.filter(entry=>entry.status==='live'&&/channelProject/.test(entry.readBy));
  const liveWords=new Set(live.filter(entry=>entry.use!=='guard').flatMap(entry=>entry.words.map(word=>word.toLowerCase())));
  assert.ok(liveWords.size,'the words the product already reads are registered');
  for(const entry of live)for(const word of entry.words)assert.equal(partnerProfile('We sell to '+word+' in Denmark'),entry.use!=='guard',entry.id+': '+word);
  // A waiting word that the product starts to read must be marked live with its source and the change, like a title.
  for(const entry of searchWords.entries.filter(entry=>entry.status!=='live'&&['partner-name','profile-term'].includes(entry.use)))
    for(const word of entry.words)if(![...liveWords].some(known=>word.toLowerCase().includes(known)))
      assert.equal(partnerProfile(word),false,entry.id+': "'+word+'" is read by the product now; mark it live with readBy and fixedIn');
});

// Until 24 Dec 2026 a title could be known to the ranking and still be skipped on the page, because the staff page reader
// kept its own list of role words (Swedish "VD" as a heading). Every live title must be read on both common cards.
const staffPeople=markdown=>D.officialCompanyContactInventory([{url:'https://eksempel.example/kontakt/medarbejdere',sourceRead:true,markdown}],{company:'Eksempel',domain:'eksempel.example'}).contacts;
const cards={'title under the name':title=>'### Anna Eksempel\n\n'+title,'title as the heading above the name':title=>'### '+title+'\n\nAnna Eksempel'};
for(const [layout,card] of Object.entries(cards))test('the staff page reader reads every live title: '+layout,()=>{
  const missed=[];let checked=0;
  for(const entry of library.cases.filter(entry=>entry.status==='live'&&['title','management'].includes(entry.kind)&&entry.expect!=='none'&&entry.readFrom!=='directory'))for(const title of entry.examples){
    checked++;const page='# Kontakt\n\n'+card(title)+'\n\nTel: +45 12 34 56 78\n\n'+card('Produktionschef').replace('Anna Eksempel','Bo Testsen')+'\n\nTel: +45 12 34 56 79\n';
    if(!staffPeople(page).some(person=>person.name==='Anna Eksempel'&&person.title===title))missed.push(entry.id+': '+title);
  }
  assert.ok(checked>50,'the live titles were checked');assert.deepEqual(missed,[]);
});

test('every live call-us phrase makes the number after it the company line, and other phrases do not',()=>{
  const lines=text=>D.officialCompanyContactInventory([{url:'https://eksempel.example/kontakt/',sourceRead:true,markdown:'# Kontakt\n\n'+text+' 0399 340 00.\n'}],{company:'Eksempel',domain:'eksempel.example'}).routes.filter(route=>route.kind==='phone').length;
  const phrases=searchWords.entries.filter(entry=>entry.use==='call-us'&&entry.status==='live').flatMap(entry=>entry.words);
  assert.ok(phrases.length);
  for(const phrase of phrases)assert.equal(lines(phrase[0].toUpperCase()+phrase.slice(1)),1,phrase);
  for(const other of ['Fax','Besøg os på','Kundennummer'])assert.equal(lines(other),0,other);
});
