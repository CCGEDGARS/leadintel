import test from 'node:test';
import Translations from '../../customer/message-translations.js';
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

// A controlled set of introductions, not a measure of translation quality.
// Keep all directions so stronger rejection cannot hide false positives.
test('Radar keeps the requested language across the full Messages catalogue',()=>{
 const samples={
 en:'I noticed your announcement about the new factory in Sweden.',
 lv:'Pamanīju jūsu paziņojumu par jauno rūpnīcu Zviedrijā.',
 de:'Ich habe Ihre Ankündigung über die neue Fabrik in Schweden gelesen.',
 sv:'Jag såg att ni öppnar en ny fabrik i Sverige.',
 et:'Märkasin teie teadet uue tehase avamise kohta Rootsis.',
 lt:'Pastebėjau jūsų pranešimą apie naują gamyklą Švedijoje.',
 fi:'Huomasin, että olette avaamassa uuden tehtaan Ruotsiin.',
 no:'Jeg så at dere åpner en ny fabrikk i Sverige.',
 da:'Jeg så, at I åbner en ny fabrik i Sverige.',
 pl:'Dzień dobry, zauważyłem Państwa ogłoszenie o nowej fabryce w Szwecji.',
 fr:'Bonjour, je viens de lire votre annonce sur la nouvelle usine en Suède.',
 nl:'Ik heb uw bericht over de nieuwe fabriek in Zweden gelezen.',
 es:'Hola, leí su anuncio sobre la nueva fábrica en Suecia.',
 it:'Buongiorno, ho visto il vostro annuncio sulla nuova fabbrica in Svezia.',
 pt:'Olá, li a sua notícia sobre a nova fábrica na Suécia.',
 cs:'Dobrý den, zaznamenal jsem vaše oznámení o nové továrně ve Švédsku.',
 sk:'Dobrý deň, všimol som si vaše oznámenie o novej továrni vo Švédsku.',
 ro:'Bună ziua, am citit anunțul dumneavoastră despre noua fabrică din Suedia.',
 bg:'Здравейте, видях съобщението ви за новата фабрика в Швеция.',
 hr:'Dobar dan, pročitao sam vašu objavu o novoj tvornici u Švedskoj.',
 sl:'Dober dan, opazil sem vašo objavo o novi tovarni na Švedskem.',
 hu:'Üdvözlöm, olvastam az új svédországi gyárról szóló bejelentésüket.',
 el:'Είδα την ανακοίνωσή σας για το νέο εργοστάσιο στη Σουηδία.',
 uk:'Добрий день, я побачив ваше оголошення про новий завод у Швеції.',
 ru:'Добрый день, я увидел ваше объявление о новом заводе в Швеции.',
 kk:'Сәлеметсіз бе, сіздің Швециядағы жаңа зауыт туралы хабарламаңызды көрдім.',
 tr:'Merhaba, İsveç’te yeni bir fabrika açacağınıza dair duyurunuzu gördüm.',
 'zh-CN':'我看到了贵公司关于在瑞典新建工厂的公告。',
 'zh-TW':'我看到了貴公司關於在瑞典新建工廠的公告。'
 };
 const codes=Object.keys(samples);
 assert.deepEqual(codes.sort(),Object.keys(Translations.languages).sort());
 const conflicts=[];
 for(const code of codes){
  const target=radarLanguage(code);
  assert.equal(target?.code,code);
  for(const [language,intro] of Object.entries(samples)){
   const accepted=checkDraftLanguage(target,{intro});
   if(accepted!==(language===code))conflicts.push({code,language,accepted});
  }
 }
 assert.deepEqual(conflicts,[]);
});
test('a shared name does not override the writing system of an entire sentence',()=>{
 const traditional=radarLanguage('zh-TW'),simplified=radarLanguage('zh-CN');
 assert.equal(checkDraftLanguage(simplified,{intro:'您好，我看到了贵公司发布的最新公告。'}),true);
 assert.equal(checkDraftLanguage(traditional,{intro:'您好，我看到了貴公司發布的最新公告。'}),true);
 for(const target of [traditional,simplified,radarLanguage('el')]){
  assert.equal(checkDraftLanguage(target,{intro:'We noticed your announcement at 公司 and Ελλάδα.'}),false);
 }
});
