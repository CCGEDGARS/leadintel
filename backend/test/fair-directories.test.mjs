import test from 'node:test';
import assert from 'node:assert/strict';
import {fairDirectoryCountryUrl,fairDirectoryExhibitors} from '../src/fair-directories.js';

// Fictional fair and exhibitors; the address shape is the one measured on two real fairs on 23 Dec 2026.
const directory='https://www.musterfair.example/musterfair-exhibitors/list-of-exhibitors/';

test('a directory address gets the country filter and the page start',()=>{
 const url=fairDirectoryCountryUrl(directory,'dk');
 assert.equal(url,directory+'?route=aussteller/blaettern&&start=0&paginatevalues=%7B%22stichwort%22%3A%22%22%2C%22suchart%22%3A%22alle%22%2C%22land%22%3A%22DK%22%7D');
 assert.match(fairDirectoryCountryUrl('https://www.musterfair.example/musterfair-aussteller/ausstellerverzeichnis','LV',40),/ausstellerverzeichnis\/\?route=aussteller\/blaettern&&start=40&paginatevalues=.*LV/);
});

test('another address shape, a bad country or a bad page start gives no address',()=>{
 for(const [url,code,start] of [['https://fair.example/exhibitors','DK',0],['http://www.musterfair.example/musterfair-exhibitors/list-of-exhibitors/','DK',0],[directory,'Denmark',0],[directory,'',0],[directory,'DK',7],[directory,'DK',-20],['not a url','DK',0]])
  assert.equal(fairDirectoryCountryUrl(url,code,start),'');
});

test('exhibitors are the fair\'s own exhibitor pages, each once, named as printed',()=>{
 const page=fairDirectoryCountryUrl(directory,'DK');
 const links=[
  {url:'https://www.musterfair.example/exhibitor/nordbageri/',text:'Nordbageri A/S'},
  {url:'https://www.musterfair.example/exhibitor/nordbageri/',text:'Details'},
  {url:'https://www.musterfair.example/exhibitor/fjordfisk/',text:'Fjordfisk ApS\nHall 4.2 | A010'},
  {url:'https://www.musterfair.example/exhibitor/x/',text:'Details'},
  {url:'https://other.example/exhibitor/fremmed/',text:'Fremmed A/S'},
  {url:'https://www.musterfair.example/musterfair-exhibitors/list-of-exhibitors/?start=20',text:'2'},
  {url:'https://www.musterfair.example/exhibitor/soeg/?q=1',text:'Søg A/S'},
  {url:'javascript:void(0)',text:'Menu'},null
 ];
 assert.deepEqual(fairDirectoryExhibitors(page,links),{exhibitors:[{name:'Nordbageri A/S',sourceUrl:'https://www.musterfair.example/exhibitor/nordbageri/'},{name:'Fjordfisk ApS',sourceUrl:'https://www.musterfair.example/exhibitor/fjordfisk/'}],more:false,nextStart:20});
});

test('a full page says there may be more and where the next page starts',()=>{
 const page=fairDirectoryCountryUrl(directory,'DK',20);
 const links=Array.from({length:20},(_,i)=>({url:'https://www.musterfair.example/exhibitor/firma-'+i+'/',text:'Firma '+i+' A/S'}));
 const read=fairDirectoryExhibitors(page,links);
 assert.equal(read.exhibitors.length,20);assert.equal(read.more,true);assert.equal(read.nextStart,40);
 assert.deepEqual(fairDirectoryExhibitors('nope',links),{exhibitors:[],more:false,nextStart:0});
});
