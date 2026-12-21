import {scoutEmployerPage} from './scout-buyer-evidence.js';

// Department mailboxes are review-only. Never pass these rows through
// identity discovery, contact enrichment, scoring or delivery.
export function purchasingDesks(candidate,pages,offers){
 if(!/^(germany|deutschland|de)$/i.test(candidate.market)||!/procure|purchas|einkauf|buyer|sourcing/i.test(String(candidate.buyerRoles)))return [];
 const found=new Map(),conflicts=new Set();
 for(const page of pages){
  if(!page.scoutFirstParty||!page.sourceRead||page.scoutHold||page.navigationOnly||!scoutEmployerPage(page.url,candidate.domain)||
     !/\/(?:einkauf|beschaffung|procurement|purchasing)\/?$/i.test(page.url)||/[?#]/.test(page.url))continue;
  const lines=page.markdown.split(/\r?\n/).map(x=>x.trim()).filter(Boolean);
  if(!page.markdown.toLowerCase().includes(candidate.company.toLowerCase()))continue;
  // Ignore unrelated archive navigation. A historic ancestor still blocks the entire subsection.
  const headings=[];
  let section=false;
  for(let i=0;i<lines.length;i++){
   const line=lines[i];
   const level=line.match(/^#{1,6}(?= )/)?.[0].length;
   if(level){
    headings.length=level-1;headings.push(line);
    section=!headings.some(h=>/ehemalig|früher|ausgeschieden|stellenangebot|archiv|former|historisch|zukünftig|künftig|kommend|unbesetzt|vakanz/i.test(h))&&/^#{1,6} (?:Ihre? )?(?:Ansprechpersonen|Ansprechpartner|Kontaktpersonen) im Einkauf$/i.test(line);
   }
   if(!section)continue;
   const desk=line.match(/^\*\*(Zentraler Einkauf|Direktion [\p{L} -]{2,52})\*\*$/u)?.[1];
   if(!desk)continue;
   const name=lines[i+1]||'';
   if(!/^\p{Lu}[\p{Ll}’'-]+(?:[ -]\p{Lu}[\p{Ll}’'-]+){1,3}$/u.test(name)||!globalThis.LeadIntelDiscovery.hasFullBuyerName(name)||
      /team|leitung|service|einkauf|abteilung|direktion|zentrale|kontakt|standort|verwaltung|personal|ehemalig|früher/i.test(name))continue;
   const block=lines.slice(i+2,i+4);
   const raw=block[0]?.includes('@')?block[0]:/^(?:\[)?\+49[\d ()/-]+(?:\]\(tel:[+\d ()-]+\))?$/.test(block[0])?block[1]:'';
   const mail=raw?.match(/^\[([^\]]+)\]\(mailto:([^)]+)\)$/i);
   if(mail&&mail[1].toLowerCase()!==mail[2].toLowerCase())continue;
   const email=(mail?.[1]||raw||'').toLowerCase();
   if(!/^(?:einkauf|beschaffung|procurement)(?:-[a-z0-9-]{1,28})?@/.test(email)||email.split('@').length!==2||email.split('@')[1]!==candidate.domain)continue;
   const key=desk.toLowerCase();
   if(found.has(key)&&(found.get(key).email!==email||found.get(key).name!==name))conflicts.add(key);
   else found.set(key,{desk,name,email,url:page.url});
  }
 }
 // Rank only against the seller's offer. No title or authority is inferred.
 const topics=[
  [/structural steel|stahlbau|metalwork|fabrication|welding|schweiß/i,/stahlbau|metallbau/i],
  [/workforce|staffing|personal|labou?r/i,/personal|zeitarbeit|montage/i],
  [/infrastructure|civil engineering|tiefbau/i,/infrastruktur|tiefbau/i],
  [/building services|hvac|haustechnik/i,/haustechnik|gebäudetechnik|tga/i]
 ];
 const priority=r=>topics.some(([want,desk])=>want.test(String(offers||''))&&desk.test(r.desk))?2:Number(/^Zentraler Einkauf$/i.test(r.desk));
 return [...found].filter(([key])=>!conflicts.has(key)).map(([,row])=>row).sort((a,b)=>priority(b)-priority(a)).slice(0,24);
}
