import test from 'node:test';
import assert from 'node:assert/strict';

const company='Fjordfixture ApS', sourceUrl='https://fjordfixture.example/team';
const person='Liva Fiktlund', title='Indkøbschef';
const sentence=person+' er '+title+' hos '+company+'.';
const org={'@type':'Organization',name:company};
const staff={'@type':'Person',name:person,jobTitle:title,worksFor:org};
const profile={'@type':'ProfilePage',mainEntity:staff};
const page={company,sourceUrl,text:sentence,language:'da-DK',jsonLd:profile};
const expected={person,title,sentence,sourceUrl,status:'current',confidence:'high'};
const read=async patch=>(await import('../src/structured-profiles.js')).structuredProfiles({...page,...patch});

test('saved HTML metadata needs an exact visible claim and never returns contact fields',async()=>{
 const html='<script type="application/ld+json">'+JSON.stringify({...profile,mainEntity:{...staff,email:'invented@fjordfixture.example',telephone:'00000'}})+'</script>';
 assert.deepEqual(await read({jsonLd:undefined,html,text:'Velkommen. '+sentence}),[expected]);
 for(const text of ['',person,company,person+' er '+title+'.\n'+company,person+' er '+title+' hos '+company+' Service.',sentence.replace(title,'Projektleder')])
  assert.deepEqual(await read({text}),[]);
});

test('German ProfilePage follows local references across blocks and preserves the visible title',async()=>{
 const de='Mira Testwald ist Einkaufsleiterin bei Werkfixture GmbH.';
 const graph={'@context':'https://schema.org','@graph':[
  {'@type':'https://schema.org/ProfilePage',mainEntity:{'@id':'#staff'}},
  {'@id':'#staff','@type':['Person'],givenName:'Mira',familyName:'Testwald',jobTitle:'Einkaufsleiterin',worksFor:{'@id':'#firm'}}]};
 const jsonLd=[JSON.stringify(graph),{'@id':'#firm','@type':'Organization',name:'Werkfixture GmbH'}];
 assert.deepEqual(await read({language:'de',text:de,company:'Werkfixture GmbH',jsonLd}),[
  {...expected,person:'Mira Testwald',title:'Einkaufsleiterin',sentence:de}]);
});

test('Organization.employee links multiple staff cards without borrowing a neighbouring identity',async()=>{
 const one={...staff,worksFor:undefined};
 const two={...one,name:'Elva Prøvholm',jobTitle:'Produktionschef'};
 const card=two.name+' | '+two.jobTitle+' | '+company;
 const jsonLd={...org,employee:[one,two]};
 assert.deepEqual(await read({jsonLd,text:sentence+'\n'+card}),[expected,{...expected,person:two.name,title:two.jobTitle,sentence:card}]);
 assert.deepEqual(await read({jsonLd,text:person+' | '+two.jobTitle+' | '+company}),[]);
});

test('standalone Person requires unambiguous employment and rejects conflicting graph identities',async()=>{
 assert.deepEqual(await read({jsonLd:[staff,staff]}),[expected]);
 const other={...org,name:'Fjordfixture Holding ApS'};
 for(const jsonLd of [{...staff,worksFor:other},{...staff,worksFor:[org,other]},
  {...org,employee:{...staff,worksFor:other}},{...staff,worksFor:{'@id':'#missing'}},
  {...staff,worksFor:undefined,affiliation:org},
  {'@graph':[{...staff,worksFor:{'@id':'#a'}},{...org,'@id':'#a'},{...other,'@id':'#a'}]},
  {...profile,mainEntity:other,author:staff},{...profile,mainEntity:{'@id':'#cycle'},'@id':'#cycle'}])
  assert.deepEqual(await read({jsonLd}),[]);
});

test('rejects former staff, testimonials, advisers, authors, suppliers, customers and award pages',async()=>{
 for(const heading of ['Tidligere medarbejdere','Kunder','Leverandører','Udtalelser','Rådgivere','Forfatter','Prisvindere','Testimonials','Former staff'])
  assert.deepEqual(await read({text:heading+'\n'+sentence}),[]);
 for(const text of [sentence+' Hun har forladt virksomheden.', '“'+sentence+'”',sentence.replace(' er ',' er ikke '),sentence.replace(' er ',' var ')])
  assert.deepEqual(await read({text}),[]);
 assert.deepEqual(await read({jsonLd:{'@type':'Article',author:staff}}),[]);
});

test('untrusted metadata, broken inputs and unsupported sources produce no claims',async()=>{
 for(const patch of [{sourceUrl:'javascript:void(0)'},{sourceUrl:'https://user@fjordfixture.example/'},
  {language:'zz'},{jsonLd:'{'},{jsonLd:{...staff,'@type':'https://invalid.example/Person'}},
  {jsonLd:{...staff,'@context':'https://invalid.example'}},{jsonLd:{...staff,jobTitle:undefined}},
  {jsonLd:undefined,html:'<script>'+JSON.stringify(staff)+'</script>'},{text:'x'.repeat(200001)}])
  assert.deepEqual(await read(patch),[]);
});

test('rejects a title with a second employer, bylines and historic sections even when repeated in metadata',async()=>{
 const title='Director at Otherfixture Ltd';
 assert.deepEqual(await read({text:person+' er '+title+' hos '+company+'.',jsonLd:{...staff,jobTitle:title}}),[]);
 for(const context of ['Written by','Skrevet af','Ehemalige Mitarbeiter','Award winners','Frühere Mitarbeiter','Tidligere ledelse','Verfasst von'])
  assert.deepEqual(await read({text:context+'\n'+sentence}),[]);
});

test('English cards keep the exact role and do not infer purchasing or create duplicate people',async()=>{
 const text=person+' is the Technical Director at '+company+'.';
 const jsonLd={'@context':'https://schema.org','@type':'ProfilePage',mainEntity:{...staff,jobTitle:'Technical Director'}};
 assert.deepEqual(await read({language:'en',text:text+'\n'+text,jsonLd}),[{...expected,title:'Technical Director',sentence:text}]);
 assert.deepEqual(await read({language:'en',text,jsonLd:{...jsonLd,mainEntity:{...jsonLd.mainEntity,endDate:'2011-01-01'}}}),[]);
});
