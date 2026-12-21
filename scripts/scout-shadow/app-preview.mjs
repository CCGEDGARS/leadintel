import {investigate} from './scout-v011/pilot.mjs';
import {prepareFitCandidate} from './scout-v011/fit-bridge.mjs';

// Pilot-only fields; these are not LeadIntel's project or buy-fit rules.
const rules={
 en:[['manufactures'],['fabricates']],
 da:[['fremstiller','stålkonstruktioner']],
 nb:[['produserer','stålkonstruksjoner']],
 sv:[['tillverkar','stålkonstruktioner']],
 nl:[['produceren','eigen fabriek'],['fabriceren','eigen fabriek'],['maakt','eigen fabriek']],
 de:[['fertigen','Chargenbehandlungsanlagen'],['fertigt','Abwasserbehandlungsanlagen'],['fertigen','Edelstahlbehälter'],['fertigen','Behälter','Edelstahl']]
};
export async function compare(row,scanner){
 const candidate=scanner.fitCandidate(row);
 if(!candidate)return {quotes:[]};
 const tld=candidate.domain.split('.').at(-1);
 const pages=new Map(candidate.evidence.slice(0,4).flatMap(p=>{
  const url=new URL(p.url);return url.protocol==='https:'&&p.sourceRead===true?[[url.href,{...p,url:url.href}]]:[];
 }));
 if(!pages.size)return {quotes:[]};
 const german=[...pages.values()].some(p=>/\bWir fertigen\b/iu.test(p.text)&&/\b(?:Edelstahlbehälter|Behälter|Abwasserbehandlungsanlagen)\b/u.test(p.text));
 const locale=({dk:'da',no:'nb',se:'sv',nl:'nl',de:'de'})[tld]||(german?'de':'en');
 const fields=rules[locale].map((terms,i)=>({id:'fabrication_'+i,concept:({de:'local_fabrication_statement',nl:'local_fabrication_statement',nb:'steel_fabrication',sv:'steel_fabrication'})[locale],terms,
  rejectTerms:({da:['samarbejdspartner','sourcing'],de:['Zulieferer','über Partner'],nl:['dealer','bij de fabrikant'],en:['partner','outsourced']})[locale]||[]
 }));
 const result=await investigate({company:{name:candidate.company,domain:candidate.domain},locale,fields,
  seedUrls:[...pages.keys()],maxSearches:0,maxNavigationReads:0,maxReads:4},
 {discover:async()=>[],read:async url=>pages.get(url)});
 const fit=prepareFitCandidate({row,pages:[...pages.values()],scout:result},scanner);
 const seen=new Set(), sources=fit.receipts.filter(r=>!seen.has(r.quote)&&seen.add(r.quote)).slice(0,2);
 return {quotes:sources.map(x=>x.quote),urls:sources.map(x=>x.url)};
}
if(typeof window!=='undefined'){
 window.LeadIntelScoutPreview=Object.freeze({compare});
 window.LeadIntelWebsiteScanUI?.refresh?.();
}
