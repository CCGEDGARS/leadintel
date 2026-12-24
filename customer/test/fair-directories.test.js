const {test}=require('node:test'),assert=require('node:assert/strict');
const M=require('../event-campaigns.js');

// Fictional fair and exhibitors; the address shape is the one measured on two real fairs on 23 Dec 2026.
const directory='https://www.musterfair.example/musterfair-exhibitors/list-of-exhibitors/';
const first=directory+'?route=aussteller/blaettern&&start=0&paginatevalues=%7B%22stichwort%22%3A%22%22%2C%22suchart%22%3A%22alle%22%2C%22land%22%3A%22DK%22%7D';
const event={id:'fair',name:'Musterfair',startDate:'2099-10-10',endDate:'2099-10-12',location:'Cologne',country:'Denmark',exhibitorUrl:directory};

test('a directory address gets the country filter and the page start',()=>{
 assert.equal(M.fairDirectoryCountryUrl(directory,'dk'),first);
 assert.match(M.fairDirectoryCountryUrl('https://www.musterfair.example/musterfair-aussteller/ausstellerverzeichnis','LV',40),/ausstellerverzeichnis\/\?route=aussteller\/blaettern&&start=40&paginatevalues=.*LV/);
});

test('another address shape, a bad country or a bad page start gives no address',()=>{
 for(const [url,code,start] of [['https://fair.example/exhibitors','DK',0],['http://www.musterfair.example/musterfair-exhibitors/list-of-exhibitors/','DK',0],[directory,'Denmark',0],[directory,'',0],[directory,'DK',7],[directory,'DK',-20],['not a url','DK',0]])
  assert.equal(M.fairDirectoryCountryUrl(url,code,start),'');
});

test('a country name becomes its two-letter code; an unknown one gives none',()=>{
 assert.equal(M.countryCode('Denmark'),'DK');assert.equal(M.countryCode(' germany '),'DE');assert.equal(M.countryCode('lv'),'LV');assert.equal(M.countryCode('UK'),'GB');
 for(const value of ['','Scandinavia','priority market','Unknown Region'])assert.equal(M.countryCode(value),'');
});

test('exhibitors are the fair\'s own exhibitor pages, each once, named as printed',()=>{
 const links=[
  {url:'https://www.musterfair.example/exhibitor/nordbageri/',text:'**Nordbageri A/S**'},
  {url:'https://www.musterfair.example/exhibitor/nordbageri/',text:'Details'},
  {url:'https://www.musterfair.example/exhibitor/fjordfisk/',text:'Fjordfisk ApS\nHall 4.2 | A010'},
  {url:'https://www.musterfair.example/exhibitor/x/',text:'Details'},
  {url:'https://other.example/exhibitor/fremmed/',text:'Fremmed A/S'},
  {url:'https://www.musterfair.example/musterfair-exhibitors/list-of-exhibitors/?start=20',text:'2'},
  {url:'https://www.musterfair.example/exhibitor/soeg/?q=1',text:'Søg A/S'},
  {url:'javascript:void(0)',text:'Menu'},null
 ];
 const read=M.fairDirectoryExhibitors(first,links);
 assert.deepEqual(read.exhibitors,[{name:'Nordbageri A/S',sourceUrl:'https://www.musterfair.example/exhibitor/nordbageri/'},{name:'Fjordfisk ApS',sourceUrl:'https://www.musterfair.example/exhibitor/fjordfisk/'}]);
 assert.equal(read.more,false);assert.equal(read.nextStart,20);
});

test('names are read from the page text the app\'s reader returns',()=>{
 const markdown='**Exhibitor**\n\n[**Nordbageri A/S**](https://www.musterfair.example/exhibitor/nordbageri/ "Nordbageri A/S   ")\n\nDenmark\n\n[Hall 5.2 \\| D032](https://www.musterfair.example/musterfair-exhibitors/hall-plan/?halle=5.2)\n\n[Fjordfisk \\[Nord\\] ApS](https://www.musterfair.example/exhibitor/fjordfisk/)\n\n[Favorites\\\n\\\n( _0_)](https://www.musterfair.example/musterfair-exhibitors/list-of-exhibitors/favorites.php)';
 assert.deepEqual(M.fairDirectoryExhibitors(first,M.fairDirectoryPageLinks(markdown)).exhibitors.map(item=>item.name),['Nordbageri A/S','Fjordfisk [Nord] ApS']);
 assert.deepEqual(M.fairDirectoryPageLinks(''),[]);
});

test('a full page says there may be more and gives the next page start',()=>{
 const links=Array.from({length:20},(_,i)=>({url:'https://www.musterfair.example/exhibitor/firma-'+i+'/',text:'Firma '+i+' A/S'}));
 const read=M.fairDirectoryExhibitors(M.fairDirectoryCountryUrl(directory,'DK',20),links);
 assert.equal(read.exhibitors.length,20);assert.equal(read.more,true);assert.equal(read.nextStart,40);
});

test('an event names its readable directories once, for its own country, and none for a countrywide-only search',()=>{
 assert.deepEqual(M.participantDirectories({...event,sourceUrls:directory+'\nhttps://fair.example/exhibitors'}),[{directoryUrl:directory,countryCode:'DK',pageUrl:first}]);
 assert.deepEqual(M.participantDirectories({...event,audienceMode:'outside'}),[]);
 assert.deepEqual(M.participantDirectories({...event,country:''}),[]);
 assert.deepEqual(M.participantDirectories({...event,exhibitorUrl:'https://fair.example/exhibitors'}),[]);
});
