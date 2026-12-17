import test from 'node:test';
import assert from 'node:assert/strict';
import {radarLanguage,checkDraftLanguage} from '../src/radar-language.js';

test('Radar resolves the Messages language, independently of the interface',()=>{
 for(const term of ['Latviski','latviešu','Latviešu valoda','LV','lv-LV','Latvian'])assert.equal(radarLanguage(term)?.code,'lv');
 assert.equal(radarLanguage('Svenska')?.code,'sv');
 assert.equal(radarLanguage('en-GB')?.code,'en');
 assert.equal(radarLanguage('not a language'),null);
});
test('a provider cannot supply English for Latvian or a mismatched subject for an original',()=>{
 const lv=radarLanguage('Latvian'),en=radarLanguage('en');
 const body='Labdien! Pamanīju jūsu paziņojumu par jauno ražotni Zviedrijā. Vai varam sarunāt īsu sarunu?';
 const wrong='Hello, would you be open to a short conversation about your new facility?';
 assert.equal(checkDraftLanguage(lv,{body:wrong,subject:'New facility'}),false);
 assert.equal(checkDraftLanguage(lv,{intro:'I noticed your announcement about Sweden.'}),false);
 assert.equal(checkDraftLanguage(lv,{subject:'Your new facility',body}),false);
 assert.equal(checkDraftLanguage(lv,{subject:'Jaunā ražotne Zviedrijā',body}),true);
 assert.equal(checkDraftLanguage(lv,{intro:'Pamanīju jūsu sludinājumu par vakanci uzņēmumā Factory Ltd.'}),true);
 assert.equal(checkDraftLanguage(en,{body,subject:'New facility'}),false);
 assert.equal(checkDraftLanguage(lv,{body:body+' '+wrong}),false);
 assert.equal(checkDraftLanguage(lv,{intro:'Factory Ltd.'}),false);
});
test('short commercial sentences and local scripts, with no external detection service',()=>{
 for(const [code,intro] of [['sv','Jag såg att ni öppnar en ny fabrik.'],['da','Jeg så jeres opslag om en ny fabrik.'],['de','Ich habe Ihre Ankündigung gelesen.'],['en','I saw the Engineer vacancy.'],['en','Can we discuss engineering?'],['ru','Добрый день! Мы видели ваше объявление.'],['kk','Сәлеметсіз бе, сіздің хабарландыруыңызды көрдім.'],['zh-CN','您好，看到贵公司正在扩建。']]){
  assert.equal(checkDraftLanguage(radarLanguage(code),{intro}),true,code);
  if(code!=='en')assert.equal(checkDraftLanguage(radarLanguage(code),{intro:'We saw your announcement about a new plant.'}),false,code);
 }
});
