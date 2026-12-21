// Standalone deterministic gate, for the post-identity Companies acceptance
// seam. A no-match result is not approval; normal profile and model checks
// still apply. Never apply a named rule to a company mentioned in its sources.
const normalize=value=>String(value??'').normalize('NFKC').trim().replace(/\s+/gu,' ');
const legal=/(?:\s|^)(a\s*\/\s*s|aps|i\s*\/\s*s|k\s*\/\s*s|p\s*\/\s*s|ivs|asa|ab|oy|gmbh|ltd|llc|inc)\.?$/iu;
const normalizeName=value=>normalize(value).replace(/[‐‑‒–—−]/gu,'-').toLowerCase();
function legalName(value){
 const normalized=normalizeName(value),suffix=normalized.match(legal);
 return {name:suffix?normalized.slice(0,suffix.index).trim():normalized,form:suffix?.[1].replace(/\s/gu,'')||''};
}
function host(value,{rule=false}={}){
 const input=normalize(value);
 if(!input||/[\s@\\*]/u.test(input)||rule&&!/^(?:https?:\/\/)?[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)+\/?$/iu.test(input))return '';
 try{
  const u=new URL(/^https?:\/\//i.test(input)?input:'https://'+input);
  if(!['http:','https:'].includes(u.protocol)||u.username||u.password||u.port||rule&&(u.pathname!=='/'||u.search||u.hash))return '';
  const domain=u.hostname.replace(/^www\./i,'');
  return /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z][a-z0-9-]*$/i.test(domain)?domain:'';
 }catch{return '';}
}
function candidateHost(value){
 const domain=host(value.domain),website=host(value.website);
 if(value.domain&&!domain||value.website&&!website||domain&&website&&domain!==website)return '';
 return domain||website;
}
function standaloneLegalName(input){
 const {name,form}=legalName(input);
 if(!form||!name||name.length<3||!/^[\p{Lu}\p{N}]/u.test(input))return false;
 // Legal suffixes in prose are not necessarily commands. Treat standalone
 // titles as names, but never turn generic categories/conditions into aliases.
 return !/\b(?:and|or|except|unless|with|without|must|supply|suppliers?|partner|from|working|private consumers|companies with|no longer|previously|exclude|avoid)\b|[!?:;@/?]/iu.test(input.slice(0,input.match(legal)?.index));
}
export function namedCompanyExclusion(candidate={},criteria={}){
 const name=normalize(candidate.company),site=candidateHost(candidate);
 if(!name||!site)return null;
 const source=criteria.profile?.exclusions;
 if(typeof source!=='string')return null;
 for(const chunk of source.slice(0,6000).split(/[;\r\n]+|\.(?=\s+\p{Lu})/u)){
  const rule=normalize(chunk).replace(/^(?:[-•]|\d+\.)\s*/u,'');
  if(!rule||rule.length>180)continue;
  const clause=normalize(rule.replace(/^(?:exclude|excluding|avoid)\s+(?!(?:all|any)\b)/iu,'')).replace(/\.$/u,'');
  const excludedHost=host(clause,{rule:true});
  if(excludedHost&&excludedHost===site)return {kind:'domain',rule};
  const explicit=clause.match(/^(?:company|company name)\s*:\s*(.+)$/iu);
  if(explicit&&normalizeName(explicit[1])===normalizeName(name))return {kind:'exact_name',rule};
  if(!standaloneLegalName(clause))continue;
  const excluded=legalName(clause),actual=legalName(name);
  if(excluded.name===actual.name&&(!actual.form||actual.form===excluded.form))return {kind:'legal_name',rule};
 }
 return null;
}
