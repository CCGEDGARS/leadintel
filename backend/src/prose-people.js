import '../../customer/discovery-engine.js';
import {localRoles} from './scout-local-search.js';

const D=globalThis.LeadIntelDiscovery;
// Grammar only. Company must be an explicit argument of the assertion.
// P = person, C = literal company, T = title, R = stated scope (never a title).
const languages={
 da:{
  market:'Denmark',at:['hos','i','for'],
  titles:['P er T @ C','P er @ C T','@ C er P T','P arbejder som T @ C',
   'P arbejder @ C som T','@ C arbejder P som T','P er ansat som T @ C'],
  scopes:['er ansvarlig for','har ansvaret for','står for','leder','varetager']
   .flatMap(verb=>['P '+verb+' R @ C','@ C '+verb.split(' ')[0]+' P '+[...verb.split(' ').slice(1),'R'].join(' ')]),
  roleModifiers:['administrerende','teknisk','økonomisk','kommerciel','ledende','regional','assisterende'],
  unsafeScope:/(?:^|\s)(?:hos|for|ikke|ingen|tidligere|fra|indtil|til|uden|i|eller|ApS|A\/S)(?:\s|$)/iu,
  reject:/har forladt|fratræder|ophørt|pensioneret|prisvind|kunde|leverandør|udtalels|anmeldelse|rådgiv|konsulent|forfatter|skrevet af|vinder|prisuddel|prisbeløn|tidligere|fratr[åæ]|ekstern|ikke længere|indtil|frem til|på vegne af|ledige stillinger/iu
 },
 de:{
  market:'Germany',at:['bei','der','von'],
  titles:['P ist T @ C','P ist @ C T','@ C ist P T','P arbeitet als T @ C',
   'P arbeitet @ C als T','@ C arbeitet P als T','P ist @ C als T tätig','P ist als T @ C tätig'],
  scopes:['zuständig','verantwortlich'].flatMap(end=>['P ist für R @ C '+end,'P ist @ C für R '+end,
   '@ C ist P für R '+end,'P ist für R '+end+' @ C']).concat(
   ['den','die','das',''].flatMap(article=>['P leitet '+article+' R @ C','@ C leitet P '+article+' R']),
   ['P verantwortet R @ C','@ C verantwortet P R']),
  roleModifiers:['technischer','technische','kaufmännischer','kaufmännische','leitender','leitende'],
  unsafeScope:/(?:^|\s)(?:bei|nicht|kein\p{L}*|bisher|bis|gestern|früher|statt|für|ohne|oder|AG|GmbH|KG)(?:\s|$)|\bvon\s+\p{L}+\s+\p{L}+/iu,
  reject:/verlassen|ruhestand|ausgeschieden|kund(?:e|in)|lieferant|zuliefer|referenz|bewertung|berater|beratend|autor(?:in|en)?\b|verfasst von|preisträger|gewinner|ausgezeichnet|ehemalig|früher|extern|freie[rns]?\b|nicht mehr|gewesen|im auftrag|stellenangebote/iu
 }
};

const fold=s=>s.toLowerCase().replace(/\s+/gu,' ').trim();
const templates=new Map();
const word=String.raw`\p{L}[\p{L}’'-]{0,48}`;
const field=n=>word+'(?:\\s+'+word+'){0,'+n+'}';
function compile(pack){
 const fields={P:'(?<person>'+field(3)+')',C:'\\x01',T:'(?<title>'+field(4)+')',
  R:'(?<responsibility>'+field(7)+')','@':'(?:'+pack.at.join('|')+')'};
 const rules=[...pack.titles,...pack.scopes].map(pattern=>
  new RegExp('^'+pattern.split(/\s+/).map(key=>fields[key]??key).join('\\s+')+'$','iu'));
 const buyerRoles=['Procurement Manager','Production Manager','Project Manager','Operations Manager',
  'Technical Director','Construction Manager','Installation Manager','Executive leadership'];
 const aliases=new Set(localRoles({market:pack.market,buyerRoles}).map(fold));
 return {rules,aliases};
}

function isTitle(title,pack,aliases){
 if(aliases.has(fold(title)))return true;
 if(!D.managementTitle(title))return false;
 const parts=fold(title).split(' ');
 // Prevent a management word anywhere in an arbitrary clause from making it a title.
 return parts.length===1||parts.length===2&&(
  pack.roleModifiers.includes(parts[0])&&D.managementTitle(parts[1])||
  D.managementTitle(parts[0])&&D.buyerFunction(parts[1])!==parts[1]);
}

const excluded=/testimonial|customer story|supplier|advis[eo]r|award winner|former employee|["“”„«»]|^\s*>/iu;
const escape=s=>s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');

// Parse already-read text only. Caller establishes source ownership and freshness.
// Only current, affirmative statements are returned. Confidence describes the
// wording, not current employment verification or permission to contact anyone.
export function prosePeople({text,sourceUrl,company,language}={}){
 if(![text,sourceUrl,company,language].every(v=>typeof v==='string'&&v.trim()))return [];
 const code=language.toLowerCase().split(/[-_]/)[0];
 if(!Object.hasOwn(languages,code)||company.length>180||/[\r\n\x01]/.test(company))return [];
 let url;
 try{url=new URL(sourceUrl);}catch{return [];}
 if(!/^https?:$/.test(url.protocol)||url.username||url.password)return [];
 const pack=languages[code];
 if(!templates.has(code))templates.set(code,compile(pack));
 const {rules,aliases}=templates.get(code);
 const employer=new RegExp(escape(company.trim()).replace(/\s+/g,'\\s+'),'giu');
 const blocked=s=>excluded.test(s)||pack.reject.test(s);
 const results=[];
 let restricted=false;
 const lines=text.split(/\r?\n/);
 for(const [index,line] of lines.entries()){
  // A heading scopes everything below it up to the next heading. A short
  // unsigned label can also introduce a quote, byline or historical roster.
  if(/^\s*#{1,6}\s/.test(line)){restricted=blocked(line);continue;}
  if(!line.trim()||restricted)continue;
  if(blocked(line)){
   if(line.length<100&&!fold(line).includes(fold(company)))restricted=true;
   continue;
  }
  if(blocked(lines[index+1]||'')&&!/^\s*#{1,6}\s/.test(lines[index+1]))continue;
  for(const sentence of line.trim().split(/(?<=[.!?])\s+/u)){
   if(sentence.length>500||/[?\x01]/.test(sentence))continue;
   const body=sentence.replace(/[.!]$/,'').replace(employer,'\x01');
   if(!body.includes('\x01'))continue;
   for(const rule of rules){
    const claim=rule.exec(body)?.groups;
    if(!claim)continue;
    const {person,title,responsibility}=claim;
    if(!D.scoutCommitteeName(person)||fold(person)===fold(company))continue;
    if(title&&!isTitle(title,pack,aliases))continue;
    if(responsibility&&(pack.unsafeScope.test(responsibility)||D.buyerFunction(responsibility)===responsibility))continue;
    results.push({person,...(title?{title}:{responsibility}),sentence,sourceUrl,status:'current',
     confidence:title?'high':'medium'});
    break;
   }
  }
 }
 return results;
}
