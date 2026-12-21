// Reviewed country-language search vocabulary. Locale never changes source trust.
const packs={
 en:{steel_fabrication:['manufacture','steel structures'],en1090_self_statement:['certified','steel fabrication']},
 da:{steel_fabrication:['fremstiller','stålkonstruktioner'],en1090_self_statement:['certificeret','stålkonstruktioner']},
 nb:{steel_fabrication:['produserer','stålkonstruksjoner'],en1090_self_statement:['sertifisert','stålkonstruksjoner']},
 sv:{steel_fabrication:['tillverkar','stålkonstruktioner'],en1090_self_statement:['certifierade','stålkonstruktioner']}
};
export function localeTag(value){
 const x=String(value??'').match(/^([a-z]{2,3})(?:-[a-z]{2})?$/i)?.[1]?.toLowerCase();
 return x==='no'?'nb':x??null;
}
export function localQuery(language,company,field){
 const profile=Object.hasOwn(packs,language??'')?packs[language]:null;
 if(!profile||!Object.hasOwn(profile,field.concept))return null;
 const words=profile[field.concept];
 const n=String(company).replace(/["\r\n]/g,'').trim().slice(0,160);
 const standard=field.terms?.find(t=>/^EN\s*1090\s*-\s*[123]$/i.test(t));
 return n?['"'+n+'"',...words,...(standard?[standard]:[])].join(' '):null;
}
const svVeto=/\b(?:inte|aldrig|tidigare|avser|planerar|utgånget|förfallit|underleverantör\p{L}*|samarbetspartner\p{L}*|via (?:en |vår |våra )?partner\p{L}*)\b/iu;
const fabricationVeto={nl:/\b(?:niet|nooit|voorheen|via (?:een |onze )?partner|door (?:een |onze )?partner|uitbeste\p{L}*|inkopen|ingekocht|van plan)\b/iu ,de:/\b(?:nicht|nie|ehemalig\p{L}*|früher|fremdfertig\p{L}*|fertigen lassen|(?:über|durch|bei) (?:einen? |unsere[nm]? )?(?:partner\p{L}*|zuliefer\p{L}*)|ausgelagert\p{L}*)\b/iu};
export function localeVeto(quote,language,field){
 if(field.concept==='local_fabrication_statement'&&Object.hasOwn(fabricationVeto,language)&&fabricationVeto[language].test(quote))return true;
 return language==='sv'&&['steel_fabrication','en1090_self_statement','exclusive_in_house'].includes(field.concept)&&svVeto.test(quote);
}
const isThirdHeading=/kund(?:case|projekt|berättelse|omdöme)|referens\p{L}*|testimonial|case stud|underleverantör/iu;
const normalize=s=>s.toLowerCase().replace(/\bab\b/gu,'').normalize('NFKD').replace(/\p{M}/gu,'').replace(/[^a-z0-9]/g,'');
const std=/\bEN(?:\s*[-‐‑–−])?\s*1090\s*[-‐‑–−]\s*([123])(?!\d|[-‐‑–−]\s*\d)/giu;
export function localeSelfStatement(page,url,field,company,language,{has,splitText,caution,rejects}){
 if(language!=='sv'||url.protocol!=='https:'||url.search||!url.hostname.endsWith('.se'))return null;
 const host=url.hostname.replace(/^www\./,'');
 const title=page.title;
 if(typeof title!=='string'||title.length>200||(!has(title,company)&&
   !(has(title,host)&&normalize(company)===normalize(host.slice(0,-3)))))return null;
 const claim=field.concept;
 if(!['steel_fabrication','en1090_self_statement'].includes(claim))return null;
 const expected=field.terms.map(t=>t.match(/^EN\s*1090\s*-\s*([123])$/iu)?.[1]).filter(Boolean);
 if(claim==='en1090_self_statement'&&expected.length!==1)return null;
 if(claim==='steel_fabrication'&&!field.terms.some(t=>/^stålkonstruktioner$/iu.test(t)))return null;
 const heads=[];
 for(const raw of page.text.slice(0,100000).split(/\r?\n/)){
  const m=raw.match(/^\s{0,3}(#{1,6})\s+(.+)$/u);
  if(m){
   while(heads.length&&heads.at(-1).level>=m[1].length)heads.pop();
   heads.push({level:m[1].length,third:isThirdHeading.test(m[2])});continue;
  }
  if(heads.some(h=>h.third)||!/^\s*(?:[-*+]\s+)?\p{Lu}/u.test(raw))continue;
  for(const quote of splitText(raw.replace(/^\s*[-*+]\s+/,''))){
   if(quote.length>300||caution(quote)||rejects(quote,field)||svVeto.test(quote)||
      /["“”„«»]/u.test(quote)||!field.terms.every(t=>has(quote,t)))continue;
   if(claim==='steel_fabrication'&&/^vi\s+(?:tillverkar|producerar|fabricerar)\b/iu.test(quote))
    return {quote,basis:'first_party_production_statement',method:'locale_profile'};
   if(claim==='en1090_self_statement'&&/^vi är certifierad(?:e|t)?\b/iu.test(quote)){
    const first=[...quote.replace(/\u00ad/g,'').matchAll(std)][0];
    if(first?.[1]===expected[0]&&!/\b(?:arbetar|kräver|leverantör|uppfyller|gäller)\b/iu.test(quote.slice(0,first.index)))
     return {quote,basis:'first_party_certification_statement',method:'locale_profile'};
   }
  }
 }
 return null;
}

// An opt-in capability only: never substitute this for exclusivity, location,
// buyer authority or certification. Use the original first-party text.
export function localFabricationStatement(page,url,field,company,language,{has,caution,rejects}){
 if(field.concept!=='local_fabrication_statement'||!['nl','de'].includes(language)||url.protocol!=='https:'||url.search)return null;
 const host=url.hostname.replace(/^www\./,'').split('.').slice(0,-1).join('.');
 const brand=company.replace(/\s+(?:GmbH(?: & Co\. KG)?|UG|AG|B\.V\.|BV)$/iu,'');
 if(!has(page.title,company)&&!has(page.title,brand)&&normalize(host)!==normalize(brand))return null;
 const sections=[];
 const third=/testimonial|case stud|klantverhaal|klantervar|beoordeling|referenz|kundenstimme|kundenbericht|kundenprojekt/iu;
 const veto=fabricationVeto[language];
 const statement=language==='nl' ? /^wij (?:produceren|fabriceren|vervaardigen)\b/iu
  : /^(?:(?:dabei )?planen, fertigen und montieren wir|wir fertigen|wir (?:bauen|errichten) [^,.]{2,75}, fertigen)\b/iu;
 for(const raw of page.text.slice(0,100000).split(/\r?\n/)){
  const heading=raw.match(/^\s*(#{1,6})\s+(.+)/u);
  if(heading){
   while(sections.length&&sections.at(-1).level>=heading[1].length)sections.pop();
   sections.push({level:heading[1].length,third:third.test(heading[2])});continue;
  }
  if(sections.some(h=>h.third)||/["“”„«»]/u.test(raw)||veto.test(raw))continue;
  for(const quote of raw.split(/(?<=[.!?])\s+(?=[\p{Lu}\p{N}])/u).map(x=>x.replace(/\s+/gu,' ').trim())){
   if(quote.length<20||quote.length>300||!statement.test(quote)||caution(quote)||rejects(quote,field)||!field.terms.every(t=>has(quote,t)))continue;
   return {quote,basis:'first_party_production_statement',method:'locale_profile'};
  }
 }
 return null;
}
