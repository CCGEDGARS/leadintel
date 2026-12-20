import test from 'node:test';
import assert from 'node:assert/strict';
import {scoutPrimaryPlan as after,rankScoutSources} from '../src/scout-primary.js';
const request=(description,markets=['Norway'],offers='Industriell automasjon og styringssystemer')=>({count:10,markets,profile:{offers},profiles:[{description}]});
const brief='Norske næringsmiddelprodusenter som bruker pakkemaskiner og automatiserte produksjonslinjer ved egne fabrikker';
const foodQuery='næringsmiddelprodusent matproduksjon fabrikk produksjonslinjer Norge';
test('the updated route targets food factories',()=>{
 assert.equal(after(request(brief))[0].query,foodQuery);
});
test('a vendor of packaging machinery for food manufacturers still targets machinery makers',()=>{
 for(const profile of ['Norske maskinbyggere som bygger pakkemaskiner for matprodusenter','Produsenter av pakkemaskiner for næringsmiddelprodusenter','Manufacturers of custom production equipment for food manufacturers'])
  assert.equal(after(request(profile))[0].topic,'equipment',profile);
});
test('a distributor selling to food factories is not treated as a factory',()=>{
 for(const profile of ['Distributører av pakkemaskiner til norske matprodusenter','Norske leverandører av produksjonsutstyr til næringsmiddelprodusenter']){
  assert.notEqual(after(request(profile))[0]?.topic,'food',profile);
 }
});
test('food and beverage factory buyer variants activate even when end-user machinery is mentioned',()=>{
 for(const profile of ['Drikkevareprodusenter som bruker tappemaskiner','Food manufacturers operating industrial packaging machines','Matvareprodusenter som bruker pakkemaskiner','Norske matprodusenter som kjøper pakkemaskiner fra maskinbyggere','Norske matprodusenter som bruker leverandører av pakkemaskiner til næringsmiddelprodusenter'])
  assert.equal(after(request(profile))[0].query,foodQuery,profile);
});
test('other countries and generic Norwegian plants retain the previous route',()=>{
 assert.deepEqual(after(request('Food manufacturers',['Sweden'],'Production equipment')).map(x=>x.topic),['plant']);
 assert.deepEqual(after(request('General production plants and manufacturers in Norway')).map(x=>x.topic),['plant']);
 assert.deepEqual(after(request('Building contractors and steel workshops',['Denmark'],'Structural steel fabrication and workforce rental')).map(x=>x.topic),['build','workshop']);
 assert.deepEqual(after(request(brief,['Norway','Sweden'])).map(x=>x.query),[foodQuery,'tillverkningsföretag automation produktionslinjer Sverige']);
});
test('query vocabulary contains no company name or source constraint from the brief',()=>{
 const extra=request(brief+' som Fiktiv A/S, site:example.invalid');
 assert.ok(after(extra).length);
 assert.ok(!JSON.stringify(after(extra)).match(/Fiktiv|site:|example/i));
});
test('source ranking cannot add a company or elevate directory by inventing proof',()=>{
 const rows=[{url:'https://directory.example.no/'},{url:'https://factory.example.no/fabrikker'}];
 const ranked=rankScoutSources(rows,{market:'Norway',topic:'food',query:foodQuery});
 assert.deepEqual(ranked,[rows[1],rows[0]]);
});
