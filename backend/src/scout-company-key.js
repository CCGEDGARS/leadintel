// Evidence of common ownership for this list only. No CRM merge, no global
// alias table. An acronym alone, similar domains or shared branding are weak.
const normal=value=>String(value||'').normalize('NFC').toLowerCase()
 .replace(/\b(?:och|and)\b|&/g,' ').replace(/[^\p{L}\d]+/gu,' ').trim();
const stem=value=>normal(value).replace(/ ab$/,'');
const initials=name=>name.split(' ').map(part=>part[0]).join('');
const contains=(text,name)=>(' '+normal(text)+' ').includes(' '+name+' ');
export function swedishIdentity(result,pages){
 if(result.market!=='Sweden'||!result.company||!result.domain)return;
 const name=stem(result.company);
 if(name.length<3)return;
 const numbers=new Set(),aliases=new Set();
 for(const page of pages){
  let url;
  try{url=new URL(page.url);}catch{continue;}
  if(url.protocol!=='https:'||url.hostname.replace(/^www\./,'')!==result.domain)continue;
  const text=String(page.text||'').slice(0,16000);
  if(!contains(text,name))continue;
  for(const match of text.matchAll(/\b(?:org(?:anisations)?\.?\s*(?:nr|nummer))\.?\s*:?\s*(5\d{5})[- ]?(\d{4})\b/giu)){
   const id=match[1]+match[2];
   if([...id].reduce((n,d,i)=>{const v=Number(d)*(i%2?1:2);return n+v%10+Math.floor(v/10);},0)%10===0)numbers.add(id);
  }
  if(name.length>6)aliases.add(name);
  // Only legal/trading names explicitly published in a title or a
  // standalone label. A customer mentioned in prose cannot supply an alias.
  for(const line of text.split(/\r?\n/)){
   if(line.length>180)continue;
   for(const part of line.split(/[|–—]| - /)){
    const label=stem(part.replace(/^\s*(?:©|copyright)\s*(?:\d{4})?/i,''));
    if(label.length>6&&label.split(' ').length>=3&&initials(label)===name)aliases.add(label);
   }
  }
 }
 if(numbers.size>1)return;
 return {number:[...numbers][0],names:[...aliases].slice(0,4)};
}
export function sameSwedishEmployer(result,prior){
 const a=result.swedishIdentity,b=prior.swedishIdentity;
 if(!a||!b||result.domain===prior.domain||result.market!=='Sweden')return false;
 if(a.number&&b.number)return a.number===b.number;
 return a.names.some(name=>b.names.includes(name)&&
  (initials(name)===stem(result.company)||initials(name)===stem(prior.company)||
   (name.split(' ').length>=2&&/ AB$/i.test(result.company)&&/ AB$/i.test(prior.company))));
}
