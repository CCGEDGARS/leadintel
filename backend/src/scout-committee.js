import '../../customer/discovery-engine.js';
import {scoutRestrictedText} from './scout-primary.js';
import {scoutEmployerPage} from './scout-buyer-evidence.js';
const D=globalThis.LeadIntelDiscovery;
const clean=s=>String(s||'').replace(/\[([^\]]+)\]\([^)]+\)/g,'$1').replace(/^#+\s*|\*\*/g,'').replace(/\s+/gu,' ').trim();
const fold=s=>clean(s).normalize('NFC').toLowerCase();
const target=/^(?:geschäftsführer(?:in)?|geschäftsführung|inhaber(?:in)?|geschäftsführende[r]? gesellschafter(?:in)?|managing director|owner[ -]manager|CEO|technische[r]? leit(?:er(?:in)?|ung)|betriebsleit(?:er(?:in)?|ung)|bauleit(?:er(?:in)?|ung)|technical director|operations manager|construction manager)$/iu;
const conflict=/\b(?:ehemalig\w*|früher\w*|vormals|former|vacant|ausgeschieden|stellvertret\w*|gesucht|abgelöst|retired)\b/iu;
export function committeeRows(c,page){
 if(!page?.sourceRead||page.scoutHold||!scoutEmployerPage(page.url,c.domain)||!page.markdown||scoutRestrictedText(page.markdown))return [];
 const lines=page.markdown.slice(0,60000).split(/\r?\n/).map(clean).filter(Boolean);
 const legal=imprint(page.url,c);
 const exact=l=>fold(l.replace(/^(?:Kontakt (?:zu|mit)|Anbieter|Ihre Ansprechpartner bei der|Your personal contact to) /i,''))===fold(c.company);
 const ownPattern=new RegExp(c.company.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'),'ig');
 const anchored=lines.map((l,i)=>exact(l)||exact(l+' '+(lines[i+1]||'')));
 if(!anchored.some(Boolean))return [];
 let begin=-1;
 const scoped=i=>{
  if(anchored[i])begin=i;
  if(begin<0||i-begin>18)return false;
  const block=lines.slice(begin,i+1).join(' ');
  if(conflict.test(lines.slice(Math.max(0,begin-2),begin).join(' ')))return false;
  return !conflict.test(block)&&!/(?:^|\s)(?:GmbH|AG|KG|UG|Ltd|Inc|GbR)\b/u.test(block.replace(/Registergericht: AG \p{L}+/gu,'').replace(ownPattern,''));
 };
 const output=[];
 for(let i=0;i<lines.length;i++){
  if(!scoped(i))continue;
  const pair=lines[i].match(/^(.+), (Geschäftsführer(?:in)?)$/iu);
  if(pair&&D.scoutCommitteeName(pair[1]))output.push({name:pair[1],title:pair[2],url:page.url});
  const management=legal&&lines[i].match(/^(?:(?:Vertretungsberechtigte|Vertreten durch (?:die|den)) )?(GF|Geschäftsführer(?:in)?|Inhaber(?:in)?)(?::\s*| |$)(.*)$/iu);
  if(management){
   const value=management[2]||lines[i+1]||'';
   const list=value.split(/,\s+| und /iu).map(n=>n.replace(/^(?:Dipl\.-Ing\.|Dr\.|Prof\.)\s+/u,''));
   // The next line is part of the list only under an explicit plural label
   // and before a contact delimiter. Never collect arbitrary adjacent names.
   if(/^Vertreten durch die Geschäftsführer\s/iu.test(lines[i])&&management[2]&&
      D.scoutCommitteeName(lines[i+1])&&/^(Kontakt|Telefon|Tel\.?|E-Mail)\b/i.test(lines[i+2]||''))list.push(lines[i+1]);
   if(list.length<=6&&list.every(n=>D.scoutCommitteeName(n))){
    for(const name of list)output.push({name,title:management[1].toUpperCase()==='GF'?'Geschäftsführer':management[1],url:page.url});
   }
   continue;
  }
  const title=lines[i].replace(/:$/,'');
  if(!target.test(title)||conflict.test(lines.slice(Math.max(0,i-3),i+2).join(' ')))continue;
  const names=(legal?[lines[i+1]]:[lines[i-1],lines[i+1]]).map(n=>n?.replace(/^(?:Dipl\.-Ing\.|Dr\.|Prof\.)\s+/u,'')).filter(n=>D.scoutCommitteeName(n));
  if(names.length===1)output.push({name:names[0],title,url:page.url});
 }
 return D.scoutCommitteeRows(output,c.domain);
}
const imprint=(url,c)=>{
 try{
  const u=new URL(url);
  return u.protocol==='https:'&&!u.port&&!u.search&&!u.hash&&!u.username&&!u.password&&
   scoutEmployerPage(u.href,c.domain)&&/^\/(?:de\/|en\/)?(?:impressum|imprint|legal-notice)(?:\.(?:php|html?))?\/?$/i.test(u.pathname);
 }catch{return false}
};
// On a mixed site, a standalone heading must explicitly bind this exact
// employer to a complete name and role. No footer or general roster inference.
export function scopedCard(c,page){
 if(!page?.sourceRead||!page.markdown||!scoutEmployerPage(page.url,c.domain)||scoutRestrictedText(page.markdown))return [];
 const lines=page.markdown.split(/\r?\n/).map(clean).filter(Boolean);
 const start=lines.findIndex(l=>/^(?:Ihre Ansprechpartner bei der|Your personal contact to) /i.test(l)&&
   fold(l.replace(/^(?:Ihre Ansprechpartner bei der|Your personal contact to) /i,''))===fold(c.company));
 if(start<0||!D.scoutCommitteeName(lines[start+1])||!target.test(lines[start+2]||'')||
    conflict.test(lines.slice(Math.max(0,start-3),start+4).join(' ')))return [];
 return D.scoutCommitteeRows([{name:lines[start+1],title:lines[start+2],url:page.url}],c.domain);
}

export async function expandCommittee(c,{evidence,cards=[],task,guard,signal,interrupt,fetchPage,report=()=>{}}){
 const found=D.scoutCommitteeRows([...cards,...evidence.filter(p=>p.scoutFirstParty).flatMap(p=>committeeRows(c,p))],c.domain);
 if(evidence.some(p=>p.scoutHold==='publisher_refused'))return [];
 if(found.length){report('routes');return found;}
 let url=evidence.filter(p=>p.scoutFirstParty||p.navigationOnly).flatMap(p=>p.links||[]).map(l=>l.url||l).find(u=>imprint(u,c));
 if(!url){
  const home=evidence.find(p=>(p.scoutFirstParty||p.navigationOnly||p.scoutHold==='employer_conflict')&&scoutEmployerPage(p.url,c.domain)&&new URL(p.url).pathname==='/');
  if(home)url=new URL('/impressum',home.url).href;
 }
 if(!url||!imprint(url,c)){report('unavailable');return [];}
 try{
  const result=await task('search','Free public index | Committee | '+url,async()=>{
   await guard();
   const {data}=await fetchPage(url,{signal:AbortSignal.any([signal,AbortSignal.timeout(3500)]),allowRedirect:u=>imprint(u,c)});
   await guard();
   const final=data?.metadata?.sourceURL;
   if(!imprint(final,c)||(data.url&&!imprint(data.url,c))||Number(data.metadata.statusCode||200)!==200||!data.markdown||scoutRestrictedText(data.markdown))return {status:'unavailable',committee:[]};
   const committee=committeeRows(c,{url:final,markdown:data.markdown,sourceRead:true});
   return {status:committee.length?'found':'empty',committee};
  });
  report(result.status==='found'?'routes':result.status);
  return D.scoutCommitteeRows(result.committee,c.domain);
 }catch(error){if(interrupt(error)||signal.aborted||error.code==='UNCERTAIN_DISPATCH')throw error;report('unavailable');return []}
}
