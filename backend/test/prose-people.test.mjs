import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
const extractor=()=>import('../src/prose-people.js');

// Invented fixtures only. [person], {literal title}, <literal scope of responsibility>.
// Unmarked rows must return nothing. Each line is a separate page, never a search.
const sourceUrl='https://factory.example/team';
for(const [split,size] of [['development',70],['holdout',30]]){
 test('prose extraction: '+split,async t=>{
  const {prosePeople}=await extractor();
  const lines=readFileSync(new URL('./fixtures/prose-'+split+'.txt',import.meta.url),'utf8').trim().split('\n');
  assert.equal(new Set(lines).size,size);
  const errors=[];
  let positives=0,correct=0,wrong=0;
  for(const [index,line] of lines.entries()){
   const [language,company,marked]=line.split('|');
   const person=marked.match(/\[([^\]]+)\]/)?.[1];
   const title=marked.match(/\{([^}]+)\}/)?.[1];
   const responsibility=marked.match(/<([^>]+)>/)?.[1];
   const text=marked.replace(/[\[\]{}<>]/g,'').replaceAll('\\n','\n');
   const expected=[];
   if(person){
    positives++;
    assert.ok(Boolean(title)!==Boolean(responsibility));
    const sentence=text.split(/(?<=[.!?])\s+/).find(s=>s.includes(person));
    expected.push({person,...(title?{title}:{responsibility}),sentence,sourceUrl,status:'current',confidence:title?'high':'medium'});
   }
   const actual=prosePeople({language,company,text,sourceUrl});
   try{assert.deepEqual(actual,expected);if(person)correct++;}
   catch{wrong+=actual.length;errors.push({line:index+1,expected,actual});}
  }
  assert.equal(positives,size/2);
  t.diagnostic(JSON.stringify({split,positives,correct,missed:positives-correct,wrong}));
  assert.deepEqual(errors,[]);
 });
}

// Separate safety checks, outside the two scored sets.
test('a different employer, negation, historic scope or an excluded section blocks attribution',async()=>{
 const {prosePeople}=await extractor();
 const company='Windturm AG',language='de';
 const valid='Ria Walzbaum ist Geschäftsführerin bei Windturm AG.';
 for(const text of [
  'Ria Walzbaum ist für den Einkauf von Glutrot AG bei Windturm AG zuständig.',
  'Ria Walzbaum ist für den Einkauf nicht bei Windturm AG verantwortlich.',
  'Ria Walzbaum ist für den Einkauf bis gestern bei Windturm AG zuständig.',
  'Ehemalige Mitarbeiter.\n'+valid,'Kundenstimmen: „Vielen Dank!“\n'+valid,
  valid+' Sie hat uns inzwischen verlassen.',valid+'\nSie hat das Unternehmen verlassen.'
 ])assert.deepEqual(prosePeople({company,language,sourceUrl,text}),[]);
 const sentence='Enke Zinkpfad ist Projektleiterin bei Windturm AG.';
 const text='## Lieferanten\n'+valid+'\n## Team\n'+sentence;
 assert.deepEqual(prosePeople({company,language,sourceUrl,text}),[
  {person:'Enke Zinkpfad',title:'Projektleiterin',sentence,sourceUrl,status:'current',confidence:'high'}
 ]);
});

test('literal employer, verbatim evidence and supported language only',async()=>{
 const {prosePeople}=await extractor();
 const company='Flig & Bue (Vest) ApS',language='da-DK';
 const text='Hos Flig & Bue (Vest) ApS er Oda Vingelund  indkøber.';
 const input={company,language,text,sourceUrl};
 assert.deepEqual(prosePeople(input),[
  {person:'Oda Vingelund',title:'indkøber',sentence:text,sourceUrl,status:'current',confidence:'high'}
 ]);
 for(const change of [{sourceUrl:'file:///team'},{company:'Flig & Bue'},{language:'xx'},{text:''}])
  assert.deepEqual(prosePeople({...input,...change}),[]);
});
