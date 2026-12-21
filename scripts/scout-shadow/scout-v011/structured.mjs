const tidy=s=>String(s??'').normalize('NFKC').replace(/\s+/gu,' ').trim();
const key=s=>tidy(s).toLowerCase();
const same=(a,b)=>key(a)===key(b);
const headings=l=>{const m=l.match(/^\s{0,3}(#{1,6})\s+(.+?)\s*$/);return m?{level:m[1].length,title:tidy(m[2].replace(/\s+#+$/,''))}:null;};
const validDate=s=>{if(!/^\d{4}-\d{2}-\d{2}$/.test(s))return false;
 const n=Date.parse(s+'T00:00:00Z');return Number.isFinite(n)&&new Date(n).toISOString().slice(0,10)===s;};
function parse(raw,rule){
 const s=tidy(raw);
 if(rule.type==='date')return validDate(s)?{value:s,unit:'date'}:null;
 if(rule.type==='identifier')return /^\d{5,20}$/.test(s)?{value:s,unit:'identifier'}:null;
 if(rule.type!=='money')return null;
 const x=s.match(/^((?:\d{1,3}(?: \d{3})+|\d+))(?:[.,](\d{2}))?\s*(EUR|USD|GBP|€|£)$/iu);
 if(!x)return null;
 const unit=({'€':'EUR','£':'GBP'})[x[3]]??x[3].toUpperCase();
 if(unit!==rule.currency)return null;
 return {value:BigInt(x[1].replace(/ /g,'')).toString()+'.'+(x[2]??'00'),unit};
}
function rowsIn(lines,start,level,fieldLevel){
 const out=[];
 for(let i=start+1;i<lines.length;i++){
  const h=headings(lines[i]);
  if(h&&h.level<fieldLevel)break;
  if(h&&h.level===fieldLevel){
   let j=i+1;while(j<lines.length&&!tidy(lines[j]))j++;
   if(j<lines.length&&!headings(lines[j])&&!lines[j].includes('|')&&tidy(lines[j]).length<=160)out.push({label:h.title,raw:tidy(lines[j]),quote:h.title+'\n'+tidy(lines[j])});
  }
  if(h&&h.level>fieldLevel)break;
  if(!h&&/^\s*\|[^|]+\|[^|]+\|\s*$/.test(lines[i])){
   const [,l,v]=lines[i].split('|');
   if(!/^[\s:-]+$/.test(l)&&tidy(v).length<=160)out.push({label:tidy(l),raw:tidy(v),quote:tidy(lines[i])});
  }
 }
 return out;
}
function subtable(lines,anchor,level,rule){
 const inside=[];
 for(let i=anchor+1;i<lines.length;i++){
  const h=headings(lines[i]);
  if(h&&h.level<=level)break;
  if(h&&same(h.title,rule.sectionTitle))inside.push({i,level:h.level});
 }
 if(inside.length!==1)return [];
 const section=inside[0], matches=[];
 let table=false;
 for(let i=section.i+1;i<lines.length;i++){
  if(headings(lines[i]))break;
  const cells=lines[i].trim().replace(/^\||\|$/g,'').split('|').map(tidy);
  if(cells.length!==3){if(table)break;continue;}
  if(cells.every(x=>/^:?-{3,}:?$/.test(x))){table=true;continue;}
  if(!table||cells[0]!==rule.rowCode||!rule.labels.some(l=>same(l,cells[1])))continue;
  matches.push({label:cells[1],raw:cells[2],quote:tidy(lines[i])});
 }
 return matches;
}
// Opt-in Danish business identifier. Bind the exact named company and the
// labeled number on the very same official line; don't match other 8-digit data.
function officialCvr(lines,url,rule,company){
 const mode=rule.officialLine;
 if(rule.type!=='identifier'||mode?.scheme!=='DK-CVR'||url.protocol!=='https:'||
    url.pathname!==mode.path||!rule.labels.some(l=>same(l,'CVR')))return [];
 const expected=tidy(company);
 if(!expected)return [];
 const companyPattern=expected.replace(/[.*+?^${}()|[]\]/g,'\$&');
 const matcher=new RegExp('^'+companyPattern+'\\s*[–—:·|-]?\\s*CVR(?:[.-]?\\s*(?:nr\\.?))?\\s*[:.]?\\s*([0-9]{8})(?=$|[\\s​|,;.)])','iu');
 const seen=new Set(), results=[];
 for(const raw of lines){
  const quote=tidy(raw).replace(/^[-*+]\s+/,'');
  const match=quote.match(matcher);
  if(!match||seen.has(match[1]))continue;
  seen.add(match[1]);
  results.push({value:match[1],unit:'identifier',label:'CVR',quote:match[0],record:expected,entityId:match[1]});
 }
 return results;
}
export function recordEvidence(page,url,field,scopes,officialCompany){
 if(url.search)return [];
 const host=url.hostname.replace(/^www\./,'');
 const lines=String(page.text??'').slice(0,160000).split(/\r?\n/);
 if(field.structured.officialLine)return officialCompany?officialCvr(lines,url,field.structured,officialCompany):[];
 const matches=scopes.filter(s=>s.host===host&&s.path===url.pathname);
 if(matches.length!==1)return [];
 const s=matches[0];
 const anchors=lines.flatMap((l,i)=>{const h=headings(l);return h&&same(h.title,s.heading)?[{...h,i}]:[];});
 if(anchors.length!==1)return [];
 const {i,level,title}=anchors[0];
 const fieldLevel=s.fieldLevel??4;
 if(!Number.isInteger(fieldLevel)||fieldLevel<=level||fieldLevel>6)return [];
 const rows=rowsIn(lines,i,level,fieldLevel);
 const identities=rows.filter(r=>same(r.label,s.identityLabel)).map(r=>r.raw);
 if(identities.length!==1||identities[0]!==s.identifier||!/^\d{5,20}$/.test(s.identifier))return [];
 const labeled=field.structured.sectionTitle&&field.structured.rowCode?subtable(lines,i,level,field.structured):rows.filter(r=>field.structured.labels.some(l=>same(l,r.label)));
 if(!labeled.length)return [];
 const dateLabel=field.structured.dateLabel;
 const dateRows=dateLabel?rows.filter(r=>same(r.label,dateLabel)):[];
 if(dateLabel&&(dateRows.length!==1||!validDate(dateRows[0].raw)))return [];
 const result=[];
 for(const row of labeled){
  const v=parse(row.raw,field.structured);
  if(!v)return [];
  if(!result.some(x=>x.value===v.value&&x.unit===v.unit))result.push({...v,label:row.label,quote:row.quote,section:field.structured.sectionTitle??title,record:title,entityId:s.identifier,
   ...(dateLabel?{asOf:dateRows[0].raw,dateQuote:dateRows[0].quote}:{})});
 }
 return result;
}
