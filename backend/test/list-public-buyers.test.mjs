import test from 'node:test';
import assert from 'node:assert/strict';
import '../../customer/company-lists.js';
import {publicBuyer,publicBuyerSource,publicBuyerSite,withoutWildcardSites} from '../src/list-public-buyers.js';

// The shape of the New York State award page of 15 January 2026 and hits as the paid list of 25 December 2026 met them.
const page={url:'https://www.governor.example/news/awards',readAt:'2026-12-25T18:00:00Z',text:'# New York awards radio funding\nAll New York State counties could apply.\n| **County** | **Award Amount** | **Project** |\n| Clinton | $3,000,000 | Clinton County will develop two new interoperability radio sites and a system core replacement. |\n| Hamilton | $900,000 |  |\n| Erie County |'};
const hit=(url,title='',description='')=>({url,title,description});

test('a county printed by its short name gets its kind and place from the page, never from the model alone',()=>{
 assert.deepEqual(publicBuyer({company:'Clinton',fullName:'Clinton County',place:'New York'},page),{fullName:'Clinton County',place:'New York'});
 assert.deepEqual(publicBuyer({company:'Clinton',fullName:'Clinton Township',place:'Ohio'},page),{fullName:'Clinton',place:''},'words the page does not print are dropped');
 assert.deepEqual(publicBuyer({company:'Clinton',fullName:'Erie County',place:'New York'},page),{fullName:'Clinton',place:'New York'},'a full name of another entry is dropped');
});

test('the page\'s own line about the buyer is carried as a source, a bare name is not',()=>{
 const source=publicBuyerSource({fullName:'Clinton County',place:'New York'},page);
 assert.equal(source.url,page.url);assert.match(source.text,/two new interoperability radio sites/);assert.ok(!/Hamilton/.test(source.text));
 assert.equal(publicBuyerSource({fullName:'Erie County',place:'New York'},page),null);
});

const county=(name,rows)=>publicBuyerSite({fullName:name,place:'New York'},rows);
test('the own website of a county is told from namesakes and from pages that mention it',()=>{
 assert.equal(county('Hamilton County',[hit('https://www.hamiltonwatch.com/','Hamilton Watch United States'),hit('https://www.hamiltoncountyohio.gov/','Hamilton County, Ohio'),hit('https://www.hamiltoncountyny.gov/','Hamilton County, New York')]),'https://www.hamiltoncountyny.gov/');
 assert.equal(county('Clinton County',[hit('https://www.clintonlibrary.gov/','Clinton Presidential Library'),hit('https://www.governor.ny.gov/news/awards','Governor announces awards','Clinton County, New York receives $3,000,000')]),'');
 assert.equal(county('Erie County',[hit('https://eriecountypa.gov/','Erie County, PA'),hit('https://www3.erie.gov/','Erie County, New York')]),'https://www3.erie.gov/');
 assert.equal(county('Onondaga County',[hit('https://ongov.example/','Onondaga County, New York'),hit('https://onondaga.gov/911/','Emergency Communications | Onondaga County','Onondaga County, NY')]),'https://onondaga.gov/911/');
 assert.equal(county('Chautauqua County',[hit('https://www.co.chautauqua.ny.us/','Chautauqua County')]),'https://www.co.chautauqua.ny.us/');
 assert.equal(county('Sullivan County',[hit('https://www.sullivanny.gov/','Sullivan County')]),'https://www.sullivanny.gov/','the state stands in the address');
 assert.equal(county('Hamilton County',[]),'');
});

test('a search keeps its words and loses the site wildcard no search engine answers',()=>{
 assert.equal(withoutWildcardSites('site:*.gov county radio system'),'county radio system');
 assert.equal(withoutWildcardSites('county radio site:example.gov'),'county radio site:example.gov');
});
