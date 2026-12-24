import test from 'node:test';
import assert from 'node:assert/strict';
import {placeQueries} from '../src/search-places.js';

const dk=(queries,asked)=>placeQueries(queries,{markets:['Denmark'],asked});
test('a first list searches the whole country as planned',()=>{
 assert.deepEqual(dk(['stålhal halbyggeri Danmark'],[]),['stålhal halbyggeri Danmark']);
 assert.deepEqual(dk(['stålhal halbyggeri Danmark'],['anden søgning Danmark']),['stålhal halbyggeri Danmark']);
});
test('a search earlier lists asked goes to a town, also with its words in another order, and each to another town',()=>{
 const asked=['totalentreprenør erhvervsbyggeri Danmark','stålkonstruktioner underleverandør Danmark entreprenør svejsning'];
 assert.deepEqual(dk(['Totalentreprenør erhvervsbyggeri Danmark','stålkonstruktioner underleverandør entreprenør Danmark svejsning'],asked),
  ['Totalentreprenør erhvervsbyggeri Aalborg','stålkonstruktioner underleverandør entreprenør svejsning Kolding']);
});
test('the next list moves on to towns no search has named, and a repeated town search moves too',()=>{
 assert.deepEqual(dk(['stålhal Danmark'],['stålhal Danmark','stålhal Aalborg','smed Kolding']),['stålhal Odense']);
 assert.deepEqual(dk(['stålhal Aalborg'],['stålhal Danmark','stålhal Aalborg']),['stålhal Kolding']);
});
test('once a market is well searched every country-wide search names a town; one that names a town already stays',()=>{
 const asked=Array.from({length:12},(_,i)=>'søgning '+i+' Danmark');
 assert.deepEqual(dk(['ny ordlyd Danmark','ny ordlyd i Randers'],asked),['ny ordlyd Aalborg','ny ordlyd i Randers']);
});
test('a named company, one website and the largest-companies lists stay as they are',()=>{
 const same=['"NCC" Denmark','smed site:.dk','largest Civil engineering companies in Denmark list by number of employees'];
 assert.deepEqual(dk(same,same),same);
});
test('it holds for another trade, a market the table does not know, and a list with two markets',()=>{
 assert.deepEqual(dk(['advokatfirma erhvervsret i Danmark'],['advokatfirma erhvervsret i Danmark']),['advokatfirma erhvervsret Aalborg']);
 assert.deepEqual(placeQueries(['law firm Japan'],{markets:['Japan'],asked:['law firm Japan']}),['law firm Japan']);
 assert.deepEqual(placeQueries(['smide Sverige','smed Danmark','no country'],{markets:['Denmark','Sweden'],asked:['smide Sverige','smed Danmark','no country']}),['smide Göteborg','smed Aalborg','no country']);
});
test('with every town used the search goes out as planned, and nothing is sent twice in one plan',()=>{
 const towns=['Tartu','Pärnu','Narva','Rakvere','Viljandi','Tallinn'],asked=['ehitus Eesti',...towns.map(t=>'ehitus '+t)];
 assert.deepEqual(placeQueries(['ehitus Eesti'],{markets:['Estonia'],asked}),['ehitus Eesti']);
 const out=dk(['smed Danmark','smed Denmark'],['smed Danmark']);assert.equal(new Set(out).size,2);
});
