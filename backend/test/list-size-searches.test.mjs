import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {sizeListSearch,isSizeListSearch,SIZE_LIST_WORDS} from '../src/list-size-searches.js';
import {placeQueries} from '../src/search-places.js';
import T from '../../customer/target-criteria.js';

const division=code=>T.DIVISIONS.find(d=>d.code===code);

test('the search for an industry\'s largest companies uses the wording of the country where one was tried',()=>{
 assert.equal(sizeListSearch(division('41'),'Germany'),'größte Bauunternehmen Deutschland Liste Mitarbeiter');
 assert.equal(sizeListSearch(division('41'),'Denmark'),'største byggefirmaer entreprenører i Danmark liste antal ansatte');
 // Danish wording for metal products brought only lists of the country's largest companies of any kind.
 assert.equal(sizeListSearch(division('25'),'Denmark'),'largest Fabricated metal products companies in Denmark list by number of employees');
 assert.equal(sizeListSearch(division('69'),'Germany'),'largest Legal and accounting companies in Germany list by number of employees');
 assert.equal(sizeListSearch(division('41'),'Poland'),'largest Construction of buildings companies in Poland list by number of employees');
});

test('every such search is recognised as the application\'s own and is never sent to a town',()=>{
 for(const market of ['Germany','Denmark','Norway','Sweden','Poland'])for(const d of T.DIVISIONS){
  const query=sizeListSearch(d,market);
  assert.ok(isSizeListSearch(query),query);
  assert.deepEqual(placeQueries([query],{markets:[market],asked:[query,...Array.from({length:15},(_,i)=>'earlier search '+i)]}),[query]);
 }
 for(const query of ['Stahlbau Hallenbau Deutschland','stålentreprenør Danmark','','größte Halle Deutschland'])assert.equal(isSizeListSearch(query),false,query);
});

test('the words are the live "size-list" entries of the word library',()=>{
 const language={Germany:'de',Denmark:'da',Norway:'no',Sweden:'sv'},{entries}=JSON.parse(readFileSync(new URL('../../docs/word-library/search-words.json',import.meta.url),'utf8'));
 const live=entries.filter(e=>e.use==='size-list'&&e.status==='live');
 assert.equal(live.length,Object.keys(SIZE_LIST_WORDS).length);
 for(const [market,words] of Object.entries(SIZE_LIST_WORDS))assert.deepEqual([...live.find(e=>e.language===language[market]).words].sort(),[...words].sort(),market);
});
