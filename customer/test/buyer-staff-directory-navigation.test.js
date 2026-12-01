const {test}=require('node:test'),assert=require('node:assert/strict'),D=require('../discovery-engine.js');
// Live, 1 Dec 2026 (job ad488031): a company's menu links its staff directory as "Organization" → /administration/ and a
// second one as "Workshops" → /contact/employees/. Neither label nor path was a contact destination, so the page that lists
// 18 people with addresses (a purchasing manager among them) was never read, while the 23 page reads of that run went to
// privacy, cookie, whistleblower and code-of-conduct pages and to two guessed addresses that do not exist. The run saved
// ten people from search results and a "Google Tag Manager". Names and addresses below are invented.
const home='https://eksempel-hydraulik.dk/',directory=home+'administration/',workshops=home+'contact/employees/';
const candidate=()=>({company:'Eksempel Hydraulik A/S',domain:'eksempel-hydraulik.dk',website:home,market:'Denmark',people:[]});
const menu=`# Eksempel Hydraulik\n- [Who we are](${home}hytek/who-we-are/)\n- [WORKSHOPS](${workshops})\n- [Organization](${directory})\n- [Privacy policy](${home}privacy-policy/)\n- [Cookies](${home}cookies/)\n- [Whistleblower info](${home}whistleblower-info/)\n- [Code of Conduct](${home}code-of-conduct/)\n- [Gallery](${home}gallery/)`;
const staff=`# Organization\n\n### Karla Holm\n\nPurchasing manager\n\n### CONTACT KARLA\n\nkh@eksempel-hydraulik.dk\n\n+45 2886 1953\n\n### Jonas Berg\n\nPROJECT MANAGER\n\n### Contact Jonas\n\njonas@eksempel-hydraulik.dk\n\n+45 2886 1954`;
async function run(homeMarkdown=menu){
 const c=candidate(),events=[];
 await D.runOfficialContactResearch(c,{peopleFirst:true,search:async()=>{events.push('search');return [];},readPage:async url=>{events.push(url);return {url,markdown:url===home?homeMarkdown:url===directory?staff:'# Page\nNothing about people here.'};}});
 return {c,events};
}

test('a staff directory linked as "Organization", "Employees" or "Administration" is read with the people pages, before any search',async()=>{
 const {c,events}=await run(),beforeSearch=events.slice(0,events.indexOf('search')<0?events.length:events.indexOf('search'));
 assert.equal(events[0],home);
 assert.ok(beforeSearch.includes(directory),'the directory is read before provider discovery: '+JSON.stringify(beforeSearch));
 assert.ok(beforeSearch.includes(workshops),'and so is the page under /employees/');
 const inventory=D.safeOfficialContactInventory(c.buyerDiscovery.officialContactInventory,c.domain);
 assert.deepEqual(inventory.contacts.map(p=>[p.name,p.title]),[['Karla Holm','Purchasing manager'],['Jonas Berg','PROJECT MANAGER']]);
});

test('with a staff directory in the menu no contact address is guessed',async()=>{
 const {events}=await run();
 assert.equal(events.includes(home+'kontakt/'),false);assert.equal(events.includes(home+'om-os/'),false);
});

test('other pages do not become people pages',async()=>{
 const {events}=await run(`# Eksempel Hydraulik\n- [Gallery](${home}gallery/)\n- [Products](${home}products/)\n- [Organic growth](${home}news/organic-growth/)`);
 assert.equal(events.includes(home+'gallery/'),false);assert.equal(events.includes(home+'products/'),false);assert.equal(events.includes(home+'news/organic-growth/'),false);
});
