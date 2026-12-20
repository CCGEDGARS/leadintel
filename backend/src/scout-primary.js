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
  build:'totalentreprenör industribyggnader stålhallar referenser',
  workshop:'stålentreprenör egen verkstad stålkonstruktioner montage kapacitet',
  equipment:'tillverkare produktionsutrustning specialmaskiner referenser',plant:'tillverkningsföretag automation produktionslinjer'}]
]);

const briefText=value=>String(value||'').normalize('NFKC').replace(/[\u00ad\u200b]/gu,'').replace(/[\u2010-\u2015]/gu,'-');

// Only explicit role-and-operation pairs use the niche vocabulary. A vendor
// mentioning its customer or a buyer mentioning its machinery is not a maker.
const transfer=[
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
  if(index>=0&&(other<0||index<other))return topic;
 }
 return '';
}
function intents(profile,offer,norwegian,market){
 const text=briefText(profile.description);
 const niche=transferIntent(text,market);if(niche)return [niche];
 offer=briefText(offer);
 const result=[];
 if(/structural[- ]steel|steel (?:fabrication|structures?)|stålkonstruk(?:t|s)ion|stålkonstruksjon/iu.test(offer)){
  if(/contractor|construction compan|entrepren[øö]r|byggföretag/iu.test(text))result.push('build');
  if(/workshop|fabricator|værksted|verkstad|verksted/iu.test(text)&&
     /rental|workforce|overflow|capacity|kapacitet|kapasitet/iu.test(offer))result.push('workshop');
  // An explicitly selected hall-building segment needs its own search.
  // Add it after established intents so smaller plans keep their coverage.
  if(market==='Denmark'&&result.includes('build')&&
     /(?:industrial|steel)[- ](?:hall|building)|stålhal\p{L}*|halbyggeri/iu.test(text))result.push('steelHall');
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
 const selections=profiles.map(p=>intents(p,p.offers||profile.offers||'',markets.includes('Norway'),markets.length===1?markets[0]:''));
 if(selections.some(group=>!group.length))return [];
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

// These are ordering hints only. A search result cannot establish company
// identity, control of the domain, geography, or ownership of a quotation.
export function rankScoutSources(rows,task){
 const pack=packs.get(task.market);
 if(!pack)return rows;
 const terms=task.query.toLowerCase().split(' ').slice(0,-1);
 const rank=hit=>{
  let url;
  try{url=new URL(hit?.url);}catch{return -100;}
  if(url.protocol!=='https:'||url.username||url.password||url.port)return -20;
  const path=url.pathname.toLowerCase();
  if(/(?:^|[./_-])(?:directory|catalog|marketplace|linkedin|facebook|news|nyheder|jobs|karriere|search|søg)(?:[./_-]|$)/i.test(url.hostname+path))return -10;
  return Number(url.hostname.endsWith(pack.suffix))*2+Number(path==='/'||/projekt|referen|kompetenc|ydelser|produktion|tjenester|tjänster|produkter/.test(path))+
   Number(terms.some(t=>path.includes(t.slice(0,6))));
 };
 const ranked=rows.slice(0,10).map(hit=>({hit,rank:rank(hit)})).sort((a,b)=>b.rank-a.rank);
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

// Read one page per publisher before spinning on duplicate hits. Complete
// assessments and independent reviews already under way before starting more.
export function scoutPublisherOrder(tasks,readHosts,domain,prefer){
 const active=[],fresh=[],revisit=[];
 for(const t of tasks)(t.page||t.candidate?active:!t.depth&&!t.find&&!readHosts.has(domain(t.url))?fresh:revisit).push(t);
 if(prefer){active.sort(prefer);fresh.sort(prefer);revisit.sort(prefer);}
 return [...active,...fresh,...revisit];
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
