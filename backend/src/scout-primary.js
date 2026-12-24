// Name-blind discovery. Only reviewed vocabulary crosses the search boundary.
// Neither free text nor reference names, seller domains or exclusions become seeds.
const packs=new Map([
 ['Denmark',{suffix:'.dk',country:'Danmark',
  build:'totalentreprenør erhvervsbyggeri stålhaller referencer',
  steelHall:'stålhal halbyggeri lagerhal totalentreprise',
  workshop:'stålentreprenør eget værksted stålkonstruktioner montage kapacitet',
  equipment:'producent produktionsudstyr specialmaskiner referencer',plant:'produktionsvirksomhed automatisering produktionslinjer',
  coldStorageBuyer:'dansk fryselager kølehus egne faciliteter frostlager operatør',
  foodConveyorMaker:'danske producenter specialbyggede transportører transportanlæg fødevareindustrien egen produktion'}],
 ['Norway',{suffix:'.no',country:'Norge',
  build:'totalentreprenør næringsbygg stålhaller referanser',
  workshop:'stålentreprenør eget verksted stålkonstruksjoner montasje kapasitet',
  equipment:'produsent produksjonsutstyr spesialmaskiner referanser',plant:'produksjonsbedrift automatisering produksjonslinjer',
  food:'næringsmiddelprodusent matproduksjon fabrikk produksjonslinjer',
  fishPlantBuyer:'norsk fiskeforedling fabrikk filetering pakking landanlegg',
  waterEquipmentMaker:'norske produsenter vannbehandlingsutstyr filtreringsanlegg egen produksjon industri'}],
 ['Sweden',{suffix:'.se',country:'Sverige',
  steelHall:'stålstommar industrihallar hallbyggare totalentreprenad',
  installation:'industrimontage svetsentreprenad underentreprenör industriservice',
  contractProduction:'mekanisk verkstad legotillverkning kontraktstillverkning maskintillverkare',
  build:'totalentreprenör industribyggnader stålhallar referenser',
  workshop:'stålentreprenör egen verkstad stålkonstruktioner montage kapacitet',
  equipment:'tillverkare produktionsutrustning specialmaskiner referenser',plant:'tillverkningsföretag automation produktionslinjer'}],
 ['Germany',{suffix:'.de',country:'Deutschland',
  windowFactory:'Fensterhersteller eigene Fertigung Fensterproduktion Werk',
  steelFactory:'Stahlbau eigene Fertigung Montage Stahlkonstruktionen Industriehallen'}],
 ['Netherlands',{suffix:'.nl',country:'Nederland',
  packagingFactory:'fabrikant industriële verpakkingen eigen productie fabriek'}],
 ['Finland',{suffix:'.fi',country:'Suomi',
  equipmentFactory:'teollisuuslaitteiden valmistaja oma tuotanto tehdas konepaja'}]
]);

const briefText=value=>String(value||'').normalize('NFKC').replace(/[\u00ad\u200b]/gu,'').replace(/[\u2010-\u2015]/gu,'-');

// Only explicit role-and-operation pairs use the niche vocabulary. A vendor
// mentioning its customer or a buyer mentioning its machinery is not a maker.
const maker=/(?:manufactur(?:ers?|es?|ing)|producers?|produc(?:e|es|ing)|makers?|fabricators?|in[- ]house (?:manufacturing|production|fabrication)|own (?:production|fabrication|plant|factory))/iu;
const intermediary=/(?:installers?|partners?|dealers?|distributors?|resellers?|importers?|brokers?|external (?:suppliers?|production))/iu;
const transfer=[
 ['Germany','windowFactory',new RegExp(maker.source+'|hersteller|eigene[rmns]? (?:fertigung|produktion)|produzier|herstell','iu'),
  /windows?|fenster(?:bau|hersteller|werk|fertigung|produktion)?/iu,new RegExp(intermediary.source+'|händler|montagebetrieb|vertriebspartner','iu')],
 ['Germany','steelFactory',new RegExp(maker.source+'|eigene[rmns]? (?:fertigung|produktion)|fertig(?:t|en)','iu'),
  /structural[- ]steel|steel (?:structures?|frames?)|stahl(?:bau|konstruktion)/iu,intermediary],
 ['Netherlands','packagingFactory',new RegExp(maker.source+'|fabrikant|producent|eigen (?:productie|fabriek)|produceren','iu'),
  /(?:industr(?:ial|iële)|heavy[- ]duty)[- ](?:packag(?:e|ing)|verpakking)|verpakkingen voor de industrie/iu,new RegExp(intermediary.source+'|distributeur|groothandel|importeur','iu')],
 ['Finland','equipmentFactory',new RegExp(maker.source+'|valmistaj|valmista(?:a|mme)|oma tuotanto|omalla tehtaalla','iu'),
  /industrial[- ](?:equipment|machinery|machines?)|teollisuus(?:laite|laitt|kone)|tuotantolaitte/iu,new RegExp(intermediary.source+'|maahantuo|jälleenmyy','iu')],
 ['Denmark','coldStorageBuyer',/cold[- ]stor(?:e|age)\s+operators?|fryselageroperatør|operatør[^.;]{0,30}(?:kølehus|fryselager)/iu,
  /own facilities|operat(?:e|es|ing)\s+[^.;]{0,35}(?:facilit|warehouse)|egne (?:faciliteter|fryselagre|kølehuse)/iu,
  /installers?|brokers?|leverandør|installatør/iu],
 ['Denmark','foodConveyorMaker',/manufactur(?:ers? of|e[sd]?|ing)|producers? of|produc(?:e|es|ing)|producent|fremstiller|producerer/iu,
  /(?:conveyors?|transportører?|transportanlæg)[^.;]{0,100}(?:food|fødevare)/iu,
  /distributors?|resellers?|forhandl|importør/iu],
 ['Norway','fishPlantBuyer',/fish processors?|fiskeforedl|lakseforedl/iu,
  /(?:onshore|landanlegg|landbasert)[^.;]{0,75}(?:filleting|packaging|filetering|pakking)|(?:filetering|pakking)[^.;]{0,75}(?:anlegg|fabrikk)/iu,
  /machine builders?|equipment (?:supplier|manufacturer)|maskinbygg|utstyrsleverandør|brokers?/iu],
 ['Norway','waterEquipmentMaker',/manufactur(?:ers? of|e[sd]?|ing)|producers? of|produc(?:e|es|ing)|produsent|produserer|tilvirk/iu,
  /freshwater[- ]treatment equipment|filtration skids?|vannbehandlingsutstyr|filtreringsanlegg/iu,
  /(?:water|plant) operators?|municipal|vannverk|rådgiver|distributors?|resellers?|leverandør av importert/iu]
];
function transferIntent(text,market){
 for(const [country,topic,role,operation,wrongRole] of transfer){
  if(country!==market||!operation.test(text))continue;
  const index=text.search(role),other=text.search(wrongRole);
  const lead=text.slice(Math.max(0,index-40),index);
  if(/(?:not|without|excluding|exclude|kein\w*|geen|ei)\s+(?:\S+\s+){0,3}$/iu.test(lead))continue;
  if(index>=0&&(other<0||index<other))return topic;
 }
 return '';
}
function intents(profile,offer,norwegian,market){
 const text=briefText(profile.description);
 const niche=transferIntent(text,market);if(niche)return [niche];
 offer=briefText(offer);
 const result=[];
 if(/structural[- ]steel|steel (?:fabrication|structures?|manufacturing)|stålkonstruk(?:t|s)ion|stålkonstruksjon/iu.test(offer)){
  if(/contractor|construction compan|entrepren[øö]r|byggföretag/iu.test(text))result.push('build');
  if(/workshop|fabricator|værksted|verkstad|verksted/iu.test(text)&&
     /rental|workforce|overflow|capacity|kapacitet|kapasitet/iu.test(offer))result.push('workshop');
  // An explicitly selected hall-building segment needs its own search.
  // Add it after established intents so smaller plans keep their coverage.
  if(['Denmark','Sweden'].includes(market)&&result.includes('build')&&
     /(?:industrial|steel)[- ](?:hall|building)|stålhal\p{L}*|halbyggeri/iu.test(text))result.push('steelHall');
 }
  if(market==='Sweden'&&!/^(?:exclude|excluding|no |not |without |ej |inte )/iu.test(text.trim())){
   if(/workforce|staffing|labour|labor|bemanning|personaluthyrning/iu.test(offer)&&
      /industrial (?:installation|maintenance)|industrimontage|svetsentreprenad|installation contractors|industrial contractors/iu.test(text))result.push('installation');
   if(/fabrication|manufacturing|metalworking|tillverk/iu.test(offer)&&
      /machine builders?|machinery manufacturers?|contract manufactur|maskintillverk|legotillverk|kontraktstillverk/iu.test(text))result.push('contractProduction');
  }
 const norwegianOffer=norwegian&&/industri(?:ell)?[ -]*automasjon|produksjons[ -]?utstyr|automasjon (?:for|av) produksjonslinjer/iu.test(offer);
 const machineBuilder=norwegian&&/maskin[ -]?bygg/iu.test(text);
 if(norwegianOffer||/production equipment|industrial automation|produktionsutrustning|produktionsudstyr|produksjonsutstyr/iu.test(offer)){
  const foodAt=norwegian?text.search(/(?:næringsmiddel|mat(?:vare)?|drikkevare)[ -]?produsent|food(?: and beverage)? manufactur|beverage manufactur/iu):-1;
  const foodPlant=foodAt>=0;
  // Machinery mentioned as an input does not make the factory a machine builder.
  // An explicit maker role still wins when food factories are its customers.
  const makerAt=norwegian?text.search(/maskin[ -]?bygg|(?:produsent\p{L}* av|produser\p{L}*|tilvirk\p{L}*|bygg\p{L}*|manufacturers? of|manufactur(?:e|es|ing)|builds?)\s+(?:(?:skreddersydd\p{L}*|custom|bespoke|industrial|industrielle)\s+){0,2}(?:pakke[ -]?maskin|spesial[ -]?maskin|produksjons[ -]?utstyr|production equipment|special machinery|machines?)/iu):-1;
  const intermediaryAt=norwegian?text.search(/(?:importør|distributør|leverandør)\p{L}*\s+(?:av|for)\s+[^.;]{1,70}\s+(?:til|for)\s+(?:norske\s+)?(?:næringsmiddel|mat(?:vare)?|drikkevare)[ -]?produsent/iu):-1;
  const makesMachines=makerAt>=0&&(!foodPlant||makerAt<foodAt);
  if(foodPlant&&!makesMachines&&intermediaryAt>=0&&intermediaryAt<foodAt)return result;
  if(foodPlant&&!makesMachines)result.push('food');
  else if(machineBuilder||/manufactur|tillverka|producent|produsent/iu.test(text)||norwegian&&/produser|tilvirk|framstill|fremstill/iu.test(text)){
   result.push(machineBuilder||/equipment|machine|maskin|utrustning|udstyr|utstyr/iu.test(text)?'equipment':'plant');
  }
 }
 return result;
}

// One local plan replaces the ordinary first plan in its existing operation
// slot. Unsupported briefs use the ordinary planner without a second charge.
export function scoutPrimaryPlan(criteria){
 const {profiles=[],markets=[],profile={},count}=criteria;
 if(!profiles.length||!markets.length||markets.some(m=>!packs.has(m)))return [];
 if(markets.length>1&&markets.some(m=>!packs.get(m).build))return [];
 const selections=profiles.map(p=>intents(p,p.offers||profile.offers||'',markets.includes('Norway'),markets.length===1?markets[0]:''));
 // A supporting profile with no segment of its own (for example "past customer traits") has no
 // Scout route. It must not switch Scout off for the profiles that do: the ordinary
 // route still serves it after the first plan. With no routed profile at all, ordinary plans.
 if(!selections.some(group=>group.length))return [];
 const topics=[...new Set(selections.flat())];
 const limit=Math.min(4,Math.max(markets.length,Math.ceil(count/3)));
 if(markets.length>limit)return [];
 const tasks=[];
 // One query per market and intent. Repeated local phrasing burned the
 // shared allowance without leaving room for established broad sources.
 // Optional refinements must not displace another selected profile's primary route.
 for(const topic of [...topics.filter(x=>x!=='steelHall'),...topics.filter(x=>x==='steelHall')])for(const market of markets){
  const pack=packs.get(market),phrase=pack[topic]||(topic==='food'?pack.plant:'');
  if(phrase)tasks.push({market,topic,query:phrase+' '+pack.country});
 }
 return tasks.slice(0,limit);
}

// If the ordinary recovery planner produced no novel idea, keep one
// name-blind, country-specific option for a real unfilled gap. Reconstruct
// from reviewed vocabulary, never from an arbitrary saved query string.
export function scoutRecoveryQuery(local=[]){
 for(const {market,topic} of local){
  const pack=packs.get(market),phrase=pack?.[topic];
  if(typeof phrase==='string'&&!['suffix','country'].includes(topic))return phrase+' site:'+pack.suffix;
 }
 return '';
}

// These are ordering hints only. A search result cannot establish company
// identity, control of the domain, geography, or ownership of a quotation.
// Search excerpts only prioritize reads. An own-operation phrase must be
// paired with relevant equipment in the same clause, not a customer's or
// distributor's claim on a different line. No excerpt is qualification evidence.
function freshwaterMakerRank(hit,task){
 if(task.market!=='Norway'||task.topic!=='waterEquipmentMaker')return 0;
 const text=briefText((typeof hit.description==='string'?hit.description:'').slice(0,600));
 const role=/(?<!\p{L})(?:vi (?:produserer|bygger|monterer) (?:våre|vårt|egne|selv)|(?:produseres|bygges|monteres) i egen regi|egenproduser\p{L}*|we (?:manufacture|fabricate|assemble|build) (?:our|in-house)|our own (?:manufacturing|production|assembly))(?!\p{L})/iu;
 const equipment=/\b(?:vannbehandlingsutstyr|filtreringsanlegg|filteranlegg|membranfilteranlegg|water[ -]treatment equipment|filtration skids?)\b/iu;
 const freshwater=/\b(?:drikkevann|ferskvann|fresh[ -]?water|drinking[ -]?water|potable[ -]?water)\b/iu;
 const negative=/\b(?:ikke|not|never|wastewater|avløpsvann|spillvann|sewage|partners?|partnere|leverandører|resell\w*|distribut\w*)\b/iu;
 return text.split(/[\n.!?;]+/u).some(clause=>role.test(clause)&&equipment.test(clause)&&freshwater.test(clause)&&!negative.test(clause))?5:0;
}
export function rankScoutSources(rows,task,{expanded=false}={}){
 const pack=packs.get(task.market);
 if(!pack)return rows;
 const terms=task.query.toLowerCase().split(' ').slice(0,-1);
 const rank=hit=>{
  let url;
  try{url=new URL(hit?.url);}catch{return -100;}
  if(url.protocol!=='https:'||url.username||url.password||url.port)return -20;
  const path=url.pathname.toLowerCase();
  if(scoutIndexSource(url.href)||/(?:^|[./_-])(?:directory|catalog|marketplace|news|nyheder|jobs|karriere|search|søg)(?:[./_-]|$)/i.test(path))return -10;
  return Number(url.hostname.endsWith(pack.suffix))*2+Number(path==='/'||/projekt|referen|kompetenc|ydelser|produktion|tjenester|tjänster|produkter|verkstad|tillverkning|stalkonstruktion|stalstomm|industrimontage/.test(path))+
   Number(terms.some(t=>path.includes(t.slice(0,6))))+freshwaterMakerRank(hit,task);
 };
 const ranked=rows.slice(0,expanded?20:10).map(hit=>({hit,rank:rank(hit)})).sort((a,b)=>b.rank-a.rank);
 const seenHosts=new Set(),first=[],additional=[],weak=[];
 for(const {hit,rank:score} of ranked){
  if(score<0){weak.push(hit);continue;}
  // Use only an exact web host (with/without www) as an ordering hint,
  // never as company identity. Save additional pages for the second pass.
  const host=new URL(hit.url).hostname.replace(/^www\./i,'');
  if(seenHosts.has(host))additional.push(hit);
  else{seenHosts.add(host);first.push(hit);}
 }
 return [...first,...additional,...weak];
}

// When the entire Norway brief explicitly needs freshwater equipment, a
// product URL that names it is a better early read than an undifferentiated
// contact or services page. The URL is never proof of the product or its maker.
export function scoutFreshwaterPriority(criteria,localPlan=[]){
 const profiles=criteria?.profiles||[],markets=criteria?.markets||[];
 const requested=/\b(?:fresh[ -]?water|drinking[ -]?water|potable[ -]?water|drikkevann|ferskvann)\b/iu;
 if(criteria?.runToTarget||markets.length!==1||markets[0]!=='Norway'||!profiles.length||
    !profiles.every(p=>requested.test(briefText(p.description)))||
    !localPlan.length||!localPlan.every(p=>p.topic==='waterEquipmentMaker'))return ()=>false;
 return task=>{
  let url;try{url=new URL(task?.url);}catch{return false;}
  if(url.protocol!=='https:'||url.port||url.username||url.password||scoutIndexSource(url.href))return false;
  const path=url.pathname;
  return !/(?:^|\/)(?:news|blog|category|nyheter|references?|referanser)(?:\/|$)/i.test(path)&&
   /(?:^|[/_-])(?:drikkevann|ferskvann|fresh[ -]?water|drinking[ -]?water|potable[ -]?water)(?:[/_-]|$)/iu.test(path);
 };
}

// Read one page per publisher before spinning on duplicate hits. Complete
// assessments and independent reviews already under way before starting more.
export function scoutPublisherOrder(tasks,readHosts,domain,prefer,proofEligible=()=>false,productPriority=()=>false){
 const active=[],proof=[],fresh=[],revisit=[],index=[];
 for(const t of tasks){
  const lane=t.page||t.candidate?active:!t.find&&scoutIndexSource(t.url)?index:proofEligible(t)?proof:!t.depth&&!t.find&&!readHosts.has(domain(t.url))?fresh:revisit;
  lane.push(t);
 }
 if(prefer)for(const lane of [active,proof,revisit,index])lane.sort(prefer);
 fresh.sort((a,b)=>Number(productPriority(b))-Number(productPriority(a))||(prefer?.(a,b)||0));
 // Known directories remain eligible as leads. They cannot consume the first
 // scarce reads while official publisher paths or linked proof are waiting.
 return [...active,...proof,...fresh,...revisit,...index];
}
export function scoutPublisher(value){
 let u;
 try{u=new URL(value);}catch{return false;}
 if(u.protocol!=='https:'||u.port||u.username||u.password||!u.hostname.includes('.')||
    /^(?:[\d.]+$|\[)|(?:^|\.)(?:local|localhost|internal|lan)$/i.test(u.hostname))return false;
 if(u.hostname.endsWith('.')||/^(?:admin|auth|login|private|sso|intranet|accounts?)\./i.test(u.hostname))return false;
 let path;
 try{path=decodeURIComponent(u.pathname);}catch{return false;}
 if(/%(?:2f|5c|25)|\\|(?:^|\/)(?:login|log-in|sign-in|signin|auth|private|admin|members-only|wp-admin|intranet|sso|logg-inn|log-ind|logga-in|anmelden|inloggen|kirjaudu)(?:\/|\.|;|$)/i.test(path))return false;
 for(const key of u.searchParams.keys())if(/(?:token|secret|signature|session|password|api[_-]?key|access[_-]?key|credential)/i.test(key))return false;
 return !scoutIndexSource(u.href);
}
// Registry and directory records may seed a company search, including when
// returned from a fallback. Match complete host labels, never brand substrings.
const intermediaries=new Set([
 'brreg.no','1881.no','gulesider.no','purehelp.no','regnskapstall.no',
 'krak.dk','ownr.dk','degulesider.dk','cvr.dk','lasso.dk',
 'bolagsverket.se','eniro.se','hitta.se','ratsit.se','merinfo.se','bolagsfakta.se',
 'ytj.fi','asiakastieto.fi','finder.fi','fonecta.fi','kauppalehti.fi','yritystele.fi',
 'handelsregister.de','unternehmensregister.de','northdata.de','northdata.com','dastelefonbuch.de','gelbeseiten.de','dasoertliche.de',
 'kvk.nl','telefoonboek.nl','oozo.nl','drimble.nl','company.info','dnb.com',
 'threads.com','bsky.app','t.me','linktr.ee','mastodon.social','snapchat.com','vk.com','wa.me','whatsapp.com'
]);
export function scoutIndexSource(value){
 let u;try{u=new URL(value);}catch{return false;}
 const host=u.hostname.toLowerCase().replace(/^www[.]/,'').replace(/\.$/,'');
 let path;
 try{path=decodeURIComponent(u.pathname);}catch{return true;}
 for(let suffix=host;suffix.includes('.');suffix=suffix.slice(suffix.indexOf('.')+1)){
  if(intermediaries.has(suffix))return true;
 }
 // Intermediaries can point to an employer. They cannot establish its own
 // operations, and a fallback hit cannot move them into first-party read slots.
 return /(?:^|[.])(?:proff\.(?:no|dk|se)|allabolag\.se|virk\.dk|crunchbase\.com|bloomberg\.com|zoominfo\.com|x\.com|tiktok\.com|twitter\.com|pinterest\.com|kompass\.com|revenuebase\.ai|reddit\.com|facebook\.com|linkedin\.com|instagram\.com|youtube\.com|youtu\.be|directindustry\.com|europages\.(?:com|co\.uk|de|dk|nl|no|fi|se)|flagma-no\.com|wikipedia\.org|wlw\.de|axxus\.de|opencompanyatlas\.com|opencorporates\.com|yellowpages\.com|yelp\.com|linkedin\.cn|xing\.com|threads\.net|t\.co|lnkd\.in)$/.test(host)
  ||/(?:^|[.])(?:directory|catalog|marketplace|search)(?:[.]|$)/i.test(host)
  ||/^(?:\/)?(?:directory|marketplace|search|bransjesøk|physician)(?:\/|\?|$)/i.test(path);
}
export function scoutPriorityProofLink(source,value,gaps){
 let a,b;try{a=new URL(source);b=new URL(value);}catch{return false;}
 if(a.protocol!=='https:'||b.protocol!=='https:'||a.hostname.replace(/^www[.]/i,'')!==b.hostname.replace(/^www[.]/i,'')||b.username||b.password||b.port||b.hash||a.href===b.href||scoutIndexSource(source))return false;
 const text=gaps.filter(v=>typeof v==='string').slice(0,4).join(' ').slice(0,1400);
 if(!operationGap.test(text)&&!siteGap.test(text))return false;
 return /(?:^|[/_-])(?:about(?:-us)?|om-os|om-oss|operations?|manufactur\w*|fabricat\w*|production|produksjon|produktion|factory|workshop|verksted|værksted|locations?|facilities|contact|kontakt)(?:[/_.-]|$)/iu.test(b.pathname);
}
const operationGap=/\b(?:manufactur\w*|fabricat\w*|assembly|production|factory|produser\w*|produksjon|fremstil\w*|værksted|tillverk\w*)\b/iu;
const siteGap=/\b(?:operating site|operating market|location|local address|headquarters|plant address|branch office|lokasjon|adresse)\b/iu;
const certificateGap=/\b(?:certificat\w*|certified|sertifis\w*|certificer\w*)\b|\bEN\s*1090\b/iu;
export function scoutGapLink(source,gaps,links){
 const text=gaps.filter(v=>typeof v==='string').slice(0,4).join(' ').slice(0,1400);
 const pattern=certificateGap.test(text)?/(?:^|[/_-])(?:certificat\w*|certificer\w*|sertifis\w*|certifikat\w*|kvalitet|quality)(?:[/_.-]|$)/iu:
  operationGap.test(text)?/(?:^|[/_-])(?:manufactur\w*|fabricat\w*|factory|workshop|production|produksjon|produktion|verksted|værksted|verkstad|tillverk\w*)(?:[/_.-]|$)/iu:
  siteGap.test(text)?/(?:^|[/_-])(?:locations?|adresser?|avdelinger|offices?|kontorer|find-us|facilities)(?:[/_.-]|$)/iu:null;
 if(!pattern)return '';
 let from;try{from=new URL(source);}catch{return '';}
 for(const link of links){
  let u;try{u=new URL(link);}catch{continue;}
  if(u.protocol!=='https:'||u.username||u.password||u.port||u.hash||u.href===from.href||u.hostname.replace(/^www\./,'')!==from.hostname.replace(/^www\./,''))continue;
  if(pattern.test(u.pathname))return link;
 }
 return '';
}
export function scoutFallbackOutcome(trace=[]){
 const attempt=trace.find(row=>row.provider==='firecrawl'&&row.operation!=='search'&&row.sent===true);
 if(!attempt)return null;
 const reported=Number.isFinite(attempt.reportedCredits)&&attempt.reportedCredits>=0;
 return {attempted:1,recovered:Number(attempt.status==='succeeded'),reportedCredits:reported?attempt.reportedCredits:0,unreportedAttempts:reported?0:1};
}
export function scoutFallbackSupportsMatch(result){
 const proof=new Set([result.identity,result.locationEvidence,result.commercialFit,...(result.matches||[])].map(item=>item?.url).filter(Boolean));
 return result.audit?.reads?.some(read=>proof.has(read.url)&&read.providers?.some(p=>p.provider==='firecrawl'&&p.status==='succeeded'&&p.sent===true))===true;
}

// In the small Norwegian water-equipment route a second page should jump
// ahead of fresh publishers only when the page already read has an explicit
// own-operation clue. Even a matching clue is not qualification evidence.
export function scoutHasMakerReadSignal(criteria,localPlan=[],firstPartyText=[]){
 if(criteria?.runToTarget||criteria?.markets?.length!==1||criteria.markets[0]!=='Norway'||
    !localPlan.length||!localPlan.every(item=>item.topic==='waterEquipmentMaker'))return true;
 const signal=/(?<!\p{L})(?:egenproduser\p{L}*|egenproduksjon|(?:vår|vårt) egen?t? produ[ck]sjon|(?:bygges|produseres|monteres) i egen regi|vi (?:produserer|bygger|monterer) (?:våre|vårt|egne|selv)|we (?:manufacture|fabricate|assemble|build) (?:our|in-house)|our own (?:manufacturing|production|assembly|workshop))(?!\p{L})/iu;
 return firstPartyText.slice(-4).some(text=>briefText(text).slice(0,16000).split(/[\n.!?;]/u).some(line=>
  !/\b(?:ikke|not|never)\b/iu.test(line.slice(0,180))&&signal.test(line)));
}

// A challenge may precede several kilobytes of cached page text. Neither
// HTTP 200 nor a long body proves that the publisher supplied a public page.
export function scoutRestrictedText(text){
 const value=String(text||'').slice(0,60000);
 return /verify (?:that )?you are (?:a )?human|cloudflare ray id|access (?:denied|forbidden)|(?:this )?content is (?:protected|restricted)|(?:log\s*in|sign\s*in|subscribe) to (?:view|continue|read|access)|logg inn for å (?:lese|se)|log ind for at (?:læse|se)|logga in för att (?:läsa|se)|anmelden,? um .{0,35}zu (?:lesen|sehen)|alleen voor leden|kirjaudu sisään jatkaaksesi/iu.test(value)||
  /^(?:#{1,6}\s*)?(?:just a moment|captcha|please wait while we verify|are you a robot)/iu.test(value.trim())||
  value.length<1600&&/just a moment|\bcaptcha\b/iu.test(value);
}

// Check both the requested URL and every reported redirect, including
// providers that retain the original in sourceURL and the last URL in url.
export function scoutPublicCapture(page,requested,{recovery=false}={}){
 if(!page||!scoutPublisher(requested))return false;
 const md=page.metadata||{};
 const statuses=[md.statusCode,page.statusCode,md.httpStatus,page.httpStatus].filter(n=>n!=null);
 if(recovery&&!statuses.length||statuses.some(n=>!/^2[0-9]{2}$/.test(String(n))))return false;
 const domain=url=>new URL(url).hostname.toLowerCase().replace(/^www\./,'');
 const urls=[page.url,page.sourceURL,page.finalUrl,page.finalURL,md.url,md.sourceURL,md.finalUrl,md.finalURL].filter(u=>u!=null);
 if(!urls.length||urls.some(u=>!scoutPublisher(u)||domain(u)!==domain(requested)))return false;
 const text=page.markdown||page.text;
 return typeof text==='string'&&text.trim().length>=40&&!scoutRestrictedText(text)&&!scoutRestrictedText(md.title);
}
