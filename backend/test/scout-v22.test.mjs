import test from 'node:test';
import assert from 'node:assert/strict';
import {directoryRoutes,officialNavigation,mayRecover,recoveryQuery} from '../src/scout-directory.js';
import {scoutAllowedPage,scoutEmployerPage,rankScoutStaff,relevantScoutCount,retainScoutBuyers} from '../src/scout-buyer-evidence.js';
import {discoveryDocument} from '../src/scout-discovery.js';
import {swedishIdentity,sameSwedishEmployer} from '../src/scout-company-key.js';

const c={company:'Exempel Stål AB',market:'Sweden',domain:'exempel.se',website:'https://exempel.se/',buyerRoles:['Head of Procurement','Installation Manager','Workshop Manager','Project Manager']};
const link=c.website+'stal/kontakt/';
const homepage={url:c.website,sourceRead:true,markdown:'Exempel Stål AB\nAnnan AB\nEva Lind\nInköpare',links:[link,'/stal/kontakt/#staff','https://other.example/team','/login/team','/kontakt?token=x','/staff.pdf','/privacy']};
test('mixed homepage exposes only published same-publisher routes to official navigation',async()=>{
 const held=scoutAllowedPage(homepage,c);
 assert.equal(held.sourceRead,false);assert.equal(held.markdown,undefined);
 const projection=officialNavigation(held);
 assert.deepEqual(projection.links,[link]);assert.equal(projection.markdown,link);
 assert.equal(projection.scoutFirstParty,undefined);
 assert.ok(!JSON.stringify(projection).includes('Eva Lind'));
 assert.equal(scoutAllowedPage({...homepage,sourceRead:false},c).links,undefined);
 assert.equal(scoutAllowedPage({...homepage,scoutHold:'publisher_refused'},c).links,undefined);
 const read=[];
 const candidate={...c,people:[]};
 await globalThis.LeadIntelDiscovery.runOfficialContactResearch(candidate,{rows:[],siteOnly:true,peopleFirst:false,
  readPage:async url=>{
   read.push(url);
   if(url===c.website)return projection;
   assert.equal(url,link);
   return scoutAllowedPage({url,sourceRead:true,markdown:'# Exempel Stål AB\n## Lisa Lind\nProjektledare\nCopyright Exempel AB 2026'},c);
  }});
 assert.deepEqual(read,[c.website,link]);
});
test('Swedish priorities apply before a ten-person cap, preserving actual titles',()=>{
 const roles=[...Array(10).fill('Ekonom'),'Montagechef','Inköpare','Verkstadsansvarig','Projektledare'];
 const people=roles.map(title=>({title}));
 assert.deepEqual(rankScoutStaff(people,c).slice(0,4).map(p=>p.title),['Inköpare','Montagechef','Verkstadsansvarig','Projektledare']);
 assert.deepEqual(people.map(p=>p.title),roles);
 assert.match(recoveryQuery(c),/inköp/);
 assert.equal(rankScoutStaff(people,{...c,market:'Denmark'}),people);
});
test('one distinct person counts once and navigation labels never qualify',()=>{
 const person={name:'Ida Lind',organization:c.company,title:'Projektledare',publicNameUrl:link,identityStatus:'confirmed'};
 const page=scoutAllowedPage({url:link,sourceRead:true,markdown:'# Exempel Stål AB\n## Ida Lind\nProjektledare\n## Solcells Parkering\nInnehåll'},c);
 const candidate={...c,people:[person,person,{...person,name:'Solcells Parkering',title:'Innehåll'}]};
 assert.equal(relevantScoutCount(candidate,[page]),1);
 retainScoutBuyers(candidate,[page]);assert.ok(candidate.people.every(p=>p.name===person.name));
});
test('trade name footer alone can coexist with a card, a second employer cannot',()=>{
 const candidate={...c,company:'Exempel'};
 const page={url:link,sourceRead:true,markdown:'Exempel\nLisa Lind\nInköpare\n© 2026 | Exempel / Exempel Industrimontage AB'};
 assert.equal(scoutAllowedPage(page,candidate).sourceRead,true);
 assert.equal(scoutAllowedPage({...page,markdown:page.markdown+'\nOther AB'},candidate).sourceRead,false);
});
test('only an approved full job can trigger recovery for a real gap',()=>{
 const input={fullResearch:true,meteredPublicResearchApproved:true};
 assert.ok(mayRecover(input,[],2));assert.ok(!mayRecover(input,[],3));
 for(const flag of ['freeDiscovery','refresh','recheck','paidResearch','shortlistOnly','sourceShortlistId'])assert.ok(!mayRecover({...input,[flag]:true},[],0));
 assert.ok(!mayRecover({},[],0));assert.ok(!mayRecover(input,[{scoutHold:'publisher_refused'}],0));
 assert.deepEqual(directoryRoutes({url:c.website,links:[{url:link},{url:'https://outside.example/contact'}]},u=>scoutEmployerPage(u,c.domain)),[link]);
});
test('distinct domains require corroborated names, shared initials alone are insufficient',()=>{
 const row=(domain,company,text)=>{const r={domain,market:'Sweden',company};return {...r,swedishIdentity:swedishIdentity(r,[{url:'https://'+domain+'/',text}])}};
 const a=row('owner.example','PBS AB','Rubrik | Perssons Bygg & Smide\nPBS AB');
 const b=row('brand.example','Perssons Bygg och Smide','Perssons Bygg Och Smide');
 assert.ok(sameSwedishEmployer(a,b));assert.ok(sameSwedishEmployer(b,a));
 assert.ok(!sameSwedishEmployer(row('other.example','PBS AB','PBS AB'),b));
 assert.ok(!sameSwedishEmployer(row('other.example','PBS AB','PBS AB samarbetar med Perssons Bygg & Smide'),b));
 assert.ok(!sameSwedishEmployer({...a,swedishIdentity:{...a.swedishIdentity,number:'1'}},{...b,swedishIdentity:{...b.swedishIdentity,number:'2'}}));
});
test('PDF detection covers disguised and mixed-case paths without dropping normal pages',()=>{
 for(const route of ['a.PdF?ref=x','file%2Epdf','doc?file=report.pdf','download?format=pdf'])assert.ok(discoveryDocument(c.website+route));
 assert.ok(!discoveryDocument(link));
});
