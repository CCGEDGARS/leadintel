// Narrow public self-attestation rule for EN 1090. Not certificate verification.
const requested=/^en(?:\s*[-‐‑–−])?\s*1090\s*[-‐‑–−]\s*([123])$/iu;
const statement=/^(?:vi er certificer(?:et|ede)|vores virksomhed er certificer(?:et|ede)|we are certified|our company is certified)\b/iu;
const norwayStatement=/^(?:vi er sertifisert|vår(?:e)? virksomhet er sertifisert)\b/iu;
const disallowed=/\b(?:ikke|aldrig|tidligere|aldri|utløpt|underleverandør\p{L}*|udløb\p{L}*|afventer|planlægger|samarbejdspartner\p{L}*|underleverandør\p{L}*|suppliers?|partners?|expired|previously|formerly|pending|unless|must)\b/iu;
const blockedHeading=/kundeudtal|kundeuttal|kundeprosjekt|kundecase|kundehistor|testimonial|case stud|customer stor|supplier certific|underleverandør|^refer(?:encer|anser)\b/iu;
const code=/\bEN(?:\s*[-‐‑–−])?\s*1090\s*[-‐‑–−]\s*([123])(?![0-9]|[-‐‑–−]\s*[0-9])/giu;
const separateProcess=/\b(?:krav|arbejder|arbeider|utfører|udfører|udføres|opfylder|forudsætter|gælder|requires?|works?|performs?|meets?)\b/iu;
const unwrapCodeQuotes=s=>s.replace(/["“”„«»](?:DS\/)?EN\s*1090\s*[-‐‑–−]\s*[123]["“”„«»]/giu,'STANDARD');
const hasOtherQuotes=s=>/["“”„«»]/u.test(unwrapCodeQuotes(s));
const possessive=/^(?:vores|our)\s+EN\s*1090\s*[-‐‑–−]\s*([123])(?:\s*[-‐‑–−]\s*|\s+)(?:certificering|certification)\b/iu;
const named=(s,company,fold)=>{
 const claim=fold(s), name=fold(company);
 return claim.startsWith(name+' ')&&/^(?:er certificer(?:et|ede)|is certified)\b/u.test(claim.slice(name.length+1));
};
const lead=/^(?:vi er certificeret i henhold til følgende standarder|we are certified to the following standards)[:.]?$/iu;
const bullet=/^\s*[-*+]\s+((?:DS[/-])?EN\s+(?:ISO\s+)?[0-9][^\r\n]{2,170})$/iu;
const label=/^(?:DS[/-])?EN\s+(?:ISO\s+)?[0-9]+\s*[-‐‑–−]\s*[0-9]+/iu;
function listProof(lines,index,part,unsafe,fold){
 let previousLabel=null;
 for(const raw of lines.slice(index+1,index+9)){
  const line=raw.replace(/^[\s\u200B\uFEFF]+|[\s\u200B\uFEFF]+$/gu,'');
  if(!line)continue;
  const item=line.match(bullet)?.[1];
  if(item){
   previousLabel=item.match(label)?.[0];
   if(unsafe(item)||!previousLabel)break;
   const first=[...item.matchAll(code)][0];
   if(first?.index===previousLabel.search(/EN/iu)&&first[1]===part)return line;
   continue;
  }
  const link=line.match(/^\[([^\[\]]{1,100})\]\([^()\s]{1,250}\)$/u)?.[1];
  const linkLabel=link?.match(label)?.[0];
  if(linkLabel&&previousLabel&&fold(linkLabel)===fold(previousLabel))continue;
  break;
 }
 return null;
}
const lineHead=/^\s{0,3}(#{1,6})\s+([^#].*)$/u;
// The direct HTML reader retains clickable text as Markdown. Ignore URL
// syntax when interpreting label text, not the label or adjacent characters.
export const visibleLinkText=value=>String(value??'').replace(/\[([^\[\]\r\n]+)\]\((?:https?:\/\/|\/|#)[^()\s]*\)/gu,'$1');
const samePageCard=/^\s*\[([^\[\]\r\n]+)\]\(([^()\s]+)\)\s*$/u;
const cardLead=/^3rd Party <Code>\s+NS\s*[-‐‑–−]?\s*EN\s+1090\s*[-‐‑–−]\s*([123])\s+\(CE-merking\)\s+(?=Vi er sertifisert\b)/iu;

export function certificationStatement(page,url,field,company,{has,fold,splitText,caution,rejects}){
 const norwegian=/\.no$/iu.test(url.hostname)&&field.terms.some(t=>fold(t)==='sertifisert');
 const signals=field.terms.filter(t=>/^(?:certificeret|certified)$/u.test(fold(t))||(norwegian&&fold(t)==='sertifisert'));
 const standards=field.terms.map(t=>fold(t).match(requested)).filter(Boolean);
 if(url.protocol!=='https:'||url.search||standards.length!==1||signals.length!==1||
    field.terms.length!==2||typeof page.title!=='string'||page.title.length>200||!has(page.title,company))return null;
 const part=standards[0][1], scope=[];
 const unsafe=s=>caution(s)||rejects(s,field)||disallowed.test(s)||hasOtherQuotes(s);
 const accepted=(quote,method)=>({quote,basis:'first_party_certification_statement',method});
 const lines=page.text.slice(0,100000).split(/\r?\n/);
 for(const [index,rawLine] of lines.entries()){
  const head=rawLine.match(lineHead);
  if(head){
   while(scope.length&&scope.at(-1).level>=head[1].length)scope.pop();
   scope.push({level:head[1].length,blocked:blockedHeading.test(head[2])});
   continue;
  }
  if(scope.some(h=>h.blocked))continue;
  let line=rawLine;
  if(norwegian){
   const card=rawLine.match(samePageCard);
   if(card){
    const text=card[1],prefix=text.match(cardLead);
    if(!prefix||prefix[1]!==part||unsafe(text))continue;
    try{
     const target=new URL(card[2],url);
     if(target.origin!==url.origin||target.pathname!==url.pathname||target.search||target.username||target.password)continue;
    }catch{continue;}
    line=text.slice(prefix[0].length);
   }else line=visibleLinkText(rawLine);
  }
  if(!/^\s*\p{Lu}/u.test(line))continue;
  if(lead.test(line.trim())&&!unsafe(line)){
   const item=listProof(lines,index,part,unsafe,fold);
   if(item)return accepted(line.trim()+'\n'+item,'owned_standard_list');
  }
  const sentences=splitText(line);
  for(const [i,sentence] of sentences.entries()){
   if(sentence.length>240||unsafe(sentence))continue;
   const previous=sentences[i-1];
   if(previous&&previous.length<=240&&!unsafe(previous)&&named(previous,company,fold)&&
      sentence.match(possessive)?.[1]===part)
    return accepted(previous+' '+sentence,'adjacent_owned_standard');
   const own=sentence.match(norwegian?norwayStatement:statement);
   const companyName=fold(company),value=fold(sentence);
   const ownName=norwegian&&value.startsWith(companyName+' ')?value.slice(companyName.length+1).match(/^er sertifisert\b/u):null;
   if(!own&&!ownName)continue;
   const comparable=sentence.replace(/\u00ad/gu,'');
   const first=[...comparable.matchAll(code)][0];
   const start=own?own[0].length:companyName.length+1+(ownName?.[0].length||0);
   if(first?.[1]===part&&!separateProcess.test(comparable.slice(start,first.index)))
    return {...accepted(sentence,'self_statement'),...(line!==rawLine?{sourceMarkup:rawLine}:{})};
  }
 }
 return null;
}
