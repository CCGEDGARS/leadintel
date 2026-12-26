import test from 'node:test';
import assert from 'node:assert/strict';
import '../../customer/discovery-engine.js';
import {namedCompanyProfile,readPublicProfilePeople} from '../src/public-profile-people.js';
import {peopleRows} from '../src/linkedin-people-search.js';
const D=globalThis.LeadIntelDiscovery;
const company='Fixture North A/S',domain='fixture.example',name='Emma Louise Linden',title='COO';
const candidate={company,domain};
const official={url:'https://fixture.example/team',sourceRead:true,markdown:name+'\n'+title};
const buyer={publicName:name,name,title,identityStatus:'confirmed',publicNameUrl:official.url};
const hit={url:'https://dk.linkedin.com/in/example-linden',title:name+' - '+company+' | LinkedIn',sourceRead:true,
 markdown:'# '+name+'\n\n### \n\nDanmark\n\n## Se fælles forbindelser med Emma\n\n'+company+'\n\n## Aktivitet\n\n## Uddannelse\n1984 – nu'};
const match=(sources,person=buyer,target=candidate)=>namedCompanyProfile(person,sources,target,{D});

test('indexed header can corroborate an official identity but cannot create or retitle one',()=>{
 const rows=peopleRows([hit],{name,company});
 const found=match([official,...rows]);
 assert.equal(found.publicLinkedinUrl,hit.url);
 assert.equal(found.title,title);
 assert.equal(found.publicNameUrl,official.url);
 assert.equal(found.linkedinIdentityEvidence.organization,company);
 assert.deepEqual(readPublicProfilePeople(rows,candidate).people,[]);
});
test('mentions, ended jobs, another employer, ambiguity or missing directory proof stay unresolved',()=>{
 for(const patch of [
  {title:name+' - Fixture North Rail A/S | LinkedIn'},
  {title:name+' - Fixture North ApS | LinkedIn'},
  {markdown:'# '+name+'\n## Activity\n'+company},
  {markdown:'# '+name+'\nFormer employee\n'+company},
  {markdown:hit.markdown+'\n## Experience\n- **CEO**\n**Other A/S**\n2020 - Present'},
  {markdown:hit.markdown+'\n## Experience\n- **CEO**\n**Fixture North A/S**\n2020 - 2024'},
  {sourceRead:false},{markdown:hit.markdown.replace('Emma','Emil')}
 ])assert.equal(match([official,{...hit,...patch}]),null);
 for(const patch of [{archived:true},{sourceRead:false},{markdown:name+'\nCEO'},{markdown:official.markdown+'\n'+name}]){
  assert.equal(match([{...official,...patch},hit]),null);
 }
 assert.equal(match([official,hit,{...hit,url:hit.url+'-2'}]),null);
 assert.equal(match([official,hit],{...buyer,identityStatus:'pending'}),null);
 assert.equal(match([official,hit],{...buyer,publicLinkedinUrl:'https://www.linkedin.com/in/other'}),null);
});
test('the same slug with an ended job in another excerpt blocks the header',()=>{
 const old={...hit,url:hit.url.replace('dk.','www.'),markdown:'# '+name+'\n## Experience\n- **CEO**\n**Fixture North A/S**\n2020 - 2024'};
 for(const pair of [[old,hit],[hit,old]])assert.equal(match([official,...pair]),null);
});
