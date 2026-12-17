import Translations from '../../customer/message-translations.js';
import Content from '../../customer/content-language.js';

// Reuse the personal message catalogue, including native language names.
// Do not guess from the country of the event or the language of the UI.
export function radarLanguage(value){
 const raw=String(value||'').trim().normalize('NFC').toLowerCase().replace(/_/g,'-');
 const term=/^latviski$|^latviešu valod[āa]$/.test(raw)?'lv':raw;
 for(const [code,names] of Object.entries(Translations.languages)){
  const name=Content.EMAIL_LANGUAGES[code];
  if([code,name,...names].some(s=>s?.toLowerCase()===term)||
     (/^[a-z]{2}-[a-z]{2}$/.test(term)&&term.split('-')[0]===code))return {code,name};
 }
 return null;
}

// A conservative check for conflicting language evidence, not a fluency score.
// Short product names and signatures provide no independent language evidence.
const markers={
 en:'hello hi dear we i noticed saw your the a you to and can would our about new with facility vacancy thank regards could discuss is are for in this announcement',
 lv:'labdien sveiki pamanīju redzēju jūsu jūs jums vai par ar un mēs es mūsu varam kā lai uz jaunā jauno paldies vēlos saistībā',
 sv:'hej jag såg att ni er ert era och den med för en om vi skulle kan till ny',
 da:'hej jeg så at i jer jeres og den med for en om vi kunne kan til ny åbner åbne virksomhed ønsker også mulighed muligheder besked',
 no:'hei jeg så at i dere deres og den med for en om vi kunne kan til ny åpner åpne bedrift ønsker også mulighet muligheter melding',
 de:'hallo wir ich ihre ihren ihr sie und habe dass für mit der die das können über',
 fi:'hei huomasin että teidän ja voimme kanssa uuden on olisiko',
 et:'tere teie ja et kas me saame uue olen märkasin',
 lt:'sveiki jūsų jums mes ir apie ar kad su naują pastebėjau',
 fr:'bonjour votre vous nous le la de pour sur et avec une un',
 es:'hola su usted el la de para sobre con una un gracias',
 it:'buongiorno vostra vostro il la di per una con che',
 nl:'hallo uw u wij ik voor over en met een het de',
 pl:'dzień dobry państwa czy z i na o w że',
 pt:'olá sua seu para sobre com uma obrigado em que',
 cs:'dobrý den vaše vás se na o že s pro jsem jsme jste nové ve rádi bylo bychom chtěli děkuji',
 sk:'dobrý deň vaše vás sa na o že s pre som sme ste novej vo radi bolo chceli ďakujem',
 ro:'bună ziua dumneavoastră și pentru cu de la despre',
 hr:'dobar dan vaš vašu za i u na s da',
 sl:'dober dan vaš vašo za in v na s da',
 hu:'üdvözlöm önök és az hogy egy új a',
 tr:'merhaba sizin için ve bir yeni ile',
 ru:'здравствуйте добрый день мы ваш ваше ваша вы о и в для',
 uk:'вітаю добрий день ми ваш про і для що',
 bg:'здравейте добър ден вашата и за на че',
 kk:'сәлеметсіз бе сіз сіздің және туралы біз'
};
const words=Object.entries(markers).map(([code,text])=>[code,new Set(text.split(' '))]);
const cyrillic=new Set(['ru','kk','uk','bg']);
// Shared Han characters are neutral. A name or one repeated character should
// not outweigh the rest of the text. Do not convert any of the original copy.
const hanVariants={
 'zh-CN':'贵关厂发国业门扩设项请与为这会进开产计备资联络时机组织话场购运应贸务销长见兴书对团区动间简吗询谢议沟电过还将让们来后点谈',
 'zh-TW':'貴關廠發國業門擴設項請與為這會進開產計備資聯絡時機組織話場購運應貿務銷長見興書對團區動間簡嗎詢謝議溝電過還將讓們來後點談'
};
const closeLanguages={no:'da',da:'no',cs:'sk',sk:'cs',sl:'hr',hr:'sl',lv:'lt',lt:'lv',uk:'ru',ru:'uk'};
function conflictingHan(code,text){
 const distinct=new Set(text);
 const count=key=>[...hanVariants[key]].filter(letter=>distinct.has(letter)).length;
 return count(code==='zh-CN'?'zh-TW':'zh-CN')>=count(code)+2;
}
function evidence(code,text){
 const normalized=text.normalize('NFC').toLowerCase();
 const tokens=new Set(normalized.match(/\p{L}+/gu)||[]);
 const scores=Object.fromEntries(words.map(([id,set])=>[id,[...tokens].filter(token=>set.has(token)).length]));
 // Ukrainian and Kazakh share і. Do not assign it to either in isolation.
 // A conflicting language gets the same weight as the requested one.
 if(/[әғқңөұүһ]/u.test(normalized))scores.kk+=2;
 if(/[їєґ]/u.test(normalized)||(scores.uk>=2&&/і/u.test(normalized)))scores.uk+=2;
 // Shared greetings need a second clue. A foreign name alone does not
 // decide between Baltic languages in an otherwise unrelated sentence.
 if(code==='lv'||code==='lt'){
  if(/[āēīļķņģ]/u.test(normalized))scores.lv+=2;
  if(/[ąęėįų]/u.test(normalized))scores.lt+=2;
 }
 const dominant=Math.max(...Object.values(scores));
 const foreignScript=/[\p{Script=Cyrillic}\p{Script=Han}\p{Script=Greek}]{3}/u.test(normalized);
 if(code.startsWith('zh')||code==='el'){
  const greek=code==='el';
  if(dominant>=2||!greek&&conflictingHan(code,normalized))return -1;
  const matches=greek?/\p{Script=Greek}{2}/u:/\p{Script=Han}{2}/u;
  return matches.test(normalized)?1:foreignScript?-1:0;
 }
 if(foreignScript&&!cyrillic.has(code))return -1;
 const own=scores[code]||0;
 // When the languages share most function words, even a one-word lead
 // can distinguish them. A lone company or product name is inconclusive.
 const related=scores[closeLanguages[code]];
 if(related>=2&&related>own)return -1;
 if(dominant>=2&&dominant>=own+2)return -1;
 if(related===own)return 0;
 if(own>=2||own===1&&dominant===1&&tokens.size>=2)return 1;
 return 0;
}
export function checkDraftLanguage(target,draft){
 if(!target)return true;
 const check=text=>evidence(target.code,text);
 const body=draft.body||draft.intro||'';
 if(check(body)!==1||draft.subject&&check(draft.subject)<0)return false;
 return !body.split(/[.!?。！？\n]+/u).some(part=>check(part)<0);
}
