// Narrow Norwegian first-party fabrication claim. Does not establish
// outsourcing status, location of every operation or buyer intent.
const structure=/^stålkonstruksjoner$/iu;
const productionWord=/^(?:produserer|produksjon|fabrikerer|fabrikasjon|prefabrikkerer|prefabrikasjon)$/iu;
const speaker=/^vi\s+(?:produserer|fabrikerer|prefabrikkerer|tilbyr\s+(?:produksjon|fabrikasjon|prefabrikasjon))\b|^(?:(?:på|i)\s+(?:vår(?:t|e)?|eget|egen|egne)\b[^.!?]{0,95}\s+)(?:produserer|fabrikerer|prefabrikkerer)\s+vi\b/iu;
const disallowed=/\b(?:ikke|aldri|vurderer|planlegger|tidligere|underleverandør\p{L}*|samarbeidspartner\p{L}*|outsourc\p{L}*|ekstern\p{L}*)\b/iu;
const foreignHeading=/kunde(?:case|prosjekt|historie|uttalelse)|testimonial|case stud|^referanse|^prosjekter\b|leverandørs?ertif/iu;
const normalizeBrand = s => s.toLowerCase().replace(/\bas\b/gu,'').replaceAll('ø','o').replaceAll('æ','ae').normalize('NFKD').replace(/\p{M}/gu,'').replace(/[^a-z0-9]/g,'');
export function norwegianProduction(page,url,field,company,{has,fold,splitText,caution,rejects}){
 const host=url.hostname.replace(/^www\./,'');
 if(!/^[a-z0-9-]+\.no$/i.test(host)||url.protocol!=='https:'||url.search||
   !field.terms.some(t=>structure.test(fold(t)))||!field.terms.some(t=>productionWord.test(fold(t))))return null;
 if(typeof page.title!=='string'||page.title.length>200)return null;
 if(!has(page.title,company)&&!(has(page.title,host)&&normalizeBrand(company)===normalizeBrand(host.slice(0,-3))))return null;
 const headings=[];
 for(const line of page.text.slice(0,100000).split(/\r?\n/)){
  const head=line.match(/^\s{0,3}(#{1,6})\s+(.*)$/u);
  if(head){
   while(headings.length&&headings.at(-1).level>=head[1].length)headings.pop();
   headings.push({level:head[1].length,foreign:foreignHeading.test(head[2])});continue;
  }
  if(headings.some(x=>x.foreign)||!/^\s*(?:[-*+]\s+)?\p{Lu}/u.test(line))continue;
  for(const quote of splitText(line.replace(/^\s*[-*+]\s+/,''))){
   if(quote.length>220||caution(quote)||rejects(quote,field)||disallowed.test(quote)||/["“”„«»]/u.test(quote))continue;
   if(speaker.test(quote)&&field.terms.every(t=>has(quote,t)))return {quote,basis:'first_party_production_statement',method:'norwegian_owned_production'};
  }
 }
 return null;
}
