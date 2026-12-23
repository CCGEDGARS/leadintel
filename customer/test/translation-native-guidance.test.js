const test=require('node:test'),assert=require('node:assert/strict'),T=require('../message-translations.js');
// Danish, Norwegian and Finnish (the Nordic markets) received only one generic sentence before 23 Dec 2026.
const system=language=>T.prompt({subject:'Steel capacity',message:'Hi Anna\n\nRegards\nMaris'},language,['Anna','Maris']).system;

test('every Nordic, Baltic and main EU language has its own writing guidance',()=>{
  for(const language of ['da','no','sv','fi','de','nl','pl','et','lt','lv','fr','es','it'])assert.doesNotMatch(system(language),/Use natural local business phrasing/,language);
});

test('Scandinavian guidance names the greeting, the closing, informal address and one-word compounds',()=>{
  assert.match(system('da'),/Hej.*Med venlig hilsen/s);assert.match(system('da'),/never the formal De/);assert.match(system('da'),/never Norwegian or Swedish/);
  assert.match(system('no'),/Bokmål/);assert.match(system('no'),/Hei.*Med vennlig hilsen/s);
  assert.match(system('sv'),/Hej.*Med vänlig hälsning/s);assert.match(system('sv'),/never the formal Ni/);
  assert.match(system('fi'),/Hei.*Ystävällisin terveisin/s);
  for(const language of ['da','no','sv','fi'])assert.match(system(language),/compound nouns as one word/,language);
});

test('guidance never asks for a greeting that needs a known gender',()=>{
  for(const [language,form] of [['de','Sehr geehrter Herr'],['nl','Geachte heer'],['pl','Szanowny Panie'],['es','Estimado'],['it','Egregio'],['lt','Gerbiamas']])assert.match(system(language),new RegExp('(?:Do not use|never)[^.]*'+form),language);
});

test('case languages keep protected names in their literal spelling',()=>{
  for(const language of ['fi','pl','et','lt'])assert.match(system(language),/literal spelling/,language);
});
