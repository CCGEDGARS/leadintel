(function(root,factory){
  const api=factory();
  if(typeof module!=="undefined"&&module.exports)module.exports=api;
  if(root)root.LeadIntelMarketConditions=api;
})(typeof globalThis!=="undefined"?globalThis:this,function(){
  "use strict";
  const Market=typeof module==="object"&&module.exports?require("./market-engine.js"):globalThis.LeadIntelMarket;

  const clean=value=>String(value??"").replace(/\s+/g," ").trim();
  const unique=values=>[...new Set(values.map(clean).filter(Boolean))];
  const organisation=item=>clean(item.organisation)||(()=>{try{return new URL(item.url).hostname.replace(/^www\./,"");}catch{return "Unknown source";}})();
  const evidenceItem=item=>({title:clean(item.title)||"Source evidence",url:clean(item.url),organisation:organisation(item),date:clean(item.date)});
  const host=value=>{try{return new URL(value).hostname.replace(/^www\./,"").toLowerCase();}catch{return "";}};
  const officialHost=value=>/(^|\.)(europa\.eu|ec\.europa\.eu|eurostat\.ec\.europa\.eu|oecd\.org|worldbank\.org|gov\.[a-z]{2}|govt\.[a-z]{2}|stat\.[a-z]{2}|statistics\.[a-z]{2})$/i.test(host(value));
  const fingerprint=item=>clean(`${item.title||""} ${item.text||item.description||""}`).toLowerCase().normalize("NFKC").replace(/[^\p{L}\p{N} ]/gu," ").split(/\s+/).filter(word=>word.length>3).slice(0,24).sort().join(" ");
  function scoreEvidence(item={},now=Date.now()){
    let score=20;const domain=host(item.url);const parsed=Date.parse(item.date);const age=Number.isFinite(parsed)&&parsed<=now+7*86400000&&!/detect|scrap|retriev|access|last.?seen|extract/i.test(clean(item.dateSource))?Math.max(0,(now-parsed)/86400000):null;
    if(item.official===true||officialHost(item.url))score+=30;
    else if(/(university|institute|association|chamber|research|statistic)/i.test(`${domain} ${organisation(item)}`))score+=18;
    else if(domain)score+=8;
    if(age!==null)score+=age<=90?20:age<=365?12:age<=730?4:-8;
    if(clean(item.text).length>=800)score+=15;else if(clean(item.text).length>=250)score+=8;
    if(clean(item.date))score+=5;if(clean(item.title))score+=2;
    return Math.max(0,Math.min(100,score));
  }
  function assessEvidence(results=[],options={}){
    const now=Date.parse(options.now)||Date.now();const seenUrls=new Set(),seenFingerprints=new Set();let duplicatesRemoved=0;
    const ranked=[];
    for(const raw of Array.isArray(results)?results:[]){
      const item={...raw};const url=clean(item.url);const baseFingerprint=fingerprint(item);const family=clean(item.indicatorFamily||item.researchCategory);const fp=baseFingerprint?`${item.official===true||officialHost(url)?"official":"other"}:${family}:${baseFingerprint}`:"";
      if(!url||seenUrls.has(url)||(fp&&seenFingerprints.has(fp))){duplicatesRemoved++;continue;}
      seenUrls.add(url);if(fp)seenFingerprints.add(fp);
      ranked.push({...item,qualityScore:scoreEvidence(item,now),sourceClass:item.official===true||officialHost(url)?"official":/\/(news|newsroom|press|media)(\/|[?#]|$)|news|reuters|bloomberg/i.test(url)?"media":/\/(jobs|careers|vacancies)(\/|[?#]|$)/i.test(url)?"jobs":"industry"});
    }
    const terms=unique(String(options.profile?.priorityOffers||"").toLowerCase().split(/[^a-z0-9]+/).filter(term=>term.length>3));
    const relevance=item=>{const text=clean(`${item.title} ${item.description} ${item.text}`).toLowerCase();return Math.min(20,terms.filter(term=>text.includes(term)).length*5);};
    ranked.sort((a,b)=>(b.qualityScore+relevance(b))-(a.qualityScore+relevance(a)));
    return {results:ranked,duplicatesRemoved,organisations:unique(ranked.map(organisation)),domains:unique(ranked.map(item=>host(item.url))),sourceClasses:unique(ranked.map(item=>item.sourceClass))};
  }

  function selectDiverseEvidence(results=[],limit=20,options={}){
    const ranked=assessEvidence(results,options).results,selected=[],seen=new Set();
    if(options.profile?.idealCustomer&&options.profile?.priorityOffers){
      const profile=options.profile,markets=Market.effectiveResearchMarkets(profile),terms=Market.commercialTerms(profile),hosts=new Set();
      for(const row of ranked){
        const domain=host(row.url);
        if(hosts.has(domain)||!markets.some(country=>Market.marketExample(profile,row,country,terms)))continue;
        selected.push(row);hosts.add(domain);seen.add(row.sourceClass);
        if(selected.length>=limit)return selected;
        if(selected.length===5)break;
      }
    }
    for(const item of ranked){const key=item.sourceClass;if(!seen.has(key)){selected.push(item);seen.add(key);if(selected.length>=limit)return selected;}}
    const domains=new Set(selected.map(x=>host(x.url)));
    for(const item of ranked){if(!domains.has(host(item.url))&&!selected.includes(item)){selected.push(item);domains.add(host(item.url));if(selected.length>=limit)return selected;}}
    for(const item of ranked){if(!selected.includes(item)){selected.push(item);if(selected.length>=limit)break;}}
    return selected;
  }

  function extractStructuredEvidence(results=[]){
    const funding=[],pricing=[],competitors=[],indicators=[];
    for(const item of results){
      const text=clean(`${item.title||""} ${item.description||""} ${item.text||""}`);const category=clean(item.researchCategory);
      if(category==="funding"&&(item.official===true||officialHost(item.url))){
        const status=/\b(closed|expired|applications? closed)\b/i.test(text)?"closed":/\b(open|applications? (?:are )?open|apply (?:by|before)|deadline)\b/i.test(text)?"open":"unknown";
        const deadline=text.match(/(?:deadline|apply (?:by|before))[:\s-]*((?:\d{1,2}\s+)?[A-Z][a-z]+\s+\d{4}|\d{4}-\d{2}-\d{2})/i)?.[1]||"";
        const eligibility=text.match(/(?:eligible|eligibility)[:\s-]*([^.;]{3,160})/i)?.[1]||"";
        funding.push({name:clean(item.title)||"Official funding programme",status,deadline,eligibility,url:item.url,source:evidenceItem(item)});
      }
      const price=inferredPricing(item);if(price)pricing.push({...price,url:item.url,source:evidenceItem(item)});
      if(category==="competition")competitors.push({name:clean(item.title),url:item.url,source:evidenceItem(item)});
      const direction=inferDirection(item);if(direction)indicators.push({direction,family:inferFamily(item),source:evidenceItem(item)});
    }
    return {funding,pricing,competitors,indicators};
  }

  function buildQualityGate(results=[],options={}){
    const mode=["quick","deep","intelligence"].includes(options.mode)?options.mode:"deep";const assessed=assessEvidence(results,options);
    const categories=new Set(assessed.results.map(item=>clean(item.researchCategory)||"commercial"));const gaps=[];
    const minSources=mode==="intelligence"?8:mode==="deep"?5:2;const minDomains=mode==="intelligence"?5:mode==="deep"?3:2;
    if(assessed.results.length<minSources)gaps.push("evidence volume");
    if(assessed.domains.length<minDomains||assessed.sourceClasses.length<2)gaps.push("source diversity");
    if(mode!=="quick")for(const category of ["direction","competition","funding","pricing","commercial"])if(!categories.has(category))gaps.push(category);
    const average=assessed.results.length?Math.round(assessed.results.reduce((sum,item)=>sum+item.qualityScore,0)/assessed.results.length):0;
    if(average<50)gaps.push("evidence quality");
    const passed=gaps.length===0&&average>=50;const confidence=passed&&assessed.organisations.length>=3&&average>=65?"High":assessed.results.length>=2&&average>=40?"Medium":"Low";
    return {passed,confidence,score:average,gaps:[...new Set(gaps)],sourceCount:assessed.results.length,domainCount:assessed.domains.length,duplicatesRemoved:assessed.duplicatesRemoved};
  }

  function buildAdaptivePlan(input={}){
    const mode=input.mode||"quick";
    const remaining=Number.isFinite(Number(input.remainingQueries))?Math.max(0,Math.floor(Number(input.remainingQueries))):mode==="intelligence"?6:mode==="deep"?4:2;
    const selected=Market.filterResearchSourceTypes(input.sourceTypes??["company","news","investments","registries"],input.signals||[]);
    if(!selected.length||remaining===0)return {queries:[],gaps:!selected.length?["source selection"]:[]};
    const previous=new Set((input.previousQueries||[]).map(item=>clean(typeof item==="string"?item:item.query)));
    const restrict=plan=>({...plan,queries:plan.queries.filter(query=>!previous.has(clean(query.query))).slice(0,remaining).map(query=>({...query,sourceType:selected.includes(query.sourceType)?query.sourceType:selected[0]}))});
    if(mode==="quick"){
      const results=input.results||[];const quality=buildQualityGate(results,{mode});
      if(!results.length||!quality.gaps.includes("source diversity"))return {queries:[],gaps:[]};
      const market=clean(input.market)||"target market",offer=clean(input.offer)||"priority offer";
      return restrict({gaps:["source diversity"],queries:[{id:"adaptive-primary",market,offer,sourceType:"company",researchCategory:"commercial",query:`${market} ${offer} company newsroom current project announcement`},{id:"adaptive-independent",market,offer,sourceType:"news",researchCategory:"commercial",query:`${market} ${offer} industry news investment production project`} ]});
    }
    const results=Array.isArray(input.results)?input.results:[];const categories=new Set(results.map(item=>clean(item.researchCategory)));const gaps=[];
    for(const category of ["direction","competition","funding","pricing","commercial"])if(!categories.has(category)||results.filter(item=>clean(item.researchCategory)===category).length<2)gaps.push(category);
    const intents={direction:"official statistics sector output orders employment latest",competition:"competitor landscape market share supplier positioning",funding:"official EU and national funding open calls eligibility deadline",pricing:"public pricing hourly rate contract value comparable examples",commercial:"current buyer projects investments and demand signals"};
    const limit=mode==="intelligence"?6:4;
    if(mode==="intelligence")for(const category of ["commercial","competition","direction"]){
      if(!gaps.includes(category))gaps.push(category);
      intents[category]+=" independent source corroboration cross-check contradictions";
    }
    const market=clean(input.market)||"target market",offer=clean(input.offer)||"priority offer";
    const partner=Market.channelProject(input.profile||{});
    if(partner&&selected.includes('company')){
      const terms=Market.commercialTerms(input.profile);
      const examples=Market.companyResearchBrief(input.profile,{researchMode:mode,researchResults:results}).examples;
      const keywords=examples.find(row=>row.market===market)?.traits.join(' ')||terms.offer.slice(0,3).join(' ');
      const routes=['dealer locator retailer brands carried','specialist trade association member directory','distributor product catalogue display locations'];
      return restrict({gaps:examples.length?['independent channel examples']:['local channel evidence'],queries:routes.map((route,index)=>({id:'adaptive-channel-'+index,market,offer,sourceType:'company',researchCategory:'commercial',query:[market,keywords,route].filter(Boolean).join(' ')}))});
    }
    if(!/\b(?:EU|European Union)\b/i.test(market))intents.funding='national or regional investment programmes eligibility deadline';
    const strongest=results.filter(item=>item.researchCategory==="commercial"&&item.verification?.relevance!=="reject"&&!item.verification?.contradiction&&clean(item.title)).slice(0,mode==="intelligence"?2:1);
    const followUps=strongest.map((item,index)=>({id:`adaptive-event-${index+1}`,market:clean(item.market)||market,offer,researchCategory:"commercial",sourceType:"company",query:`${clean(item.market)||market} "${clean(item.title).replace(/["\\]/g,"").split(/\s+/).slice(0,10).join(" ")}" official company announcement confirm event publication date ${offer}`}));
    if(mode==="intelligence")for(const [index,item] of strongest.entries())followUps.splice(index*2+1,0,{id:`adaptive-corroboration-${index+1}`,market:clean(item.market)||market,offer,researchCategory:"commercial",sourceType:"news",query:`${clean(item.market)||market} "${clean(item.title).replace(/["\\]/g,"").split(/\s+/).slice(0,10).join(" ")}" independent reporting corroboration contradictions ${offer}`});
    return restrict({gaps,queries:[...followUps,...gaps.slice(0,limit).map((category,index)=>({id:`adaptive-${category}-${index+1}`,market,offer,researchCategory:category,sourceType:category==="funding"?"investments":category==="direction"?"registries":"news",query:`${market} ${offer} ${intents[category]}`}))].slice(0,limit)});
  }

  function inferDirection(item={}){
    const explicit=clean(item.direction).toLowerCase();
    if(["accelerating","growing","stable","contracting"].includes(explicit))return explicit;
    const text=`${clean(item.title)} ${clean(item.description)} ${clean(item.text)}`.toLowerCase();
    if(/declin|contract|falling|downturn|layoff|insolvenc/.test(text))return "contracting";
    if(/accelerat|record growth|surging|rapid growth/.test(text))return "accelerating";
    if(/growth|growing|increase|expansion|rising|more vacancies/.test(text))return "growing";
    if(/stable|unchanged|flat|steady/.test(text))return "stable";
    return "";
  }
  function inferFamily(item={}){
    if(clean(item.indicatorFamily))return clean(item.indicatorFamily).toLowerCase();
    const text=`${clean(item.query)} ${clean(item.title)} ${clean(item.description)}`.toLowerCase();
    if(/job|hiring|employment|vacanc/.test(text))return "employment";
    if(/order|tender|procurement/.test(text))return "orders";
    if(/invest|funding|permit/.test(text))return "investment";
    if(/output|production|export|revenue/.test(text))return "output";
    return "other";
  }
  function classifyDirection(results=[]){
    const indicators=results.map(item=>({...evidenceItem(item),direction:inferDirection(item),family:inferFamily(item)})).filter(item=>item.direction);
    const families=unique(indicators.map(item=>item.family));
    const organisations=unique(indicators.map(item=>item.organisation));
    const directions=unique(indicators.map(item=>item.direction));
    if(indicators.length<2||families.length<2||organisations.length<2)return {label:"Insufficient evidence",confidence:"Low",summary:"More independent indicators are needed before describing the market direction.",evidence:indicators};
    if(directions.includes("contracting")&&directions.some(value=>value==="growing"||value==="accelerating"))return {label:"Mixed",confidence:"Low",summary:"The available indicators point in different directions.",evidence:indicators};
    const accelerating=indicators.filter(item=>item.direction==="accelerating").length;
    const positive=indicators.filter(item=>item.direction==="accelerating"||item.direction==="growing").length;
    if(families.length>=3&&organisations.length>=2&&accelerating>=2)return {label:"Accelerating",confidence:"High",summary:"Multiple independent indicator families show strengthening momentum.",evidence:indicators};
    if(positive>=2)return {label:"Growing",confidence:families.length>=3?"High":"Medium",summary:"Independent indicators support a growing market.",evidence:indicators};
    if(indicators.every(item=>item.direction==="contracting"))return {label:"Contracting",confidence:families.length>=3?"High":"Medium",summary:"Independent indicators point to weakening demand.",evidence:indicators};
    return {label:"Stable",confidence:"Medium",summary:"The available indicators do not show a clear directional shift.",evidence:indicators};
  }

  function isOfficialFunding(item={}){
    if(item.official===true)return true;
    try{return /(^|\.)(europa\.eu|ec\.europa\.eu|gov\.|government\.|eu$)/i.test(new URL(item.url).hostname);}catch{return false;}
  }
  function classifyFunding(results=[]){
    const active=[],closed=[];
    for(const item of results){
      if(!isOfficialFunding(item))continue;
      const text=`${clean(item.title)} ${clean(item.description)} ${clean(item.text)}`;
      const inferred=/\b(open|applications? (?:are )?open|apply (?:by|before)|deadline)\b/i.test(text)?{name:clean(item.title)||"Official funding programme",status:"open"}:/\b(closed|expired|applications? closed)\b/i.test(text)?{name:clean(item.title)||"Official funding programme",status:"closed"}:null;
      const funding=item.funding||inferred;if(!funding)continue;
      const record={...funding,source:evidenceItem(item)};
      const status=clean(funding.status).toLowerCase();
      (status==="open"||status==="active"?active:closed).push(record);
    }
    return {active,closed,summary:active.length?`${active.length} verified active funding ${active.length===1?"programme":"programmes"}.`:"No active official funding programme was verified."};
  }
  function inferredPricing(item={}){
    if(item.pricing)return item.pricing;
    const text=`${clean(item.title)} ${clean(item.description)} ${clean(item.text)}`;
    const euro=text.match(/(?:€\s*([\d,.]+)|([\d,.]+)\s*EUR)\s*(?:\/|per\s+)?(hour|hr|day|project)?/i);
    if(!euro)return null;
    const amount=Number(String(euro[1]||euro[2]).replace(/,/g,""));if(!Number.isFinite(amount))return null;
    const rawUnit=clean(euro[3]||"").toLowerCase();const unit=/^(hour|hr)$/.test(rawUnit)?"hour":rawUnit;
    return unit?{amount,currency:"EUR",unit}:null;
  }
  function classifyPricing(results=[]){
    const examples=results.map(item=>({item,pricing:inferredPricing(item)})).filter(({pricing})=>pricing&&Number.isFinite(Number(pricing.amount))).map(({item,pricing})=>({amount:Number(pricing.amount),currency:clean(pricing.currency).toUpperCase(),unit:clean(pricing.unit).toLowerCase(),source:evidenceItem(item)}));
    const keys=unique(examples.map(item=>`${item.currency}/${item.unit}`));
    const range=examples.length>=2&&keys.length===1?{minimum:Math.min(...examples.map(item=>item.amount)),maximum:Math.max(...examples.map(item=>item.amount)),currency:examples[0].currency,unit:examples[0].unit}:null;
    return {examples,range,summary:range?`Observed range: ${range.minimum}–${range.maximum} ${range.currency} per ${range.unit}.`:examples.length?"Pricing examples were found, but there is not enough comparable evidence for a reliable range.":"No comparable public pricing evidence was verified."};
  }
  function categoryEvidence(results,category){return results.filter(item=>clean(item.researchCategory)===category).map(evidenceItem);}
  function buildPack(results=[]){
    const list=Array.isArray(results)?results:[];
    const assessed=assessEvidence(list);const structured=extractStructuredEvidence(assessed.results);
    return {
      version:2,generatedAt:new Date().toISOString(),quality:buildQualityGate(assessed.results,{mode:"deep"}),structured,
      direction:classifyDirection(assessed.results.filter(item=>clean(item.researchCategory)==="direction"||item.direction||item.indicatorFamily)),
      competition:{summary:"Use the cited sources to compare visible competitors, positioning and underserved segments.",evidence:categoryEvidence(assessed.results,"competition")},
      funding:classifyFunding(assessed.results.filter(item=>clean(item.researchCategory)==="funding"||item.funding)),
      pricing:classifyPricing(assessed.results.filter(item=>clean(item.researchCategory)==="pricing"||item.pricing)),
      demand:{summary:"Prioritise recurring buyer needs that are supported by current evidence.",evidence:categoryEvidence(assessed.results,"commercial")},
      advice:{focus:["Lead with the strongest verified demand signal.","Use evidence as context, not as a claim about the buyer."],resistance:["Avoid overstating market growth or funding availability.","Expect buyers to ask for proof, timing and commercial relevance."]}
    };
  }
  function normalizePack(value){return value&&(value.version===1||value.version===2)?value:null;}
  return {buildPack,normalizePack,classifyDirection,classifyFunding,classifyPricing,assessEvidence,selectDiverseEvidence,extractStructuredEvidence,buildQualityGate,buildAdaptivePlan,scoreEvidence};
});
