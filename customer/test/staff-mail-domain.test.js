const {test}=require('node:test'),assert=require('node:assert/strict'),D=require('../discovery-engine.js'),Policy=require('../contact-confirmation-policy.js');
// Owner decision, 26 Dec 2026: an address on the staff's own second mail domain may be written to "when two cards
// prove it". Measured on 157 saved Danish company sites: at 13 companies the staff cards print addresses on another
// domain than the website's and none on the website domain (100 people); at 4 more the second domain stands beside
// website addresses and is a sister company's staff on the same page; 13 single cards are mostly other companies.
// The company, the people, the addresses and the numbers below are invented.
const candidate={company:'Eksempel Smedie A/S',domain:'eksempel-smedie.dk',website:'https://eksempel-smedie.dk/',market:'Denmark',people:[],buyerDiscovery:{}};
const url=candidate.website+'medarbejdere/',mail=(local,domain='eks-smed.dk')=>`[${local}@${domain}](mailto:${local}@${domain})`;
const card=(name,title,local,domain)=>`### ${name}\n\n${title}\n\nTlf: [+45 86 57 20 11](tel:+4586572011)\n\nMail: ${mail(local,domain)}`;
const read=cards=>JSON.parse(JSON.stringify(D.officialCompanyContactInventory([{url,markdown:['## Medarbejdere',...cards].join('\n\n'),sourceRead:true,metadata:{sourceURL:url},extractedAt:new Date().toISOString()}],candidate).contacts));
const withStaff=contacts=>({...candidate,buyerDiscovery:{officialContactInventory:{contacts}}});
const buyer=person=>({id:'p1',name:person.name,publicName:person.name,title:person.title,publicNameUrl:person.publicNameUrl,identityStatus:'confirmed',nameVerification:'confirmed'});
const three=[card('Karla Holm','Indkøbschef','kh'),card('Jonas Berg','Direktør','jb'),card('Mette Lund','Produktionschef','ml')];

test('two own cards on one other domain and none on the website domain prove the staff mail domain',()=>{
 const staff=read(three);
 assert.equal(D.staffMailDomain(candidate,staff),'eks-smed.dk');
 assert.deepEqual(D.listedBuyerEmailSource(withStaff(staff),buyer(staff[0])),{email:'kh@eks-smed.dk',url,staffDomain:true});
 assert.equal(D.confirmedBuyerContactData(withStaff(staff),buyer(staff[0])).email,'kh@eks-smed.dk');
});

test('one card alone, a second domain beside website addresses, or two rival domains prove nothing',()=>{
 const single=read([card('Karla Holm','Indkøbschef','kh')]);
 assert.equal(D.staffMailDomain(candidate,single),'');assert.equal(D.listedBuyerEmailSource(withStaff(single),buyer(single[0])),null);
 const sister=read([...three,card('Erik Dahl','Salgschef','ed','eksempel-smedie.dk')]);
 assert.equal(D.staffMailDomain(candidate,sister),'','the other domain is a sister company\'s staff');
 assert.equal(D.listedBuyerEmailSource(withStaff(sister),buyer(sister[0])),null);
 const rivals=read([...three.slice(0,2),card('Mette Lund','Produktionschef','ml','anden-smed.dk'),card('Erik Dahl','Salgschef','ed','anden-smed.dk')]);
 assert.equal(D.staffMailDomain(candidate,rivals),'');
});

test('a colleague on a third domain stays unusable and does not undo the proof of the others',()=>{
 const staff=read([...three,card('Erik Dahl','Salgschef','ed','eks-smed.se')]);
 assert.equal(D.staffMailDomain(candidate,staff),'eks-smed.dk');
 assert.equal(D.listedBuyerEmailSource(withStaff(staff),buyer(staff[3])),null);
 assert.equal(D.listedBuyerEmailSource(withStaff(staff),buyer(staff[1])).email,'jb@eks-smed.dk');
});

test('free mail and shared mailboxes never count, and without the staff list nothing is offered',()=>{
 const free=read([card('Karla Holm','Indkøbschef','karla.holm','gmail.com'),card('Jonas Berg','Direktør','jonas.berg','gmail.com')]);
 assert.equal(D.staffMailDomain(candidate,free),'');
 assert.equal(Policy.staffDomainSource('info@eks-smed.dk','Karla Holm',url,candidate.domain),false);
 assert.equal(Policy.staffDomainSource('kh@eks-smed.dk','Karla Holm','https://andet-firma.dk/medarbejdere/',candidate.domain),false,'the page must be the company\'s own');
 assert.equal(Policy.staffDomainSource('kh@eksempel-smedie.dk','Karla Holm',url,candidate.domain),false,'a website-domain address takes the ordinary rule');
 const staff=read(three);
 assert.equal(D.listedBuyerEmailSource(candidate,buyer(staff[0])),null);
});

test('the sending rule accepts such an address only with the server\'s mark for exactly that address',()=>{
 const row={name:'Karla Holm',work_email:'kh@eks-smed.dk',normalized_email:'kh@eks-smed.dk',email_status:'public_listed',source:'public_listing',public_email_url:url};
 assert.equal(Policy.accepted(row,candidate.domain),false,'the browser\'s word alone is not enough');
 const marked={...row,verification_provider:Policy.staffDomainMark('kh@eks-smed.dk'),verified_at:'2026-12-26 08:00:00'};
 assert.equal(Policy.accepted(marked,candidate.domain),true);
 assert.equal(Policy.accepted({...marked,work_email:'x@andet-firma.dk',normalized_email:'x@andet-firma.dk'},candidate.domain),false,'a changed address loses the mark');
 assert.equal(Policy.accepted({...marked,verified_at:null},candidate.domain),false);
 assert.equal(Policy.accepted({...marked,public_email_url:'https://andet-firma.dk/kontakt'},candidate.domain),false);
 assert.equal(Policy.accepted({...marked,archived_at:'2026-12-26'},candidate.domain),false);
 assert.equal(Policy.accepted(marked,'andet-firma.dk'),false,'only for the company whose page prints it');
 assert.equal(Policy.accepted({...marked,email_status:'public_confirmed'},candidate.domain),false);
});

// Review of 26 Dec 2026: one office mailbox on two people's cards proved the domain and was offered for both (one of
// the 13 companies on the saved sites). It is nobody's own address.
test('an address printed on two people\'s cards proves no domain and is listed for nobody',()=>{
 const office=read([card('Karla Holm','Indkøbschef','vaerkstedet'),card('Jonas Berg','Direktør','vaerkstedet')]);
 assert.equal(D.staffMailDomain(candidate,office),'');
 for(const person of office)assert.equal(D.listedBuyerEmailSource(withStaff(office),buyer(person)),null);
 const mixed=read([card('Karla Holm','Indkøbschef','vaerkstedet'),card('Jonas Berg','Direktør','vaerkstedet'),card('Mette Lund','Produktionschef','ml'),card('Erik Dahl','Salgschef','ed')]);
 assert.equal(D.staffMailDomain(candidate,mixed),'eks-smed.dk');
 assert.equal(D.listedBuyerEmailSource(withStaff(mixed),buyer(mixed[0])),null);assert.equal(D.listedBuyerEmailSource(withStaff(mixed),buyer(mixed[1])),null);
 assert.equal(D.listedBuyerEmailSource(withStaff(mixed),buyer(mixed[2])).email,'ml@eks-smed.dk');
 const oneOwn=read([card('Karla Holm','Indkøbschef','vaerkstedet'),card('Jonas Berg','Direktør','vaerkstedet'),card('Mette Lund','Produktionschef','ml')]);
 assert.equal(D.staffMailDomain(candidate,oneOwn),'','one own address beside a shared one is a single card');
});
