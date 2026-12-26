import {boundedTaskList} from './company-list-task.js';
import {localRoles} from './scout-local-search.js';
import {norwegianStaffUrl,directoryRoutes,navigationLabel} from './scout-directory.js';
import '../../customer/discovery-engine.js';
import {scoutPublisher} from './scout-primary.js';
import {scoutBillingHold} from './scout-discovery.js';
import {namedCompanyExclusion} from './company-list-named-exclusions.js';

const D=globalThis.LeadIntelDiscovery;
const compact=value=>String(value||'').normalize('NFKC').replace(/\s+/g,' ').trim();
const fold=value=>compact(value).toLowerCase();
const conflict=()=>Object.assign(Error('Reload the reviewed company list before finding buyers.'),{status:409});

// An archived or checkpointed result must retain its original qualification.
// A review object alone could represent an interrupted operation. The list
// owns the market and cutoff, including any explicitly selected lower score.
export function scoutSelectionConfirmed(criteria,result){
 const {assessment,review,reads}=result?.audit||{};
 if(result?.quality?.status!=='reviewed'||!Array.isArray(criteria?.markets)||!criteria.markets.includes(result.market)||
    !Number.isFinite(result.score)||!(result.score>=Number(criteria.minimumScore??0))||
    assessment?.status!=='complete'||assessment.operation!=='analysis'||!Number.isSafeInteger(assessment.id)||
    review?.status!=='complete'||review.operation!=='evidence_review'||!Number.isSafeInteger(review.id)||review.id===assessment.id||
    !Array.isArray(reads)||result.commercialFit?.status!=='supported')return false;
 const published=new Set(reads.filter(r=>scoutEmployerPage(r?.url,result.domain)).map(r=>r.url));
 return [result.identity,result.locationEvidence,result.commercialFit].every(p=>published.has(p?.url)&&
  typeof p.quote==='string'&&p.quote.trim().length>0);
}

// The browser supplies a pointer, never authority to opt in or to skip company review.
// Hydrate at most one result, including lists with separately checkpointed evidence.
export async function scoutHandoff(env,workspaceId,candidate,id){
 if(typeof id!=='string'||!/^[a-z0-9-]{1,100}$/i.test(id)||!candidate.crmId)throw conflict();
 const row=await env.DB.prepare(`
  SELECT l.input_json,l.state_json,e.result_json,e.evidence_id FROM company_lists l
  JOIN crm_companies c ON c.workspace_id=l.workspace_id AND c.id=? AND c.normalized_domain=?
  LEFT JOIN company_list_evidence e ON e.workspace_id=l.workspace_id AND e.list_id=l.id AND e.domain=c.normalized_domain
  WHERE l.workspace_id=? AND l.id=? AND l.status NOT IN ('running','queued')
   AND c.deleted_at IS NULL AND c.lifecycle_status NOT IN ('archived','suppressed')`)
  .bind(candidate.crmId,candidate.domain,workspaceId,id).first();
 if(!row)throw conflict();
 const state=JSON.parse(row.state_json),criteria=JSON.parse(row.input_json);
 const item=state.results?.find(x=>x.domain===candidate.domain);
 const result=item?.evidenceId?(item.evidenceId===row.evidence_id&&JSON.parse(row.result_json)):item;
 if(!state.scoutFirstQueries?.length||boundedTaskList(criteria)||scoutBillingHold(state)||
    !result||result.domain!==candidate.domain||result.company!==candidate.company||result.market!==candidate.market||
    !scoutSelectionConfirmed(criteria,result)||namedCompanyExclusion(result,criteria))throw conflict();
 return id;
}

export const scoutEmployerPage=(url,domain)=>scoutPublisher(url)&&D.canonicalDomain(url)===domain;
const entity=/\b(?:AS|A\/S|ApS|AB|Oy|Oyj|GmbH|AG|B\.?V|N\.?V|Ltd|Limited|Inc|LLC)\b/g;
// Roster headings use plurals and case endings, including when each card
// itself prints the bare current-looking job title. Match full lexical forms
// in the supported markets and English, with Unicode letter boundaries.
const intervalTerms=[
 /retired|former(?:ly)?|previous(?:ly)?|ex[- ]\p{L}+|past|departed|incoming|outgoing|future/u,
 /tidligere|forhenværende|fratrådte?|sluttet|tiltredelse|tiltr[æe]der|tiltr[æe]dende|kommende|(?:av|på)troppende|afgående|pensjonerte?|pensionere(?:t|de)/u,
 /tidigare|före detta|tillträder|tillträdande|avgående|kommande|pensionerade?/u,
 /(?:ehemalig|früher|ausgeschieden|(?:zu)?künftig)\p{L}*/u,
 /(?:voormalig|toekomstig|aankomend)\p{L}*|(?:vorig|oud)e?|gewezen/u,
 /entinen|entis\p{L}*|tuleva\p{L}*|aiempi|aiemm\p{L}*|edellinen|edellis\p{L}*|eläkkeellä|aloittava\p{L}*/u
];
const historic=new RegExp('(?<!\\p{L})(?:'+intervalTerms.map(v=>v.source).join('|')+')(?!\\p{L})','iu');
const employerLabel=/^(?:employer|arbeidsgiver|arbejdsgiver|arbetsgivare|arbeitgeber|werkgever|työnantaja)\s*[:–-]\s*(.+)$/iu;
const legalHeading=/^[\p{L}\d][\p{L}\d '\u2019&+.,/-]{0,135}\s+(?:AS|A\/S|ApS|AB|Oy|Oyj|GmbH|AG|B\.?V|N\.?V|Ltd|Limited|Inc|LLC)\.?$/iu;
// "Features such as: text messaging" ends in the English word "as", not in the Norwegian company form: a US state agency's
// radio page was refused as another employer's for that one line, and both managers printed on it were lost (26 Dec 2026).
const englishMarket=/^(?:united states(?: of america)?|usa?|united kingdom|uk|great britain|ireland|canada|australia|new zealand)$/i;
const wordAs=(text,market)=>/ as$/.test(text)&&(englishMarket.test(market||'')||/(?:^| )(?:[Ss]uch|[Kk]nown|[Ww]ell) as$/.test(text));
const rosterCaption=/^(?:(?:team|staff|employees|management)(?: (?:of|at))?|(?:ansatte|medarbeidere|medarbejdere)(?: i| hos)?|(?:medarbetare|mitarbeiter)(?: på| bei)?|contact|kontakt|yhteystiedot)\s+/iu;
const plainLabel=line=>compact(line.replace(/^(?:#+\s*)+/,'').replace(/\*{1,2}|_{2}/g,'').replace(/!\[[^\]]*\]\([^)]*\)/g,' ').replace(/\[([^\]]{1,240})\]\([^)]*\)/g,'$1'));
const words=x=>' '+fold(x).replace(/[^\p{L}\d]+/gu,' ').trim()+' ';

// Keep the enclosing roster section through subordinate location/role headings.
// Evaluate the source before collapsing linked cards so a duplicate cannot hide
// a conflicting date context. None of these labels replace the original quote.
function inactiveRoster(markdown){
 let depth=1,inactive=0;
 const labels=[];
 for(const line of String(markdown).split(/\r?\n/)){
  const level=line.match(/^\s*(#{1,6})\s+/)?.[1].length;
  if(level){
   depth=level;
   if(level<=inactive)inactive=0;
  }
  const label=plainLabel(line);
  if(!inactive&&(level||label.length<=90&&!/[.!?]$/.test(label))&&historic.test(label))inactive=depth;
  if(inactive)labels.push(label);
 }
 return words(labels.join(' '));
}

const shared=/^(?:info|contact|kontakt|press|post|support|office|sales|reception|jobs|admin|service|general|hr|orders|mail)@/i;

// Attribute a staff card to the publisher, never to the owner of the copyright.
// Only a standalone Swedish footer with the same distinctive domain brand can
// be disregarded. Require an independent full legal heading on that page.
function rosterBody(body,candidate,own){
 if(!/^(?:sweden|sverige)$/i.test(candidate.market||''))return body;
 const lines=body.split(/\r?\n/);
 const labels=lines.map(plainLabel);
 const brand=fold(own).split(' ')[0];
 const domain=fold(candidate.domain).replace(/^www\./,'').split('.')[0];
 const hasHeading=labels.some(x=>fold(x)===fold(own));
 const footer=hasHeading&&/ AB$/i.test(own)&&brand.length>=5&&brand===domain;
 const shortName=!/\b(?:AB|AS|Oy|GmbH|Ltd|Inc|LLC)$/i.test(own)&&
  own.length>=5&&words(own).trim().replace(/ /g,'').normalize('NFD').replace(/\p{M}/gu,'')===domain;
 return lines.map((line,i)=>{
  const label=labels[i];
  if(footer&&i>=lines.length-16){
   const copyright=label.match(/^(?:©|copyright(?: ©)?) (?:\d{4} )?([\p{L}\d-]+) AB(?: \d{4})?\.?$/iu);
   if(copyright&&fold(copyright[1])===brand)return '';
  }
  // An exact title followed by the full employer is not another entity.
  if(hasHeading&&/^(?:vd|ceo|produktionschef|projektledare|verkstadschef|inköpschef) /iu.test(label)&&
    fold(label.slice(label.indexOf(' ')+1))===fold(own))return own;
  if(shortName&&fold(label)===fold(own+' AB'))return own;
  // Publisher explicitly pairs its trading name and registered name.
  // Never apply that equivalence elsewhere, including other legal headings.
  if(shortName&&i>=lines.length-12&&/^© \d{4} \| /u.test(label)){
   const pair=label.slice(9).split(' / ');
   if(pair.length===2&&fold(pair[0])===fold(own)&&/^[\p{L}-]+(?: [\p{L}-]+){1,5} AB$/u.test(pair[1]))return own;
  }
  return line;
 }).join('\n');
}

// Municipality menus on Swedish contact pages can resemble a two-line card.
// A bare label (even title case) needs role or personal card evidence.
const occupation=/grundare|smed|mekaniker|operatör|rådgivare|revisor|konsulent|samordning|snickare|elektriker|montage|assistent|teknolog|läkare|jurist|strateg|koordinator|planerare|förman|chef|ledare|ledning|ansvarig|inköp|sälj|ingenjör|tekniker|montör|specialist|samordnare|direktör|ekonom|ägare|konstruktör|konsult|administrat|arbetsled|svets|beredare|beräkna|controller|manager|officer|director|engineer|president|founder|owner|sales|purchas|buyer|supervisor|foreman|head of|^(?:vd|ceo|cfo|coo|cto|cio|cpo|hr)$/iu;
function buyerPriority(person,candidate){
 const title=fold(person.title);
 const selected=Array.isArray(candidate.buyerRoles)?candidate.buyerRoles:
  /^(germany|deutschland|de)$/i.test(candidate.market)?String(candidate.buyerRoles||'').split(/[;,]/).map(s=>s.trim()).filter(Boolean):[];
 const terms=localRoles(candidate).concat(selected.flatMap(role=>{
  if(/^(germany|deutschland|de)$/i.test(candidate.market)){
   const terms=D.localBuyerRoleAliases(role,candidate.market);
   if(/procure|purchas|einkauf|sourcing/i.test(role))terms.push('Zentraler Einkauf','Einkauf','Einkaufsleitung');
   return terms.concat(terms.filter(t=>/leiter$/i.test(t)).flatMap(t=>[t+'in',t.slice(0,-2)+'ung']));
  }
  const swedish=/^(?:sweden|sverige)$/i.test(candidate.market||'');
  const aliases=D.localBuyerRoleAliases(role,swedish?'Sweden':candidate.market);
  if(swedish&&/workshop manager/i.test(role))aliases.push('Verkstadsansvarig');
  if(swedish&&/procurement|purchas/i.test(role))aliases.push('Inköpare','Strategisk inköpare');
  if(/installation manager/i.test(role))aliases.push('Montagechef','Montageledare','Projekt- & Montageledning');
  if(/head of procurement/i.test(role))aliases.push('Inköpschef','Inköpsansvarig');
  return aliases;
 }));
 if(terms.some(t=>fold(t)===title)&&/^(?:inköp|innkjøp|indkøb|einkauf|inkoop|hankinta|procurement|purchasing)/iu.test(title))return -1;
 if(terms.some(t=>fold(t)===title))return 0;
 if(terms.some(t=>fold(t).length>3&&words(title).includes(words(t))))return 1;
 return 2;
}

// A shared domain is not a legal employer. Conservatively hold a roster when
// the same page also assigns staff to another legal entity. Do not copy that
// roster into a second parser or a model prompt. The read task keeps the original.
// Treat legal names as evidence on this page only. Never merge CRM identities.
const brandKey=s=>fold(s).normalize('NFD').replace(/\p{M}/gu,'').replace(/[^a-z0-9]/g,'');
function directoryEmployer(body,c){
 const name=compact(c.company),labels=body.split(/\r?\n/).map(plainLabel);
 if(name.length<5||legalHeading.test(name))return name;
 const key=brandKey(name);
 if(/^(sweden|sverige|se)$/i.test(c.market)&&key+'.se'===c.domain&&
    labels.some(l=>fold(l)===fold(name))&&labels.some(l=>fold(l).includes('© '+fold(name)+' '))){
  const printed=new Set(labels.map(l=>l.match(/^(.+ i [\p{L}-]+ AB) Box \d+\b/iu)?.[1]).filter(x=>x&&fold(x.split(/ i /i)[0])===fold(name)));
  if(printed.size===1)return [...printed][0];
 }
 if(/^(denmark|danmark|dk)$/i.test(c.market)&&name.length>=6){
  const first=name.split(' ')[0];
  const brand=key+'.dk'===c.domain;
  const trade=first.length>=6&&brandKey(first)+'.dk'===c.domain&&
   fold(labels[0].split('|')[0])==='kontakt '+fold(name)&&labels.some(l=>fold(l)==='om '+fold(name));
  if(brand||trade){
   const printed=[' A/S',' ApS'].map(s=>name+s).filter(s=>labels.some(l=>fold(l)===fold(s)));
   if(printed.length===1)return printed[0];
  }
 }
 return name;
}

// Check visible labels, never a URL parameter, against the employer. Ignore
// only a terminal web design credit, keeping the rest of the line intact.
function employerText(body,own,candidate){
 const originalLines=body.split(/\r?\n/);
 const lines=originalLines.map(l=>l.replace(/\[([^\]\n]{1,250})\]\(https?:\/\/[^\s)]+\)/gi,'$1').replace(/\u200b/g,''));
 const labels=lines.map(plainLabel);
 const explicit=labels.some(l=>fold(l)===fold(own));
 for(let i=0;i<lines.length;i++){
  // Split Norwegian masthead. Both fragments must point to the official
  // homepage and the full legal name must also stand alone elsewhere.
  if(explicit&&i>0&&/^(norway|norge|no)$/i.test(candidate.market)&&
    fold(labels[i-1]+' '+labels[i])===fold(own)&&!legalHeading.test(labels[i-1])&&
    [lines[i-1],lines[i]].every(l=>/^# [^#]+$/.test(l))){
   const links=originalLines.slice(i-1,i+1).map(l=>l.match(/^# \[[^\]]+\]\((https:\/\/[^/?#]+\/)\)$/)?.[1]);
   if(links[0]&&links[0]===links[1]&&scoutEmployerPage(links[0],candidate.domain)){lines[i-1]=own;lines[i]='';}
  }
  if(explicit&&/^(?:copyright|©)\s+(?:©\s+)?\d{4}\b/i.test(labels[i])&&!lines[i].includes('@'))
   lines[i]=lines[i].replace(/\s+[|–—-]\s+(?:website by|webdesign by|utviklet av)\s+[\p{L}\d .'-]{2,65}\s+(?:ApS|AB|AS|A\/S)$/iu,'');
  // The domain in a site-development credit can itself end in "-AS".
  if(explicit&&fold(labels[i]).startsWith(fold(own).replace(/ a\/s$/,'-as.dk')+' er udviklet af ')&&
     /^[a-z0-9-]+-as\.dk er udviklet af [a-z0-9 .-]+\.dk$/i.test(labels[i]))lines[i]='';
  if(explicit&&/^\s*\*\*A\/S nummer:\*\*\s*\d{4,10}\s*$/i.test(lines[i]))lines[i]='';
  if(explicit&&i>0&&/^#{1,6}\s/.test(lines[i-1])&&/^\*\*[^*]+\*\*$/.test(lines[i])&&
     fold(labels[i-1]+' '+labels[i])===fold(own)){
   lines[i-1]=own;lines[i]='';
  }
 }
 return lines.join('\n');
}

// Mixed directories only yield an exact legal heading with its own bounded
// section. No parent-brand fallback, footer grouping, historical or duplicate names.
function branchSection(page,c){
 if(!legalHeading.test(c.company)||!page.markdown||!page.sourceRead||!scoutEmployerPage(page.url,c.domain)||
    !/\/(?:kontakt(?:-oss|-os)?|ansatte|contact|medarbejdere)\/?$/i.test(new URL(page.url).pathname))return;
 const lines=page.markdown.split(/\r?\n/);
 const headers=[];
 for(const [i,l] of lines.entries()){
  const label=plainLabel(l);
  if(historic.test(label)||employerLabel.test(label))return;
  if(/^#{1,3}\s+/.test(l)&&legalHeading.test(label))headers.push({i,label,level:l.match(/^#+/)[0].length});
 }
 const matches=headers.filter(h=>fold(h.label)===fold(c.company));
 if(headers.length<2||matches.length!==1)return;
 const {i,level}=matches[0];
 let end=i+1;
 while(end<lines.length&&!/^#{1,3}\s/.test(lines[end])&&!/^(?:©|copyright)/i.test(plainLabel(lines[end])))end++;
 if(end===i+1||headers.some(h=>h.i<i&&h.level<level&&fold(c.company).startsWith(fold(h.label))))return;
 return {...page,markdown:lines.slice(i,end).join('\n'),links:[]};
}

function inlineStaff(page,c){
 if(!/\/(?:kontakt(?:-os|-oss)?|contact)\/?$/i.test(new URL(page.url).pathname))return page;
 const lines=page.markdown.split(/\r?\n/);
 const inline=/^\*\*([\p{Lu}][\p{L}.’'-]+(?: [\p{Lu}][\p{L}.’'-]+){1,3})(?:\*\*)?\s+[–—-]\s+(VD \/ Projektledning|Montage-Ansvarig|(?:Senior )?Project Manager|Projekt Manager|Supply Chain Manager|Operations Manager|Production Manager)(?:\*\*)?$/iu;
 for(let i=0;i+1<lines.length;i++){
  const m=lines[i].match(inline);
  if(!m||!D.hasFullBuyerName(m[1]))continue;
  const mail=lines[i+1].match(/[\w.+-]+@[\w.-]+\.[a-z]{2,}/ig)||[];
  if(!mail.length||!mail.every(v=>fold(v)===fold(mail[0]))||shared.test(mail[0])||!D.validResearchEmail(mail[0],c.domain))continue;
  lines[i]='#### '+m[1]+'\n'+m[2];
 }
 return {...page,markdown:lines.join('\n')};
}
// Some Danish directories repeat a card in department and company grids.
// Only collapse complete copies under headings, before verifying any fields.
function repeatedCards(page,c){
 if(!/^(?:denmark|danmark|dk)$/i.test(c.market)||!/^\/kontakt(?:-os)?\/?$/i.test(new URL(page.url).pathname))return page;
 const lines=page.markdown.split(/\r?\n/),seen=new Set(),omit=new Set();
 if(lines.some(l=>historic.test(plainLabel(l))))return page;
 for(let i=0;i+3<lines.length;i++){
  const name=lines[i].match(/^#{2,5}\s+([\p{Lu}][\p{L}’-]+(?: [\p{Lu}][\p{L}’-]+){1,3})\s*$/u)?.[1];
  if(!name||!D.hasFullBuyerName(name)||!/(?:projektleder|produktionschef|indkøbschef|værkfører)/iu.test(lines[i+1]))continue;
  const phone=lines[i+2].trim().replace(/%20/g,' ').match(/^\[([+\d ()-]+)\]\(tel:([+\d ()-]+)\)$/);
  const number=v=>v.replace(/\D/g,'').replace(/^45(?=\d{8}$)/,'');
  const mail=lines[i+3].trim().match(/^\[([^\s@]+@[^\s@\]]+)\]\(mailto:\1\)$/i);
  if(!phone||number(phone[1]).length!==8||number(phone[1])!==number(phone[2])||!mail||!D.validResearchEmail(mail[1],c.domain))continue;
  const id=JSON.stringify([name,lines[i+1],number(phone[1]),fold(mail[1])]);
  if(seen.has(id))for(let j=i;j<i+4;j++)omit.add(j);
  seen.add(id);
 }
 return omit.size?{...page,markdown:lines.map((l,i)=>omit.has(i)?'#':l).join('\n')}:page;
}

// Project only the formatting of a bold staff label on published Norwegian
// contact pages, after the employer gate. Keep the saved source untouched.
function staffLayout(page,c){
 if(!/^(?:norway|norge|no)$/i.test(c.market)||!/^\/kontakt(?:-oss)?\/?$/i.test(new URL(page.url).pathname))return page;
 const markdown=page.markdown.replace(/^\*\*(\p{Lu}[\p{L}’-]+(?: \p{Lu}[\p{L}’-]+){1,3}):\*\*[ \t]*(?:\r?\n[ \t]*)?((?:Prosjektleder|Produksjonsleder|Innkjøpssjef|Verksmester)(?:\s*\/\s*[\p{L}-]+)?)\s*$(?=\s*[^\n]*@)/gmu,
  (all,name,role)=>D.hasFullBuyerName(name)?'#### '+name+'\n'+role.trim():all);
 return markdown===page.markdown?page:{...page,markdown};
}

export function scoutPageHold(page,candidate){
 if(!page?.sourceRead||!page.markdown||!scoutEmployerPage(page.url,candidate.domain))return 'unread_or_external';
 const original=String(page.markdown).slice(0,60000);
 const own=directoryEmployer(original,candidate);
 if(!own)return 'unread_or_external';
 const body=rosterBody(employerText(original,own,candidate),candidate,own);
 // A legal suffix in a roster heading is meaningful even in lower case.
 // Avoid interpreting prepositions such as "as" in ordinary prose as companies.
 for(const line of body.split(/\r?\n/)){
  const heading=plainLabel(line);
  const label=heading.match(employerLabel)?.[1];
  if(label&&fold(label)!==fold(own))return 'employer_conflict';
  // A second subsidiary can end with the entire parent name. Compare complete
  // legal labels, preserving A/S and hyphens inside a company's registered name.
  for(const segment of heading.split(/\s+[/-]\s+|[·•|–—:]/u)){
   const text=compact(segment);
   if(legalHeading.test(text)&&!wordAs(text,candidate.market)&&fold(text)!==fold(own)&&fold(text.replace(rosterCaption,''))!==fold(own))return 'employer_conflict';
  }
 }
 // Strip case variants of the same complete legal name only after the
 // heading checks above. A different subsidiary still invalidates the page.
 const literal=own.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
 const others=compact(body).replace(new RegExp('(?<![\\p{L}\\d-])'+literal+'(?![\\p{L}\\d-])','giu'),' ');
 const count=(others.match(entity)||[]).length;
 if(count)return 'employer_conflict';
 return '';
}
// Treat a legal heading as evidence for that employer only. A matching
// postal address can suggest a location, but cannot establish employment.
function directoryStaff(page,c,brand){
 if(page.markdown.length>60000)return [];
 const raw=page.markdown.split(/\r?\n/).map(x=>x.trim()).filter(Boolean);
 const labels=raw.map(plainLabel);
 if(labels.some(l=>historic.test(l)||employerLabel.test(l))||raw.length>2500)return [];
 const related=l=>fold(l).startsWith(brand+' ')&&fold(l)!==fold(c.company)&&legalHeading.test(l)&&/ AS$/i.test(l);
 const headers=raw.flatMap((l,i)=>/^#{1,3} /.test(l)&&related(labels[i])?[fold(labels[i])]:[]);
 const legal=headers.length>=2&&new Set(headers).size===headers.length&&
  labels.slice(0,4).some(l=>fold(l.split(/ [–—|-] /).at(-1))===fold(c.company));
 const places=new Map();
 if(!headers.length){
  for(let i=Math.max(0,raw.length-45);i<raw.length;i++){
   if(!related(labels[i])||raw[i]!==labels[i])continue;
   for(let j=i+1;j<=i+3&&j<labels.length&&!legalHeading.test(labels[j]);j++){
    const city=labels[j].match(/^\d{4} ([\p{L} -]{2,45})$/u)?.[1];
    if(city)places.set(fold(city),places.has(fold(city))?'':labels[i]);
   }
  }
 }
 const requested=Array.isArray(c.buyerRoles)?c.buyerRoles.join(' '):String(c.buyerRoles||'');
 const found=[];
 let employer='',location='';
 for(let i=0;i<raw.length-2;i++){
  const l=raw[i],label=labels[i];
  if(/^#{1,2} /.test(l)||legalHeading.test(label)||/^(?:©|copyright)/i.test(label)){
   employer='';location='';
   if(legal&&/^#{1,2} /.test(l)&&related(label)&&l.replace(/^#+ /,'')===label)employer=label;
   else if(/^## /.test(l)&&places.get(fold(label))){employer=places.get(fold(label));location=label;}
   continue;
  }
  if(!employer)continue;
  if(/^### /.test(l)){
   if(!location||!/^(?:Service|Administrasjon|Prosjekt)$/i.test(label))employer='';
   continue;
  }
  const link=l.match(/^\[[^\]]+\]\((https:\/\/[^?# ]+\/kontaktpersoner\/[\w-]+)\)$/i)?.[1];
  if(location?(!link||!scoutEmployerPage(link,c.domain)):!/^#{4,6} [\p{L} .’'-]+$/u.test(l))continue;
  if(!D.hasFullBuyerName(label)||labels.filter(x=>fold(x)===fold(label)).length!==1)continue;
  const title=labels[i+1];
  if(raw[i+1]!==title||!/^(?:(?:Økonomi-\/)?innkjøps(?:sjef|ansvarlig|leder)|produksjonsleder|verkstedleder(?: service)?|prosjektleder(?: \/ [\p{L} -]{1,40})?)$/iu.test(title))continue;
  const interest=/innkjøp/iu.test(title)?/procure|purchas|buyer|sourcing|innkjøp/iu:
   /prosjekt/iu.test(title)?/project|prosjekt/iu:/verksted/iu.test(title)?/workshop|verksted|verksmester/iu:/production|manufactur|produksjon/iu;
  if(requested&&!interest.test(requested))continue;
  const item={employer,name:label,title,location};
  if(!location){
   const phone=raw[i+2].match(/^\[([+\d ()-]+)\]\(tel:([+\d ()%-]+)\)$/);
   if(phone){
    const value=phone[1],digits=x=>x.replace(/%20/g,'').replace(/\D/g,'').slice(-8);
    const person={name:label,title,publicNameUrl:page.url,publicPhone:value,publicPhoneUrl:page.url,
     publicPhoneEvidence:{sourceRead:true,sourceKind:'official',url:page.url,quote:raw.slice(i,i+3).join('\n')}};
    if(/^(?:47)?\d{8}$/.test(value.replace(/\D/g,''))&&/^(?:47)?\d{8}$/.test(phone[2].replace(/%20/g,'').replace(/\D/g,''))&&digits(value)===digits(phone[2])&&
       labels.filter(x=>digits(x)===digits(value)).length===1&&publishedChannel(person,new Map([[page.url,page]]),'publicPhone'))item.phone=value;
   }
  }
  found.push(item);
  if(found.length===24)break;
 }
 return found;
}

// A mixed directory can guide a human without exporting names, channels
// or employer claims to the buyer pool. Keep the scoped records exclusively in the review callback.
function mixedDirectory(page,c){
 if(!/^(norway|norge|no)$/i.test(c.market)||/[?#]/.test(page.url)||page.url.length>350||
    !(norwegianStaffUrl(page.url)||/^\/kontakt(?:-oss)?\/?$/i.test(new URL(page.url).pathname)))return;
 const lines=page.markdown.slice(0,60000).split(/\r?\n/).map(plainLabel);
 if(lines.some(l=>historic.test(l)))return;
 const brand=fold(c.company).replace(/ as$/,'');
 if(brand.length<4||new Set(lines.filter(l=>legalHeading.test(l)&&fold(l).startsWith(brand+' ')).map(fold)).size<2)return;
 const functions=Object.entries({
  procurement:/^(?:økonomi-\/)?innkjøps(?:ansvarlig|sjef|leder)$/iu,
  operations:/^(?:produksjonsleder|driftsleder|verkstedleder)(?: service)?$/iu,
  projects:/^prosjektleder(?: \/ [\p{L} -]{1,40})?$/iu
 }).filter(([,pattern])=>lines.some((l,i)=>i&&pattern.test(l)&&D.hasFullBuyerName(lines[i-1]))).map(([k])=>k);
 if(functions.length){
  const staff=directoryStaff(page,c,brand);
  return {url:page.url,functions,...(staff.length?{staff}:{})};
 }
}
// Restore only an exact German legal heading split by presentation markup.
// A subsidiary, additional suffix or conflicting legal name stays subject
// to the same whole-page employer checks.
export function germanLegalHeading(page,c){
 if(!page?.sourceRead||page.scoutHold||!page.markdown||!scoutEmployerPage(page.url,c.domain)||
    !/^(?:de|deutschland|germany)$/i.test(c.market)||!/(?: GmbH| AG)$/i.test(c.company))return page;
 const lines=page.markdown.split(/\r?\n/);
 let changed=false;
 for(let i=0;i<lines.length;i++){
  const a=plainLabel(lines[i]),b=plainLabel(lines[i+1]||'');
  const label=a.replace(/^(?:Kontakt (?:zu|mit) |Ansprechpartner (?:bei|der) )/i,'');
  const joined=label.replace(/(\p{L})-\s+(\p{Ll})/gu,'$1$2');
  if([label,joined].some(v=>fold(v)===fold(c.company))&&a!==lines[i]&&!/!\[/.test(lines[i])){
   lines[i]=c.company;changed=true;
  }else if(a&&b&&!legalHeading.test(a)&&!/[!@\[\]]/.test(lines[i]+lines[i+1])&&
   (/^#{1,6} |^\*\*/.test(lines[i])||/^(GmbH|AG)$/i.test(b)||a.endsWith('-'))&&
   [a+' '+b,a.endsWith('-')?a.slice(0,-1)+b:''].some(x=>fold(x)===fold(c.company))){
   lines[i]=c.company;lines[i+1]='';changed=true;
  }
 }
 return changed?{...page,markdown:lines.join('\n')}:page;
}
export function scoutAllowedPage(page,candidate,record,onDirectory){
 page=germanLegalHeading(page,candidate);
 let reason=page.scoutHold||scoutPageHold(page,candidate);
 if(!page.scoutHold&&reason==='employer_conflict'){
  const section=branchSection(page,candidate);
  if(section&&!scoutPageHold(section,candidate)){page=section;reason='';}
 }
 if(reason){
  record?.(reason,page.url);
  if(reason==='employer_conflict'&&!page.scoutHold&&page.sourceRead&&scoutEmployerPage(page.url,candidate.domain)){
   if(onDirectory){
    const route=mixedDirectory(page,candidate);
    if(route)onDirectory(route);
   }
   const links=directoryRoutes(page,url=>scoutEmployerPage(url,candidate.domain));
   // The official reader requires a nonempty body to traverse navigation.
   // URL-only rows are never scoutFirstParty or staff/channel evidence.
   if(links.length)return {url:page.url,sourceRead:false,scoutHold:reason,navigationOnly:true,
    metadata:{sourceURL:page.url},links};
  }
  return {url:page.url,sourceRead:false,scoutHold:reason,metadata:{sourceURL:page.url}};
 }
 // "Title: Full Name — address" on one line is a complete card, but the identity check below wants name and title on
 // lines of their own: a list search read both radio managers of a US state agency and dropped them (25 Dec 2026).
 const cards=D.titleNameAddressLines(page.markdown);
 if(typeof page.markdown==='string'&&cards!==page.markdown)page={...page,markdown:cards};
 return {...inlineStaff(staffLayout(repeatedCards(page,candidate),candidate),candidate),scoutFirstParty:true};
}

// Some contact grids repeat one linked profile in multiple departments
// or layouts. Work from visible labels only. The name and complete job
// title must point to the same public employer URL. Collapse only repeated
// copies with the very same fields. Never rewrite a source or a receipt.
function linkedDirectory(page,domain){
 const body=String(page.markdown);
 if(!body.includes('**](')&&!body.includes('**\\')&&!body.includes('** '))return page;
 const lines=body.replace(/\\[ \t]*\r?\n[ \t]*(?:\\[ \t]*\r?\n[ \t]*)?/g,' · ').split(/\r?\n/).map(x=>x.trim()).filter(Boolean);
 const seen=new Map(),profiles=new Map(),blocked=new Set(),visible=[];
 for(let i=0;i<lines.length;i++){
  const match=lines[i].match(/^\[(?:!\[[^\]]{0,220}\]\(https:\/\/[^\s()]{1,2048}\))?\*\*([^\[\]*]{2,120})\*\*(?:\s+([^\[\]]{1,130}))?\]\((https:\/\/[^\s()]{1,2048})\)$/);
  if(!match){visible.push(lines[i]);continue;}
  const [,label,inline,link]=match,name=fold(label);
  const next=inline?null:lines[i+1]?.match(/^\[([^\[\]]{1,130})\]\((https:\/\/[^\s()]{1,2048})\)$/);
  const role=(inline||next?.[1]||'').replace(/^·\s*/,'').trim();
  if(!role||!D.hasFullBuyerName(label)||historic.test(role)||historic.test(lines[i-1]||'')||
    !scoutEmployerPage(link,domain)||new URL(link).pathname==='/'||(!inline&&next?.[2]!==link)){
   blocked.add(name);visible.push(lines[i]);continue;
  }
  if(!inline)i++;
  const fields=[];
  while(fields.length<3&&/^\[[^\[\]]{1,160}\]\((?:mailto:|tel:)[^()]{1,200}\)$/i.test(lines[i+1]||''))fields.push(lines[++i]);
  const fingerprint=JSON.stringify([label,role,link,fields]);
  if(profiles.has(link)&&profiles.get(link)!==name){
   blocked.add(name);blocked.add(profiles.get(link));
  }
  profiles.set(link,name);
  if(seen.has(name)){
   if(seen.get(name)!==fingerprint)blocked.add(name);
  }else{
   seen.set(name,fingerprint);
   visible.push(label,role,...fields);
  }
  // An unlinked adjacent field or the next card is never part of this one.
  visible.push('#');
 }
 return seen.size||blocked.size?{...page,markdown:visible.join('\n'),blocked}:page;
}

function publishedIdentity(person,candidate,pages){
 const name=fold(person.publicName||person.name),role=fold(person.title);
 // A directory can list a name followed by a phone or email with no role.
 if(/@|(?:^|\s)(?:tlf\.?|tel\.?|mobil|telefon|e-post|epost)\s*:|\d(?:[ ().+-]*\d){6}/iu.test(role))return false;
 if(navigationLabel(name)||navigationLabel(role)||name===role||/^(?:ny säljare|kontaktuppgifter|kontakta oss|ledning|medarbetare)$/u.test(role))return false;
 if(!D.hasFullBuyerName(person.publicName||person.name)||!role||historic.test(role)||fold(person.organization)!==fold(candidate.company)||
    name===fold(candidate.company)||person.identityStatus!=='confirmed'||D.buyerMarketEvidenceStatus(person,candidate)==='review')return false;
 const page=pages.get(person.publicNameUrl);
 if(!page||page.blocked?.has(name))return false;
 // A title supplied by a model cannot be a shortened version of a former,
 // foreign-branch or different title. Require a single complete card.
 const lines=String(page.markdown).split(/\r?\n/).map(x=>fold(x).replace(/^#+\s*/,'').replace(/\*{1,2}|_{2}/g,'')).filter(Boolean);
 if(page.inactive?.includes(words(name)))return false;
 const visible=page.markdown.replace(/!\[[^\]]*\]\([^)]*\)/g,' ').replace(/\]\([^)]*\)/g,']').replace(/https?:\/\/\S+/gi,' ');
 if(!words(visible).includes(words(candidate.company))){
  const short=candidate.company.replace(/ AB$/i,'');
  const labels=visible.split('\n').map(plainLabel);
  if(short===candidate.company||short.length<10||!candidate.domain.endsWith('.se')||
    fold(labels[0])!=='kontakt - '+fold(short)||!labels.some(l=>/^(?:&copy;?|©) \d{4} /i.test(l)&&fold(l).endsWith(' '+fold(short)))||
    !visible.includes('@'+candidate.domain))return false;
 }
 const i=lines.indexOf(name);
 if(i===-1||i!==lines.lastIndexOf(name))return false;
 return !historic.test(lines.slice(Math.max(0,i-1),i+2).join(' '))&&(lines[i+1]===role||lines[i-1]===role);
}

function publishedChannel(person,pages,field){
 const value=person[field];if(!value)return true;
 const proof=person[field+'Evidence'],page=pages.get(person[field+'Url']);
 if(!page||!proof?.sourceRead||proof.sourceKind!=='official'||proof.url!==page.url||proof.url!==person.publicNameUrl)return false;
 const digits=s=>String(s||'').replace(/\D/g,'');
 const email=field==='publicEmail';
 const normalize=email?fold:digits;
 if(email&&(shared.test(value)||!D.validResearchEmail(value,D.canonicalDomain(page.url)))||
    !normalize(value)||!normalize(proof.quote).includes(normalize(value)))return false;
 const text=fold(page.markdown);
 if(!normalize(text).includes(normalize(value)))return false;
 const quote=fold(proof.quote);
 if(!quote.includes(fold(person.publicName||person.name))||!quote.includes(fold(person.title)))return false;
 // Recheck adjacency on the real page, not a model's concatenated excerpt.
 const lines=String(page.markdown).split(/\r?\n/).map(fold).filter(Boolean);
 const name=fold(person.publicName||person.name);
 const hits=lines.flatMap((line,i)=>line.replace(/^#+\s*/,'')===name?[i]:[]);
 if(hits.length!==1)return false;
 const i=hits[0],role=fold(person.title);
 const follows=lines[i+1]?.replace(/^#+\s*/,'')===role;
 if(!follows&&lines[i-1]?.replace(/^#+\s*/,'')!==role)return false;
 const fields=[];
 for(const line of lines.slice(i+(follows?2:1),i+7)){
  if(/^#|\b(?:reception|switchboard|hovednummer|footer)\b/i.test(line))break;
  if(!/[0-9@]/.test(line))break;
  fields.push(line);
 }
 const mailboxes=line=>line.match(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/ig)||[];
 const addresses=line=>[...new Set(mailboxes(line))];
 const numbers=line=>[...new Set((line.match(/\+?\d[\d ().-]{5,23}\d/g)||[]).map(digits))];
 const channel=normalize(value);
 if(email){
  const found=fields.filter(line=>addresses(line).includes(channel));
  if(found.length!==1||addresses(found[0]).length!==1)return false;
 }else{
  const same=n=>n.length>=7&&(n===channel||n.length>channel.length&&n.endsWith(channel)||channel.length>n.length&&channel.endsWith(n));
  const owns=line=>numbers(line).some(same);
  const local=fields.find(owns);
  if(channel.length<7||!local||lines.filter(owns).length!==1)return false;
  // A phone-like string inside an email address, or a link pointing to
  // a different subscriber, is insufficient even when the quote repeats it.
  const printed=local.replace(/\]\([^)]*\)/g,']').replace(/\S+@\S+/g,'');
  if(!numbers(printed).some(n=>n===channel||n.length>channel.length&&n.endsWith(channel))||
   [...local.matchAll(/\]\(tel:([^)]+)\)/g)].some(m=>!same(digits(m[1]))))return false;
 }
 // One visible address and its own mailto link count as one occurrence.
 const visible=text.replace(/\[([^\]]*)\]\(mailto:([^)]+)\)/gi,(all,label,target)=>label===target?label:all);
 if(email&&mailboxes(visible).filter(address=>address===channel).length!==1)return false;
 if(email&&/mailto:/i.test(text)&&text.includes(']('+'mailto:'+fold(value)+')')&&
    [...text.matchAll(/\[([^\]]+@[^\]]+)\]\(mailto:([^)]+)\)/ig)].some(m=>m[2]===fold(value)&&m[1]!==m[2]))return false;
 return true;
}

// Reapply after every slice, including data supplied by search hits, a dossier
// or a directory. Only fresh, same-employer pages can establish these fields.
export function rankScoutStaff(people,candidate,localized=false){
 if((!localized&&!/^(?:sweden|sverige)$/i.test(candidate.market||''))||!candidate.buyerRoles?.length)return people;
 const scores=new Map(people.map(p=>[p,buyerPriority(p,candidate)]));
 return [...people].sort((a,b)=>scores.get(a)-scores.get(b));
}
export function relevantScoutCount(candidate,reads){
 const copy={...candidate,buyerDiscovery:null};
 retainScoutBuyers(copy,reads);
 return new Set(copy.people.filter(p=>buyerPriority(p,candidate)<2).map(p=>fold(p.publicName||p.name))).size;
}
export function retainScoutBuyers(candidate,reads,record){
 const originals=reads.filter(r=>r.scoutFirstParty&&r.sourceRead);
 const pages=new Map(originals.map(r=>[r.url,{...linkedDirectory(D.directoryHeadings(r,candidate.domain),candidate.domain),inactive:inactiveRoster(r.markdown)}]));
 const contacts=candidate.buyerDiscovery?.companyContacts||[];
 // A news article that names a person can replace the staff page as their source. The article holds no card, so the
 // page this company's own contact list has for the same name and title is checked before the person is dropped.
 const onOwnCard=person=>publishedIdentity(person,candidate,pages)?person:contacts
  .filter(c=>fold(c.publicName||c.name)===fold(person.publicName||person.name)&&fold(c.title)===fold(person.title)&&c.publicNameUrl!==person.publicNameUrl)
  .map(c=>({...person,publicNameUrl:c.publicNameUrl})).find(p=>publishedIdentity(p,candidate,pages));
 const checked=people=>(people||[]).flatMap(found=>{
  const person=onOwnCard(found)||found;
  if(!publishedIdentity(person,candidate,pages)){record?.('role_or_employer_unconfirmed',person.publicNameUrl);return [];}
  const copy={...person};
  for(const key of ['waterfallEmail','gmailMatches','gmailCandidates','patternFindings','hunterChecks','hunterFound','publicLinkedinUrl','linkedin_url','linkedinConfirmedUrl','linkedinConfirmedAt','email','phone','directPhone','workEmail','mobile'])delete copy[key];
  // Research outcomes are distinct from a work channel. Keep actually
  // published Gmail possibilities explicitly unconfirmed. Never turn a
  // guess, an index excerpt or a conflicting card into a listed address.
  if(Array.isArray(person.gmailMatches)){
   const retained=D.gmailResearchMatches(copy,candidate,originals).flatMap(match=>{
    const prior=person.gmailMatches.find(p=>p?.sourceRead===true&&p.status==='unconfirmed'&&p.companyDomain===candidate.domain&&
     p.url===match.url&&p.email===match.email&&match.status==='unconfirmed');
    return prior?[{...match,checkedAt:prior.checkedAt||pages.get(match.url)?.extractedAt}]:[];
   });
   if(retained.length)copy.gmailMatches=retained;
  }
  for(const field of ['publicEmail','publicPhone']){
   if(!publishedChannel(copy,pages,field)){
    record?.('work_contact_unconfirmed',copy[field+'Url']);
    for(const key of Object.keys(copy))if(key.startsWith(field))delete copy[key];
    delete copy.publishedStaffCard;
    delete copy.contactData;delete copy.contactVerification;
   }
  }
  if(copy.publicEmail&&Array.isArray(person.patternFindings)){
   const verified=person.patternFindings.filter(p=>p?.email===copy.publicEmail&&p.url===copy.publicEmailUrl);
   if(verified.length)copy.patternFindings=verified.slice(0,1);
  }
  // A raw card can contain a shared footer address even if the primary
  // matcher abstained. Keep it in the source receipt and company inventory
  // only. Reopening the pool must never turn it into a person's address.
  const card=copy.publishedStaffCard;
  if(card&&(card.email&&fold(card.email)!==fold(copy.publicEmail)||
    card.phone&&String(card.phone).replace(/\D/g,'')!==String(copy.publicPhone||'').replace(/\D/g,''))){
   record?.('work_contact_unconfirmed',card.url);delete copy.publishedStaffCard;
  }
  // Preserve unfamiliar occupations on a verified personal card. Unsupported
  // adjacent labels in long navigation menus have no such attribution.
  if(/^(?:sweden|sverige)$/i.test(candidate.market||'')&&!occupation.test(fold(copy.title))&&!copy.publicEmail&&!copy.publicPhone&&buyerPriority(copy,candidate)>0){
   record?.('role_or_employer_unconfirmed',copy.publicNameUrl);return [];
  }
  return [copy];
 });
 candidate.people=rankScoutStaff(checked(candidate.people),candidate);
 const discovery=candidate.buyerDiscovery;
 if(!discovery)return;
 for(const key of ['pool','companyContacts'])if(Array.isArray(discovery[key]))discovery[key]=checked(discovery[key]);
 // The source inventory has no identity status or personal fields. Rejoin
 // only records already verified above, by full name, role and original URL.
 if(Array.isArray(discovery.officialStaffRoster)){
  const verified=[...candidate.people,...(discovery.pool||[]),...(discovery.companyContacts||[])];
  discovery.officialStaffRoster=D.normalizeOfficialStaffRoster(discovery.officialStaffRoster,candidate.domain)
   .filter(row=>verified.some(p=>p.publicNameUrl===row.url&&fold(p.publicName||p.name)===fold(row.name)&&fold(p.title)===fold(row.title)));
 }
}
