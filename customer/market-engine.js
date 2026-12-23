(function(root,factory){
  const api=factory();
  if(typeof module!=="undefined"&&module.exports)module.exports=api;
  if(root)root.LeadIntelMarket=api;
})(typeof globalThis!=="undefined"?globalThis:this,function(){
  "use strict";
  const Monitoring=typeof module==='object'&&module.exports?require('./monitoring-model.js'):globalThis.LeadIntelMonitoringModel;
  const EvidencePolicy=typeof module==='object'&&module.exports?require('./evidence-policy.js'):globalThis.LeadIntelEvidencePolicy;

  const DEFAULT_MARKET_STATE=Object.freeze({
    icps:[],opportunityAutoActivationRunId:"",signals:[],deletedSignalIds:[],lastRemovedSignal:null,researchQueries:[],researchResults:[],opportunities:[],researchQuality:null,
    researchStatus:"idle",researchSourceStatus:{openai:"idle",firecrawl:"idle",gemini:"idle"},researchVerification:{status:"idle",provider:"none",role:"verification",webSearch:false,reason:"",summary:"",disagreements:[],missingEvidence:[],verifiedAt:""},researchProgress:{completed:0,total:0},researchErrors:[],lastResearchAt:"",researchMode:"quick",researchSourceTypes:["news"],researchSourceTypesCustomized:false,researchCustomSources:[],researchInstructions:"",researchHistory:[],researchSignalGaps:[],marketConditions:null,monitoring:{enabled:false,frequency:"weekly",researchDepth:"deep",minimumScore:70,sourceTypes:["news","jobs","investments","company"],signalIds:[],customSources:[]},strategyApproved:false,strategyApprovedAt:""
  });

  const RESEARCH_MODES=Object.freeze({
    quick:Object.freeze({maxQueries:4,resultsPerQuery:5,maxStoredResults:20}),
    deep:Object.freeze({maxQueries:12,resultsPerQuery:8,maxStoredResults:80}),
    intelligence:Object.freeze({maxQueries:24,resultsPerQuery:10,maxStoredResults:200})
  });
  function researchRuntimePolicy(mode="quick"){
    const requestTimeoutMs=mode==="intelligence"?45000:mode==="deep"?35000:30000;
    return {requestTimeoutMs,openAiTimeoutMs:120000,concurrency:3};
  }
  const SOURCE_TYPES=Object.freeze({
    news:"news announcement expansion relocation modernisation",
    tenders:"tender procurement public procurement contract",
    jobs:"hiring vacancies recruitment growth",
    investments:"investment expansion funding construction development",
    company:"official company website project reference case study",
    registries:"business registry annual report financial results"
  });
  const SOURCE_TYPES_LV=Object.freeze({
    news:"ziņas paziņojums paplašināšana pārcelšanās modernizācija",
    tenders:"iepirkums publiskais iepirkums līgums",
    jobs:"vakances darbinieku piesaiste komandas izaugsme",
    investments:"investīcijas paplašināšana finansējums būvniecība attīstība",
    company:"uzņēmuma oficiālā vietne projekts atsauksme pieredze",
    registries:"uzņēmumu reģistrs gada pārskats finanšu rezultāti"
  });

  function clean(value){return String(value??"").replace(/\s+/g," ").trim();}
  function clamp(value,min,max,fallback=min){const n=Number(value);return Number.isFinite(n)?Math.max(min,Math.min(max,n)):fallback;}
  function slug(value){return clean(value).toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"")||"item";}
  function splitList(value){
    if(Array.isArray(value))return [...new Set(value.map(clean).filter(Boolean))];
    return [...new Set(String(value??"").split(/\n|;|\|/).map(clean).filter(Boolean))];
  }
  function normalizeUrl(value){try{const url=new URL(clean(value));return ["http:","https:"].includes(url.protocol)?url.href:"";}catch{return "";}}
  function canonicalUrl(value){
    try{
      const url=new URL(clean(value));if(!["http:","https:"].includes(url.protocol))return "";
      url.hash="";for(const key of [...url.searchParams.keys()])if(/^(utm_.+|fbclid|gclid|msclkid)$/i.test(key))url.searchParams.delete(key);url.searchParams.sort();url.hostname=url.hostname.toLowerCase();url.pathname=url.pathname.replace(/\/+$/,"")||"/";
      return url.pathname==="/"&&!url.search?url.origin:url.href;
    }catch{return "";}
  }
  function normalizeProviders(value){
    const allowed=new Set(["openai","anthropic","gemini","firecrawl","scrapling","perplexity"]),seen=new Set();
    const input=Array.isArray(value)?value:[value];
    input.map(item=>clean(item).toLowerCase()).filter(item=>allowed.has(item)).forEach(item=>seen.add(item));
    return ["openai","anthropic","gemini","firecrawl","scrapling","perplexity"].filter(item=>seen.has(item));
  }
  function priorityWeight(priority){return /^high$/i.test(clean(priority))?9:/^medium$/i.test(clean(priority))?7:/^low$/i.test(clean(priority))?5:6;}
  function defaultKeywords(signal){
    const name=clean(signal?.name).replace(/\bor\b/gi,";").replace(/\band\b/gi,";");
    return [...new Set(name.split(/;|,/).map(clean).filter(Boolean))].join("; ");
  }
  function effectiveResearchMarkets(profile={}){
    const expanded=splitList(profile.researchMarkets);
    if(expanded.length)return expanded;
    const selected=splitList(profile.targetMarkets);
    return selected.length?selected:splitList(profile.currentMarkets);
  }

  function isLv(language){return String(language||'en').toLowerCase()==='lv';}

  function strategyActivationRequirement(state={},targetingConfirmed=false){
    const task=(step,id,reason)=>({available:false,target:'prerequisite',step,id,reason,action:'Complete previous step'});
    if(!splitList(state.targetMarkets).length)return task(1,'target-country','Choose a target country before enabling this profile or signal.');
    if(!state.profile)return task(2,'analyze-company','Analyze your company before enabling this profile or signal.');
    if(!targetingConfirmed)return task(2,'confirm-targeting','Complete and confirm your targeting answers before enabling this profile or signal.');
    if(!state.approved)return task(3,'approve-profile','Review and approve your profile before enabling this profile or signal.');
    return null;
  }

  function profilePurposeHeadline(icp={},profile={},market={}){
    const phrase=value=>clean(value).split(/[;\n]|[.!?](?:\s|$)/)[0].trim().replace(/[.!?]+$/,'');
    const offer=phrase(icp.offers||profile.priorityOffers);
    const buyers=offer?`potential buyers for ${offer}`:'potential buyers for your offer';
    if(icp.type==='trigger-led'){
      const configured=Array.isArray(market.signals)&&market.signals.length;
      const signal=phrase(configured?market.signals.find(row=>row.active!==false)?.name:profile.buyingTriggers);
      return signal?`Find ${buyers} through buying signals such as ${signal}.`:`Find ${buyers} by checking relevant company changes for demand.`;
    }
    if(icp.type==='opportunity-led')return `Find ${buyers} through researched commercial opportunities beyond your core customer profile.`;
    if(['lookalike','lookalike-led'].includes(icp.type))return `Find ${buyers} among companies similar to your active reference customers.`;
    const target=phrase(icp.description||profile.idealCustomer);
    return target?`Find ${buyers} among ${target}.`:`Find ${buyers} that match your approved customer criteria.`;
  }

  function buildIcpCandidates(profile={},language='en',referenceModel=undefined){
    const activeReferences=referenceModel?.active?(referenceModel.dna?.referenceProfiles||referenceModel.referenceProfiles||[]).map(item=>clean(item.companyName)).filter(Boolean):[];
    const anchors=referenceModel===undefined?clean(profile.lookalikeCustomers):[...new Set(activeReferences)].join('; ');
    const lv=isLv(language);
    const targetMarkets=clean(profile.targetMarkets)||splitList(profile.currentMarkets).join("; ")||"Priority markets not yet defined";
    const common={
      targetMarkets,
      buyerRoles:clean(profile.decisionMakers),
      value:clean(profile.opportunityValue),
      exclusions:clean(profile.exclusions),
      offers:clean(profile.priorityOffers),
      active:true
    };
    const result=[{
      id:"icp-core",type:"core",name:lv?"Pamata ideālā klienta profils":"Core ICP",...common,
      description:clean(profile.idealCustomer)||(lv?"Uzņēmumi, kas atbilst apstiprinātajai ideālā klienta definīcijai.":"Companies matching the approved ideal-customer definition."),
      rationale:lv?`Tieši atspoguļo apstiprināto ideālā klienta profilu, pircēju lomas, prioritāros piedāvājumus un komerciālo vērtību tirgos: ${targetMarkets}.`:`Directly reflects the approved ideal customer, buying roles, priority offers and commercial value for ${targetMarkets}.`
    }];
    result.push({
      id:"icp-lookalike",type:"lookalike",name:lv?"Līdzīgo uzņēmumu profils":"Lookalike ICP",...common,active:Boolean(anchors),
      description:!anchors?(lv?"Pievienojiet un aktivizējiet atsauces klientu, lai meklētu līdzīgus uzņēmumus.":"Add and activate a reference customer to find similar companies."):lv?`Uzņēmumi ar līdzīgām darbības pazīmēm kā ${anchors}.`:`Companies with business characteristics similar to ${anchors}.`,
      rationale:!anchors?(lv?"Aktivizējiet atsauces klientu, lai noteiktu komerciālos atskaites punktus.":"Activate a reference customer to establish commercial anchors."):lv?`Izmantot ${anchors} kā komerciālos atskaites punktus un meklēt līdzīgas organizācijas tirgos: ${targetMarkets}.`:`Use ${anchors} as commercial anchors, then look for similar organizations in ${targetMarkets}.`
    });
    result.push({
      id:"icp-trigger-led",type:"trigger-led",name:lv?"Pirkšanas signālos balstīts profils":"Trigger-led ICP",...common,
      description:lv?"Uzņēmumi, kas atbilst pamata profilam un pašlaik uzrāda atbilstošus pirkšanas signālus.":`Companies that fit the core profile and are currently showing relevant buying signals.`,
      rationale:lv?`Prioritizēt organizācijas, kurās pašlaik ir novērojams: ${clean(profile.buyingTriggers)||"atbilstošs pirkšanas signāls"}.`:`Prioritize organizations where ${clean(profile.buyingTriggers)||"a relevant buying trigger"} is visible now.`
    });
    return result;
  }

  // Project saved strategy settings into runtime context without mutating the source profile.
  function effectiveTargetingProfile(profile={},market={}){
    const configured=Array.isArray(market.icps)&&market.icps.length>0;
    const active=(market.icps||[]).filter(item=>item.active!==false);
    const merge=field=>[...new Set(active.map(item=>clean(item[field])).filter(Boolean))].join('; ');
    const result={...profile};
    if(market.priorityBuyerRole)result.priorityBuyerRole=market.priorityBuyerRole;
    if(market.campaignRequirements)result.campaignRequirements=market.campaignRequirements;
    Object.assign(result,salesRouteSetting(market));
    if(configured){
      for(const [field,key] of Object.entries({idealCustomer:'description',targetMarkets:'targetMarkets',decisionMakers:'buyerRoles',priorityOffers:'offers',opportunityValue:'value'})){
        result[field]=active.length?(merge(key)||profile[field]||''):'';
      }
      if(!active.length){result.researchMarkets=[];result.currentMarkets=[];}
      else if(splitList(result.targetMarkets).map(value=>value.toLowerCase()).sort().join('|')!==splitList(profile.targetMarkets).map(value=>value.toLowerCase()).sort().join('|'))result.researchMarkets=splitList(result.targetMarkets);
      result.exclusions=[...new Map([profile.exclusions,merge('exclusions')].flatMap(value=>String(value||'').split(/[;\n]+/).map(clean)).filter(Boolean).map(value=>[value.toLowerCase(),value])).values()].join('; ');
      if(!active.some(item=>['lookalike','lookalike-led'].includes(item.type)||item.id==='icp-reference-lookalike')){
        result.lookalikeCustomers='';result.referenceSimilarityModel=null;
      }
    }
    if(Array.isArray(market.signals))result.buyingTriggers=market.signals.filter(item=>item.active!==false).map(item=>clean(item.keywords||item.name)).filter(Boolean).join('; ');
    return result;
  }

  function normalizeSignal(signal={}){
    return {
      id:clean(signal.id)||`signal-${slug(signal.name)}`,
      name:clean(signal.name)||"Unnamed signal",
      active:signal.active!==false,
      priority:["High","Medium","Low"].includes(clean(signal.priority))?clean(signal.priority):"Medium",
      weight:clamp(signal.weight,1,10,priorityWeight(signal.priority)),
      keywords:clean(signal.keywords)||defaultKeywords(signal),
      reason:clean(signal.reason)||"Customer-defined commercial trigger."
    };
  }

  function normalizeSignals(profileSignals=[],savedSignals=[],deletedSignalIds=[],{suggestionsOnly=false}={}){
    const deleted=new Set(deletedSignalIds||[]);
    const savedMap=new Map((savedSignals||[]).map(item=>[clean(item?.id),item]));
    const result=[];
    for(const seed of (profileSignals||[]).slice(0,5)){
      const id=clean(seed?.id)||`signal-${slug(seed?.name)}`;
      if(!deleted.has(id))result.push(normalizeSignal({...seed,id,...(suggestionsOnly?{active:false}:{}),...(savedMap.get(id)||{})}));
      savedMap.delete(id);
    }
    for(const saved of savedMap.values()){
      if(!deleted.has(clean(saved?.id))&&clean(saved?.id).startsWith("custom-"))result.push(normalizeSignal(saved));
    }
    return result.slice(0,20);
  }

  function removeSignal(market={},id){
    const next=normalizeMarketState(market),index=next.signals.findIndex(item=>item.id===id);
    if(index<0)return next;
    next.lastRemovedSignal={signal:next.signals[index],index};
    next.deletedSignalIds=[...new Set([...next.deletedSignalIds,id])];
    next.signals.splice(index,1);next.strategyApproved=false;next.strategyApprovedAt="";
    return next;
  }
  function restoreRemovedSignal(market={}){
    const next=normalizeMarketState(market),removed=next.lastRemovedSignal;
    if(!removed||next.signals.length>=20)return next;
    next.deletedSignalIds=next.deletedSignalIds.filter(id=>id!==removed.signal.id);
    if(!next.signals.some(item=>item.id===removed.signal.id))next.signals.splice(Math.min(removed.index,next.signals.length),0,removed.signal);
    next.lastRemovedSignal=null;next.strategyApproved=false;next.strategyApprovedAt="";
    return next;
  }

  function isTenderSignal(signal={}){
    return /tender|procurement|iepirkum|тендер|закуп|сатып\s+алу/i.test(`${clean(signal.name)} ${clean(signal.keywords)}`);
  }
  function hasActiveTenderSignal(signals=[]){return (signals||[]).some(signal=>signal.active!==false&&isTenderSignal(signal));}
  function filterResearchSourceTypes(sourceTypes=[],signals=[]){
    const selected=splitList(sourceTypes).filter(type=>SOURCE_TYPES[type]).slice(0,6);
    return hasActiveTenderSignal(signals)?selected:selected.filter(type=>type!=="tenders");
  }

  function addCustomSignal(signals=[],input={}){
    const name=clean(input.name);
    if(signals.length>=20)return {signals:[...signals],added:false,error:"You can use up to 20 signals. Remove one before adding another."};
    if(!name)return {signals:[...signals],added:false,error:"Signal name is required"};
    const normalizedName=name.toLowerCase();
    if((signals||[]).some(item=>clean(item.name).toLowerCase()===normalizedName))return {signals:[...signals],added:false,error:"Signal already exists"};
    const item=normalizeSignal({
      id:`custom-${slug(name)}-${Date.now().toString(36).slice(-5)}`,
      name,active:true,priority:clean(input.priority)||"Medium",weight:input.weight,keywords:input.keywords,reason:"Customer-added signal."
    });
    return {signals:[...signals,item].slice(0,20),added:true,error:""};
  }

  function researchOptions(input){
    if(typeof input==="number")return {mode:"quick",maxQueries:Math.max(1,Math.min(4,input)),sourceTypes:["news"]};
    const mode=RESEARCH_MODES[input?.mode]?input.mode:"quick";const rules=RESEARCH_MODES[mode];
    return {mode,maxQueries:rules.maxQueries,sourceTypes:splitList(input?.sourceTypes).filter(type=>SOURCE_TYPES[type]).slice(0,6)};
  }
  function buildResearchQueries(profile={},signals=[],input={mode:"quick"}){
    const options=researchOptions(input);const limit=options.maxQueries;
    const markets=effectiveResearchMarkets(profile);
    const offers=splitList(profile.priorityOffers).length?splitList(profile.priorityOffers):["commercial opportunity"];
    const allowTenderSignals=options.sourceTypes.includes("tenders");
    const active=(signals||[]).filter(item=>item.active!==false&&(allowTenderSignals||!isTenderSignal(item))).sort((a,b)=>Number(b.weight)-Number(a.weight));
    const signalLimit=options.mode==="intelligence"?12:options.mode==="deep"?8:3;
    const signalTerms=active.slice(0,signalLimit).flatMap(item=>splitList(String(item.keywords||"").replace(/,/g,";")).slice(0,2)).filter(Boolean);
    const marketFocus=clean(profile.marketFocus);
    const results=[];const requested=options.sourceTypes.length?options.sourceTypes:(options.mode==="quick"?["news"]:["news","jobs","investments","company","registries"]);const categories=filterResearchSourceTypes(requested,signals);
    if(!categories.length)return results;
    const combinations=[];
    for(const market of (markets.length?markets:["priority market"]))for(const offer of offers)for(const sourceType of categories)combinations.push({market,offer,sourceType});
    for(let index=0;results.length<limit;index++){
      const base=combinations[index%combinations.length];const cycle=Math.floor(index/combinations.length);const signal=signalTerms[(index+cycle)%Math.max(1,signalTerms.length)]||clean(profile.buyingTriggers)||"business opportunity";
      const sourceTerms=isLv(input.language)?SOURCE_TYPES_LV[base.sourceType]:SOURCE_TYPES[base.sourceType];
      const query=[base.market,base.offer,marketFocus,clean(profile.idealCustomer),signal,sourceTerms,clean(input.instructions),new Date().getUTCFullYear()].filter(Boolean).join(" ");
      if(results.some(item=>item.query===query)){
        if(index>limit*4)break;
        continue;
      }
      results.push({id:`q-${slug(base.market)}-${results.length+1}`,market:base.market,offer:base.offer,sourceType:base.sourceType,query});
    }
    return results;
  }

  const RESEARCH_ALLOCATIONS=Object.freeze({
    deep:Object.freeze({direction:2,competition:1,funding:1,pricing:0,commercial:8}),
    intelligence:Object.freeze({direction:5,competition:4,funding:4,pricing:3,commercial:8})
  });
  const RESEARCH_CATEGORY_INTENTS=Object.freeze({
    direction:["official statistics sector output orders exports growth", "employment vacancies skills demand trend", "investment expansion permits business activity", "business formation insolvency closures trend", "industry outlook forecast demand"],
    competition:["competitors market share industry leaders", "supplier landscape positioning differentiation", "tender participation competing providers", "market concentration underserved segments"],
    funding:["EU Funding and Tenders Portal active calls eligibility deadline", "European Commission grants programmes active calls", "national funding agency grants loans guarantees", "regional development funding active programmes"],
    pricing:["price per hour rates currency service", "project pricing examples quotes", "public procurement contract value unit price"]
  });
  function selectedPlanSources(input={},signals=[]){
    const defaults=input.mode==="quick"?["company","news","investments"]:["news","jobs","investments","company","registries"];
    return filterResearchSourceTypes(input.sourceTypesCustomized===false?defaults:(input.sourceTypes??defaults),signals);
  }
  // Search context is never company qualification. Geography and commercial evidence
  // must be present on the page itself before it can guide another company's search.
  // Who the seller wants to reach in this project. The user's own choice (Setup, Project brief) decides; only when
  // none was made is it read from English words in the profile text, as before the setting existed.
  const SALES_ROUTES=Object.freeze(['direct','partners','both']);
  const PARTNER_KINDS=Object.freeze({distributor:'Importer or distributor',wholesaler:'Wholesaler',dealer:'Dealer or reseller',retail:'Retail chain',agent:'Sales agent or representative',private_label:'Private label buyer',installer:'Installer or service partner',specifier:'Specifier (architect, developer, consultant)'});
  function salesRouteSetting(input={}){
    const route=SALES_ROUTES.includes(input.salesRoute)?input.salesRoute:'';
    if(!route)return {};
    const kinds=route==='direct'?[]:[...new Set((Array.isArray(input.partnerKinds)?input.partnerKinds:[]).filter(kind=>Object.hasOwn(PARTNER_KINDS,kind)))];
    return {salesRoute:route,...(kinds.length?{partnerKinds:kinds}:{})};
  }
  // Step 1 seller type (owner rule 23 Dec 2026: any tailored setup starts in the first step). Unset keeps
  // today's behaviour. It feeds no research by itself; it only lets Step 1 propose a route the user accepts.
  const SELLER_TYPES=Object.freeze({producer:'Producer or manufacturer of goods',service:'Service firm (law, finance, consulting, IT and similar)',project:'Project supplier or contractor'});
  function sellerTypeSetting(input={}){return Object.hasOwn(SELLER_TYPES,input.sellerType)?{sellerType:input.sellerType}:{};}
  function salesRouteSuggestion(input={}){
    if(salesRouteSetting(input).salesRoute)return null;
    const type=sellerTypeSetting(input).sellerType;
    if(type==='producer')return {salesRoute:'both',partnerKinds:['distributor','wholesaler'],reason:'Producers entering a new market usually reach it through importers, distributors or wholesalers as well as direct customers.'};
    if(type==='service')return {salesRoute:'direct',reason:'Service firms usually sell to the client directly.'};
    if(type==='project')return {salesRoute:'direct',reason:'Project suppliers usually sell to the project owner or main contractor directly.'};
    return null;
  }
  // Public pages the user wants watched for new prospects: court lists, procurement notices, job boards. Chosen in
  // Setup (Project brief) and handed to a monitor. It never changes research, scoring or the Strategy approval.
  const SIGNAL_SOURCE_KINDS=Object.freeze({court:'Court cases',procurement:'Public procurement',hiring:'Hiring',custom:'Other public pages'});
  function signalSourcePage(value){
    const text=String(value||'').trim();
    if(!text||text.length>2000||/\s/.test(text))return '';
    try{
      const url=new URL(/^[a-z][a-z0-9+.-]*:/i.test(text)?text:'https://'+text);
      return url.protocol==='https:'&&!url.username&&!url.password&&url.hostname.includes('.')?url.href:'';
    }catch{return '';}
  }
  function signalSourcesSetting(input={}){
    const sources=[];
    for(const item of Array.isArray(input.signalSources)?input.signalSources:[]){
      if(!item||!Object.hasOwn(SIGNAL_SOURCE_KINDS,item.kind)||sources.some(source=>source.kind===item.kind))continue;
      const urls=[...new Set((Array.isArray(item.urls)?item.urls:String(item.urls||'').split(/\n/)).map(signalSourcePage).filter(Boolean))].slice(0,20);
      if(urls.length)sources.push({kind:item.kind,urls});
    }
    return sources.length?{signalSources:sources}:{};
  }
  function channelProject(profile){
    if(profile.salesRoute==='partners'||profile.salesRoute==='both')return true;
    if(profile.salesRoute==='direct')return false;
    return /\b(resell(?:s|er|ers)?|resale|distributors?|importers?|wholesalers?|dealers?|retailers?|private[- ]label)\b/i.test([profile.idealCustomer,profile.campaignRequirements].filter(Boolean).join(' '));
  }
  function normalizeMarketAdvice(advice={}){
    return Object.fromEntries(['quote','observation','tradeoff','question','trigger','search_term'].map(key=>[key,clean(advice[key]).slice(0,key==='quote'?400:300)]).filter(([,value])=>value));
  }
  function commercialTerms(profile){
    const words=value=>(EvidencePolicy?.terms(value)||[]).filter(word=>!['premium','classic','direct','first','sales','brand','brands','private','label','display','large','standard','order','resale','partners','partner','model','models','million'].includes(word));
    const stem=term=>term.replace(/s$/,'');
    const offer=words(profile.priorityOffers),audience=words(profile.idealCustomer);
    const shared=offer.filter(term=>audience.some(word=>stem(word)===stem(term)));
    return {offer:shared.length?shared:offer.slice(0,8),audience,stem};
  }
  const distributionRole=/\b(dealers?|distributors?|importers?|wholesalers?|retailers?|showrooms?|stockists?|resellers?|resells?|private[- ]label|brands we carry)\b/i;
  function marketExample(profile,item,market,terms=commercialTerms(profile)){
    if(!canonicalUrl(item.url)||!EvidencePolicy?.usable(item))return null;
    const usEvidence=/^united states(?: of america)?$/i.test(market)&&/\b(?:USA|U\.S\.(?:A\.)?|US(?=\s+(?:dealer|market|retail|distribut|based|showroom|customer)))/.test([item.title,item.description,item.text].join(' '));
    if(!usEvidence&&!EvidencePolicy.supportsMarketContext(item,market))return null;
    const review=item.verification;
    if(review&&(review.contradiction||['reject','weak'].includes(review.relevance)||review.commercialFit==='weak'))return null;
    const title=clean(item.title);
    if(/\b(?:login|log in|sign.in|job seeker)\b/i.test(title))return null;
    const lines=EvidencePolicy.claimText([item.text,item.description].filter(Boolean).join('\n')).split(/\n+/).map(clean).filter(line=>line.length>=20&&!EvidencePolicy.isResearchBoilerplate(line));
    const channels=channelProject(profile);
    const accepted=review&&['strong','moderate'].includes(review.relevance)&&['strong','moderate'].includes(review.commercialFit);
    const candidates=[];
    for(const line of lines){
      if(/\b(?:not (?:a |an )?(?:verified|measure|evidence)|does not (?:establish|demonstrate|confirm))\b/i.test(line))continue;
      const vocabulary=new Set((EvidencePolicy.terms(line)||[]).map(terms.stem));
      const matches=terms.offer.filter(word=>vocabulary.has(terms.stem(word)));
      const audience=terms.audience.filter(word=>vocabulary.has(terms.stem(word))&&!matches.includes(word));
      const role=channels?line.match(distributionRole)?.[0]:'';
      if(!matches.length||channels&&!role||!channels&&!audience.length&&!accepted)continue;
      if(channels&&/\b(?:not (?:an? |our )?|no longer (?:an? )?|seeking |looking for |recruiting )(?:authorized |authorised |new )?(?:dealers?|distributors?|retailers?|resellers?)\b/i.test(line))continue;
      const traits=[...new Set([...matches.slice(0,3),...(role?[role.toLowerCase()]:audience.slice(0,2))])];
      candidates.push({quote:line.slice(0,430),traits,score:matches.length+Math.min(3,audience.length)});
    }
    const best=candidates.sort((a,b)=>b.score-a.score)[0];
    if(!best)return null;
    const validAdvice=accepted&&review.advice?.quote&&lines.some(line=>line.includes(review.advice.quote))?review.advice:null;
    const traits=[...best.traits];
    if(validAdvice?.search_term&&!traits.includes(validAdvice.search_term.toLowerCase()))traits.push(validAdvice.search_term.toLowerCase());
    return {...best,traits,url:item.url,market,title:title||EvidencePolicy.host(item.url),date:item.date||'',reviewed:Boolean(accepted),advice:validAdvice};
  }
  function companyResearchBrief(profile={},market={}){
    const examples=[],seen=new Set(),terms=commercialTerms(profile);
    if(market.researchContextStale)return {examples};
    const limit={quick:3,deep:4,intelligence:5}[market.researchMode]||3;
    const markets=effectiveResearchMarkets(profile);
    const candidates=[];
    for(const item of market.researchResults||[]){
      if(!item.extractedAt)continue;
      for(const country of markets){
        const example=marketExample(profile,item,country,terms);
        if(example)candidates.push(example);
      }
    }
    candidates.sort((a,b)=>Number(b.reviewed)-Number(a.reviewed)||b.score-a.score);
    for(const example of candidates){
      const host=EvidencePolicy.companyDomain(example.url);
      if(seen.has(host))continue;
      seen.add(host);examples.push(example);
      if(examples.length===limit)break;
    }
    const role=clean(profile.idealCustomer).match(distributionRole)?.[0];
    const profileSearch=!examples.length&&channelProject(profile)&&role&&terms.offer.length?
      [terms.offer.slice(0,3).join(' '),role.toLowerCase(),'product catalogue'].join(' '):'';
    return {examples,profileSearch};
  }

  function buildCommercialResearchPlan(profile={},signals=[],input={},count=4){
    const markets=effectiveResearchMarkets(profile);
    const offers=splitList(profile.priorityOffers).slice(0,3);
    const buyers=splitList(profile.idealCustomer).slice(0,3);
    const sources=selectedPlanSources(input,signals);
    const active=(signals||[]).filter(item=>item.active!==false).filter(item=>!isTenderSignal(item)||sources.includes("tenders")).sort((a,b)=>clamp(b.weight,1,10,6)-clamp(a.weight,1,10,6));
    if(!markets.length||!sources.length||!active.length)return [];
    const intents=isLv(input.language)?["uzņēmuma paziņojums","jauns projekts","piegādātāja iespēja","investīciju paziņojums","uzņēmuma paplašināšana","projektu plāni","oficiāls uzņēmuma atjauninājums"]:["company announcement","new project","supplier opportunity","investment announcement","business expansion","project pipeline","official company update"];
    const planned=[];
    for(let index=0;index<count;index++){
      const market=markets[index%markets.length];
      const offer=compactResearchTerm(offers[index%Math.max(offers.length,1)],6)||"commercial opportunity";
      const buyer=compactResearchTerm(buyers[index%Math.max(buyers.length,1)],4)||"companies";
      const signal=active[index%active.length];
      const terms=splitList(String(signal.keywords||signal.name).replace(/,/g,";"));
      const signalTerm=compactResearchTerm(terms[Math.floor(index/active.length)%Math.max(terms.length,1)],7);
      const sourceType=sources[index%sources.length];
      const sourceTerm=(isLv(input.language)?SOURCE_TYPES_LV:SOURCE_TYPES)[sourceType].split(" ").slice(0,2).join(" ");
      const channel=channelProject(profile);
      const routes={
        company:['dealer locator brands carried catalogue','regional distributor assortment showroom','retailer best sellers competing brands','private label distribution launch'],
        news:['dealer new brand partnership showroom opening','retailer launches new product range'],
        jobs:['specialist retailer category buyer hiring','distributor product manager recruitment'],
        investments:['dealer showroom expansion investment','distributor new warehouse investment'],
        registries:['distributor business register wholesale trade classification','retailer industry association members'],
        tenders:['reseller distribution procurement contracts']
      };
      const family=routes[sourceType]||routes.company;
      const channelTerms=channel?commercialTerms(profile).offer.slice(0,3).join(' '):'';
      const query=channel?[market,channelTerms||offer,family[Math.floor(index/sources.length)%family.length],compactResearchTerm(input.instructions,8)].filter(Boolean).join(" "):[market,offer,compactResearchTerm(buyer,2),signalTerm,intents[index%intents.length],sourceTerm,compactResearchTerm(input.instructions,8),new Date().getUTCFullYear()].filter(Boolean).join(" ");
      planned.push({id:`q-${slug(market)}-commercial-${index+1}`,market,offer,sourceType,researchCategory:"commercial",signalName:clean(signal.name),query});
    }
    return planned;
  }
  function compactResearchTerm(value,maxWords=8){
    return clean(splitList(value)[0]||value).split(/\s+/).slice(0,maxWords).join(" ");
  }
  function buildResearchPlan(profile={},signals=[],input={mode:"quick"}){
    const mode=RESEARCH_MODES[input?.mode]?input.mode:"quick";
    if(mode==="quick")return buildCommercialResearchPlan(profile,signals,input,RESEARCH_MODES.quick.maxQueries);
    const allocation=RESEARCH_ALLOCATIONS[mode];
    const markets=effectiveResearchMarkets(profile);if(!markets.length)return [];
    const offer=compactResearchTerm(profile.priorityOffers,6)||"commercial opportunity";
    const context=new Date().getUTCFullYear();
    const selectedSources=selectedPlanSources(input,signals);if(!selectedSources.length)return [];
    const allowTenders=selectedSources.includes("tenders")&&hasActiveTenderSignal(signals);
    const planned=[];
    for(const category of ["direction","competition","funding","pricing"]){
      const intents=RESEARCH_CATEGORY_INTENTS[category];
      for(let index=0;index<allocation[category];index++){
        const market=markets[index%markets.length];
        const outsideEU=!/^(?:austria|belgium|bulgaria|croatia|cyprus|czechia|czech republic|denmark|estonia|finland|france|germany|greece|hungary|ireland|italy|latvia|lithuania|luxembourg|malta|netherlands|poland|portugal|romania|slovakia|slovenia|spain|sweden|european union|eu)$/i.test(market);
        const partner=channelProject(profile);
        const channelIntents={direction:["specialist retailers product assortment","trade association distribution channels","store openings showroom expansion","dealer survey purchasing preferences","category demand trend"],competition:["brands carried dealer catalogues","dealer locator competing brands","dealer support service warranty","regional retail assortment"],funding:["dealer investment new showrooms","retailer expansion distribution facilities","distributor investments","new sales locations"],pricing:["retail catalogue published prices","comparable product dealer price","dealer display terms"]};
        const rawIntent=partner?channelIntents[category][index%channelIntents[category].length]:category==="funding"&&outsideEU?["national investment agency active programmes","local grants eligibility","industry investment announcements","regional development funding"][index%4]:intents[index%intents.length];
        const intent=allowTenders?rawIntent:rawIntent.replace(/EU Funding and Tenders Portal/g,"EU Funding grants portal").replace(/tender participation/g,"supplier participation").replace(/public procurement/g,"published supplier");
        const variation=index>=intents.length?`follow-up ${index+1}`:"";
        const preferred=category==="funding"?"investments":category==="direction"?"registries":"news";
        const sourceType=selectedSources.includes(preferred)?preferred:selectedSources[0]||"news";
        planned.push({id:`q-${slug(market)}-${category}-${index+1}`,market,offer,sourceType,researchCategory:category,query:[market,partner?(commercialTerms(profile).offer.slice(0,3).join(" ")||offer):offer,context,intent,variation,compactResearchTerm(input.instructions,8)].filter(Boolean).join(" ")});
      }
    }
    planned.push(...buildCommercialResearchPlan(profile,signals,input,allocation.commercial-(input.reserveFollowUps===true?(mode==="intelligence"?4:2):0)));
    return planned.slice(0,RESEARCH_MODES[mode].maxQueries);
  }

  function buildSuggestedSources(profile={},signals=[],sourceTypes=[],language="en"){
    const lv=isLv(language);const markets=effectiveResearchMarkets(profile).join(" ").toLowerCase();
    if(!/latvia|latvija|baltic|baltija/.test(markets))return [];
    const catalog={
      news:[
        {url:"https://www.lsm.lv/",name:"LSM",reason:lv?"Latvijas sabiedrisko mediju ziņas par uzņēmumiem, attīstības projektiem un reģioniem.":"Latvian public-media reporting on companies, development projects and regions."},
        {url:"https://www.db.lv/",name:"Dienas Bizness",reason:lv?"Uzņēmējdarbības ziņas par paplašināšanos, investīcijām un vadības izmaiņām.":"Business news covering expansion, investment and leadership changes."}
      ],
      jobs:[
        {url:"https://www.cv.lv/",name:"CV.lv",reason:lv?"Vakances var atklāt komandu pieaugumu, jaunas struktūrvienības un telpu vajadzības.":"Vacancies can reveal team growth, new units and workplace needs."},
        {url:"https://www.visidarbi.lv/",name:"VisiDarbi",reason:lv?"Plašāks Latvijas vakanču pārklājums izaugsmes signālu pārbaudei.":"Broader Latvian vacancy coverage for validating growth signals."}
      ],
      investments:[
        {url:"https://www.liaa.gov.lv/",name:"LIAA",reason:lv?"Investīciju, eksporta, ražošanas attīstības un biznesa projektu informācija.":"Information on investment, exports, manufacturing growth and business projects."},
        {url:"https://www.altum.lv/",name:"ALTUM",reason:lv?"Finansējuma programmas un projektu ziņas var norādīt uz gaidāmiem ieguldījumiem.":"Funding programmes and project news can signal upcoming investment."}
      ],
      company:[
        {url:"https://www.firmas.lv/",name:"Firmas.lv",reason:lv?"Uzņēmumu profili palīdz pārbaudīt darbības nozari, mērogu un saistīto informāciju.":"Company profiles help validate sector, scale and related information."}
      ],
      registries:[
        {url:"https://info.ur.gov.lv/",name:"Latvijas Uzņēmumu reģistrs",reason:lv?"Oficiāla juridiskā un reģistrācijas informācija uzņēmumu pārbaudei.":"Official legal and registration information for company validation."},
        {url:"https://data.gov.lv/",name:"Latvijas Atvērto datu portāls",reason:lv?"Publiskas datu kopas tirgus un uzņēmumu faktu papildināšanai.":"Public datasets for enriching market and company facts."}
      ],
      tenders:[]
    };
    return filterResearchSourceTypes(sourceTypes,signals).flatMap(type=>(catalog[type]||[]).map(item=>({...item,type}))).slice(0,10);
  }

  function buildResearchRecommendations(profile={},signals=[],sourceTypes=[],language="en"){
    const lv=isLv(language);const markets=effectiveResearchMarkets(profile);const market=markets[0]|| (lv?"izvēlētajā tirgū":"the selected market");
    const active=(signals||[]).filter(item=>item.active!==false).sort((a,b)=>Number(b.weight)-Number(a.weight));const signal=clean(active[0]?.name||profile.buyingTriggers)||(lv?"pirkšanas signālus":"buying signals");
    const offers=clean(profile.priorityOffers)||(lv?"prioritāro piedāvājumu":"priority offer");
    const reasons={
      news:lv?`Meklēt ziņas par ${market}, jo šis tirgus var atklāt paplašināšanos, pārcelšanos vai citus notikumus, kuros var būt vajadzīgs ${offers}.`:`Search news about ${market} because this market can reveal expansion, relocation and other events that may create demand for the ${offers}.`,
      tenders:lv?`Pārbaudīt iepirkumus ${market}, jo tie var norādīt uz konkrētu un laika ziņā aktuālu iegādes vajadzību.`:`Check tenders in ${market} because they can reveal a concrete, time-bound buying need.`,
      jobs:lv?`Meklēt darbā pieņemšanu ${market}, jo jaunas komandas vai vadības lomas bieži norāda uz izaugsmi un jaunu telpu vajadzībām.`:`Search hiring activity in ${market} because new teams or leadership roles can indicate growth and workplace needs.`,
      investments:lv?`Pārbaudīt ieguldījumus ${market}, jo finansējums, būvniecība un modernizācija var radīt lielākas komerciālas iespējas.`:`Check investments in ${market} because funding, construction and modernization can create larger commercial opportunities.`,
      company:lv?`Pārbaudīt uzņēmumu vietnes, lai salīdzinātu oficiālus paziņojumus, projektus un piedāvājuma atbilstību.`:`Check company websites to compare official announcements, projects and offer fit.`,
      registries:lv?`Pārbaudīt reģistrus un gada pārskatus, lai novērtētu uzņēmuma esamību, mērogu un darbības stabilitāti.`:`Check registries and annual reports to validate company existence, scale and operating stability.`
    };
    return (splitList(sourceTypes).filter(type=>reasons[type]).slice(0,6)).map(type=>({type,label:type[0].toUpperCase()+type.slice(1),reason:reasons[type],signal}));
  }

  function normalizeResearchExecution(value){
    if(!value||typeof value!=="object"||value.version!==1||!clean(value.runId))return null;
    const statuses=new Set(["planned","not_run","running","zero_results","complete","partial","failed","unavailable","cancelled"]);
    const runStatuses=new Set([...statuses,"partial","error"]);
    const providers=new Set(["ai","openai","anthropic","firecrawl","gemini","scrapling","perplexity"]);
    const stages=new Set(["discovery","custom_source","extraction","extraction_batch","verification","market_sizing"]);
    const integer=(input,maximum=Number.MAX_SAFE_INTEGER)=>Number.isFinite(Number(input))?Math.min(maximum,Math.max(0,Math.floor(Number(input)))):0;
    const timestamp=input=>integer(input,8640000000000000);
    return {version:1,runId:clean(value.runId).slice(0,160),mode:RESEARCH_MODES[value.mode]?value.mode:"quick",startedAt:timestamp(value.startedAt),deadlineAt:timestamp(value.deadlineAt),...(Object.prototype.hasOwnProperty.call(value,"completedAt")?{completedAt:timestamp(value.completedAt)}:{}),status:runStatuses.has(value.status)?value.status:"unavailable",...(Object.prototype.hasOwnProperty.call(value,"stopReason")?{stopReason:clean(value.stopReason).slice(0,300)}:{}),receipts:(Array.isArray(value.receipts)?value.receipts:[]).slice(0,100).map(item=>({provider:providers.has(item?.provider)?item.provider:"unknown",stage:stages.has(item?.stage)?item.stage:"unknown",query:clean(item?.query).slice(0,500),status:statuses.has(item?.status)?item.status:"not_run",...(Object.prototype.hasOwnProperty.call(item||{},"reason")?{reason:clean(item.reason).slice(0,300)}:{}),attempt:integer(item?.attempt),startedAt:timestamp(item?.startedAt),completedAt:timestamp(item?.completedAt),resultCount:integer(item?.resultCount)}))};
  }
  function normalizeMonitoring(value={}){
    const frequency=["daily","weekly","monthly"].includes(value.frequency)?value.frequency:"weekly";
    const sourceTypes=splitList(value.sourceTypes).filter(type=>SOURCE_TYPES[type]).slice(0,6);
    return {revision:Number.isFinite(Number(value.revision))?Math.max(0,Math.min(Number.MAX_SAFE_INTEGER,Math.floor(Number(value.revision)))):0,enabled:Boolean(value.enabled),frequency,researchDepth:value.researchDepth==="quick"?"quick":"deep",minimumScore:clamp(value.minimumScore,1,100,70),sourceTypes:Array.isArray(value.sourceTypes)||sourceTypes.length?sourceTypes:["news","jobs","investments","company"],signalIds:splitList(value.signalIds).slice(0,20),customSources:splitList(value.customSources).map(normalizeUrl).filter(Boolean).slice(0,20),lastRunAt:clean(value.lastRunAt),nextRunAt:clean(value.nextRunAt),workflow:Monitoring.normalizeWorkflow(value.workflow)};
  }
  function appendResearchHistory(history=[],run={}){
    const item={id:clean(run.id)||`research-${Date.now()}`,mode:RESEARCH_MODES[run.mode]?run.mode:"quick",status:["complete","partial","error"].includes(run.status)?run.status:"error",sourceCount:Math.max(0,Number(run.sourceCount)||0),queryCount:Math.max(0,Number(run.queryCount)||0),completedAt:clean(run.completedAt)||new Date().toISOString()};
    return [item,...(Array.isArray(history)?history:[]).filter(existing=>clean(existing?.id)!==item.id)].slice(0,20);
  }

  function getMarketJourneyState(value={}){
    const researched=Boolean(clean(value.lastResearchAt))&&["complete","partial"].includes(value.researchStatus);
    const active=researched&&Boolean(value.strategyApproved);
    const running=value.researchStatus==="running";
    const failed=value.researchStatus==="error";
    return {
      stage:active?"active":researched?"review":"research",
      researched,
      showScore:researched,
      showActivation:true,
      activationEnabled:researched,
      activationLabel:researched?"Continue to Companies →":running?"Research in Progress…":failed?"Retry Market Research First":"Complete Market Research First",
      showMonitoring:active,
      researchLabel:researched?"Rerun market research":"Run quick research"
    };
  }

  function normalizeSearchResults(payload={},queryMeta={},sourceProvider=""){
    const raw=Array.isArray(payload?.data)?payload.data:Array.isArray(payload?.data?.web)?payload.data.web:Array.isArray(payload?.web)?payload.web:Array.isArray(payload?.results)?payload.results:[];
    return raw.slice(0,8).map(item=>{
      const url=canonicalUrl(item?.url||item?.link||"");
      if(!url||(EvidencePolicy&&!EvidencePolicy.usable(item)))return null;
      const description=clean(item?.description||item?.snippet||"");
      const body=clean(item?.markdown||item?.content||item?.text||description);
      return {
        queryId:clean(queryMeta.id),market:clean(queryMeta.market),query:clean(queryMeta.query),researchCategory:clean(queryMeta.researchCategory)||"commercial",
        url,title:clean(item?.title)||new URL(url).hostname,description,
        text:body.slice(0,5000),...(EvidencePolicy?.publication(item)||{date:clean(item?.date)}),
        sourceProviders:normalizeProviders([...(Array.isArray(item?.sourceProviders)?item.sourceProviders:[]),sourceProvider]),extractedBy:clean(item?.extractedBy),extractedAt:clean(item?.extractedAt),qualityScore:Math.max(0,Math.min(100,Number(item?.qualityScore)||0)),sourceClass:clean(item?.sourceClass),...(item?.evidenceKind?{evidenceKind:item.extractedAt?"source_excerpt":clean(item.evidenceKind).slice(0,40)}:{})
      };
    }).filter(Boolean);
  }

  function mergeResearchResults(...groups){
    const merged=new Map();
    for(const item of groups.flatMap(group=>Array.isArray(group)?group:[])){
      const url=canonicalUrl(item?.url);if(!url)continue;
      const next={
        queryId:clean(item?.queryId),market:clean(item?.market),query:clean(item?.query),researchCategory:clean(item?.researchCategory)||"commercial",url,
        title:clean(item?.title),description:clean(item?.description),text:String(item?.text||"").slice(0,12000),date:clean(item?.date),dateSource:clean(item?.dateSource),
        sourceProviders:normalizeProviders(item?.sourceProviders),extractedBy:clean(item?.extractedBy),extractedAt:clean(item?.extractedAt),qualityScore:Math.max(0,Math.min(100,Number(item?.qualityScore)||0)),sourceClass:clean(item?.sourceClass),...(item?.evidenceKind?{evidenceKind:item.extractedAt?"source_excerpt":clean(item.evidenceKind).slice(0,40)}:{}),...(item?.verification?{verification:{...item.verification}}:{})
      };
      const current=merged.get(url);
      if(!current){merged.set(url,next);continue;}
      current.queryId=current.queryId||next.queryId;current.market=current.market||next.market;current.query=current.query||next.query;
      current.title=current.title||next.title;current.description=current.description||next.description;
      const richer=next.text.trim().length>current.text.trim().length;
      // A successful page read is source evidence even when shorter than a
      // search summary. Later snippets must not replace that extracted body.
      const currentExtracted=Boolean(current.extractedAt&&current.text.trim()),nextExtracted=Boolean(next.extractedAt&&next.text.trim());
      const replaceText=next.text.trim().length>0&&((nextExtracted&&!currentExtracted)||(nextExtracted===currentExtracted&&richer));
      if(replaceText){current.text=next.text;if(next.extractedAt){current.title=next.title||current.title;current.description=next.description||current.description;}}
      if(!current.date&&next.date){current.date=next.date;current.dateSource=next.dateSource;}
      if(next.verification&&(!current.verification||next.verification.contradiction||next.verification.relevance==="reject"))current.verification={...next.verification};
      current.sourceProviders=normalizeProviders([...(current.sourceProviders||[]),...(next.sourceProviders||[])]);
      if(replaceText){if(next.evidenceKind)current.evidenceKind=next.evidenceKind;current.extractedBy=next.extractedBy;current.extractedAt=next.extractedAt;}current.qualityScore=Math.max(current.qualityScore||0,next.qualityScore||0);current.sourceClass=next.sourceClass||current.sourceClass;
    }
    return [...merged.values()];
  }

  function publicationTimestamp(item={}){return /detect|scrap|retriev|access|last.?seen|extract/i.test(clean(item.dateSource))?NaN:Date.parse(item.date);}
  function recentScore(evidence){
    if(!evidence.length)return 6;
    const now=Date.now();
    const ages=evidence.map(publicationTimestamp).filter(ts=>Number.isFinite(ts)&&ts<=now+7*86400000).map(ts=>Math.max(0,(now-ts)/86400000));
    if(!ages.length)return 4;
    const age=Math.min(...ages);
    return age<=30?20:age<=90?16:age<=365?12:8;
  }
  function intentScore(signals,evidence){
    if(!evidence.length)return 6;
    const hay=evidence.map(item=>`${item.title} ${item.description} ${item.text}`).join(" ").toLowerCase();
    let weighted=0;
    for(const signal of signals.filter(item=>item.active!==false)){
      const terms=String(signal.keywords||signal.name||"").split(/;|,|\|/).map(clean).filter(Boolean);
      if(terms.some(term=>hay.includes(term.toLowerCase())))weighted+=Math.max(1,Number(signal.weight)||1);
    }
    return weighted?Math.min(20,8+Math.round(weighted/3)):0;
  }
  function valueScore(value){
    const text=clean(value);if(!text)return 8;
    const numeric=(text.match(/[\d][\d.,\s]*/g)||[]).length;
    return Math.min(20,14+Math.min(4,numeric)+( /[€$£]/.test(text)?2:0));
  }
  function fitScore(evidence=[]){
    // A complete seller profile or a usable contact says nothing about the buyer's fit.
    const supported=evidence.filter(item=>["strong","moderate"].includes(item.verification?.relevance));
    return supported.some(item=>item.verification.commercialFit==="strong")?20:supported.some(item=>item.verification.commercialFit==="moderate")?12:0;
  }

  function buildMarketOpportunities(profile={},icps=[],signals=[],researchResults=[],language='en'){
    const lv=isLv(language);
    const markets=effectiveResearchMarkets(profile);
    const offer=splitList(profile.priorityOffers)[0]||"priority offer";
    return (markets.length?markets:["Priority market"]).slice(0,6).map(market=>{
      const evidence=(researchResults||[]).filter(item=>(!channelProject(profile)||marketExample(profile,item,market))&&(!["model_summary","search_excerpt"].includes(item.evidenceKind)||item.extractedAt)&&clean(item.market).toLowerCase()===clean(market).toLowerCase()&&EvidencePolicy?.supportsMarketContext(item,market)===true&&item?.verification?.relevance!=="reject"&&!item?.verification?.contradiction&&(hasActiveTenderSignal(signals)||!isTenderSignal({name:item.title,keywords:item.url}))).slice(0,5);
      const independentStories=new Set(evidence.map(item=>clean(item.text||item.description||item.title).toLowerCase().normalize("NFKC").replace(/[^\p{L}\p{N}]+/gu," ").trim()));
      const score=evidence.length?{
        fit:fitScore(evidence),
        intent:intentScore(signals,evidence),
        timing:recentScore(evidence),
        value:valueScore(profile.opportunityValue),
        evidence:Math.min(20,6+independentStories.size*4)
      }:{fit:0,intent:0,timing:0,value:0,evidence:0};
      score.total=score.fit+score.intent+score.timing+score.value+score.evidence;
      const corroborated=evidence.filter(item=>item.extractedAt&&item.verification?.relevance==="strong"&&["strong","moderate"].includes(item.verification?.commercialFit)&&Number.isFinite(publicationTimestamp(item))&&publicationTimestamp(item)<=Date.now()+7*86400000&&Date.now()-publicationTimestamp(item)<=365*86400000);
      const domains=new Set(corroborated.map(item=>{try{return EvidencePolicy?.companyDomain(item.url)||new URL(item.url).hostname.replace(/^www\./,"");}catch{return "";}}).filter(Boolean));
      const stories=new Set(corroborated.map(item=>clean(item.text||item.description||item.title).toLowerCase().normalize('NFKC').replace(/[^\p{L}\p{N}]+/gu,' ').trim()));
      const confidence=corroborated.length>=2&&stories.size>=2&&domains.size>=2&&score.total>=75?"High":evidence.length>=1?"Medium":"Low";
      return {
        id:`opp-${slug(market)}`,market,title:`${market}: ${offer}`,
        hypothesis:lv?`Prioritizēt ${clean(profile.idealCustomer)||"augstas atbilstības uzņēmumus"} tirgū ${market}, kuros ${clean(profile.buyingTriggers)||"atbilstošs pirkšanas signāls"} rada savlaicīgu pamatu izvērtēt piedāvājumu: ${offer}.`:`Prioritize ${clean(profile.idealCustomer)||"high-fit companies"} in ${market} where ${clean(profile.buyingTriggers)||"a relevant buying signal"} creates a timely reason to evaluate ${offer}.`,
        rationale:lv?`Atbilstība ir balstīta apstiprinātajā ideālā klienta profilā un izslēgšanas kritērijos. Nodoma un laika novērtējums pieaug tikai tad, ja aktuālie pierādījumi atbilst aktīvajiem signāliem.`:`Fit is based on the approved ICP and exclusions. Intent and timing rise only when live evidence matches active signals.`,
        score,confidence,evidence,profileOnly:evidence.length===0,active:true
      };
    }).sort((a,b)=>b.score.total-a.score.total);
  }

  function revalidateMarketOpportunities(profile={},signals=[],opportunities=[]){
    return (Array.isArray(opportunities)?opportunities:[]).map(item=>{
      const rebuilt=buildMarketOpportunities({...profile,researchMarkets:[item.market]},[],signals,item.evidence||[])[0];
      return rebuilt?{...item,evidence:rebuilt.evidence,profileOnly:rebuilt.profileOnly,score:rebuilt.score,confidence:rebuilt.confidence}:{...item};
    });
  }

  function localizeGeneratedState(market={},profile={},language='en'){
    const next=normalizeMarketState(market);const target=isLv(language)?'lv':'en';
    const generatedIcps={en:buildIcpCandidates(profile,'en'),lv:buildIcpCandidates(profile,'lv')};
    const byLanguage=locale=>new Map(generatedIcps[locale].map(item=>[item.id,item]));
    const enIcps=byLanguage('en'),lvIcps=byLanguage('lv'),targetIcps=byLanguage(target);
    const stored=next.contentVariants&&typeof next.contentVariants==='object'?next.contentVariants:{};
    next.icps=next.icps.map(item=>{
      const wanted=targetIcps.get(item.id),en=enIcps.get(item.id),lv=lvIcps.get(item.id);if(!wanted||!en||!lv)return item;
      const updated={...item};
      const currentVariant=stored.icps?.[item.id]?.[next.contentLanguage||'en']||{};
      for(const field of ['name','description','rationale'])if(item[field]===en[field]||item[field]===lv[field]||item[field]===currentVariant[field])updated[field]=wanted[field];
      return updated;
    });
    const variants={
      en:new Map(buildMarketOpportunities(profile,next.icps,next.signals,next.researchResults,'en').map(item=>[item.id,item])),
      lv:new Map(buildMarketOpportunities(profile,next.icps,next.signals,next.researchResults,'lv').map(item=>[item.id,item]))
    };
    next.opportunities=next.opportunities.map(item=>{
      const wanted=variants[target].get(item.id),en=variants.en.get(item.id),lv=variants.lv.get(item.id);if(!wanted||!en||!lv)return item;
      const updated={...item};
      const currentVariant=stored.opportunities?.[item.id]?.[next.contentLanguage||'en']||{};
      for(const field of ['title','hypothesis','rationale'])if(item[field]===en[field]||item[field]===lv[field]||item[field]===currentVariant[field])updated[field]=wanted[field];
      return updated;
    });
    next.contentVariants={icps:{},opportunities:{}};
    for(const item of variants.en.values())next.contentVariants.opportunities[item.id]={en:{title:item.title,hypothesis:item.hypothesis,rationale:item.rationale},lv:{title:variants.lv.get(item.id)?.title||'',hypothesis:variants.lv.get(item.id)?.hypothesis||'',rationale:variants.lv.get(item.id)?.rationale||''}};
    for(const item of enIcps.values())next.contentVariants.icps[item.id]={en:{name:item.name,description:item.description,rationale:item.rationale},lv:{name:lvIcps.get(item.id)?.name||'',description:lvIcps.get(item.id)?.description||'',rationale:lvIcps.get(item.id)?.rationale||''}};
    next.contentLanguage=target;return next;
  }

  // Government sources saved by market research (22 Dec 2026): dated, three states per source, no free text beyond bounds.
  function normalizeGovernmentSources(value){
    if(!value||typeof value!=="object"||!clean(value.checkedAt)||!Array.isArray(value.sources))return null;
    const STATES=new Set(["checked","no_record","unreachable","not_run"]);
    const sources=value.sources.slice(0,6).filter(item=>item&&STATES.has(item.status)).map(item=>({id:clean(item.id).slice(0,20),name:clean(item.name).slice(0,80),url:clean(item.url).slice(0,200),status:item.status,
      ...(Number.isFinite(Number(item.count))&&item.status!=="unreachable"?{count:Math.max(0,Math.floor(Number(item.count)))}:{}),...(item.year?{year:Number(item.year)||null}:{}),
      scope:clean(item.scope).slice(0,160),summary:clean(item.summary).slice(0,240),examples:(Array.isArray(item.examples)?item.examples:[]).slice(0,5).map(row=>({id:clean(row?.id).slice(0,40),date:clean(row?.date).slice(0,10),title:clean(row?.title).slice(0,200),buyer:clean(row?.buyer).slice(0,160)}))}));
    const status=clean(value.status).slice(0,20);
    return sources.length||["unsupported","unreachable"].includes(status)?{market:clean(value.market).slice(0,90),checkedAt:clean(value.checkedAt).slice(0,40),status,sources}:null;
  }
  // One dated answer per research market (Codex P2, #1393); an older single answer is read as a list of one.
  function normalizeGovernmentSourceList(value){
    const rows=(Array.isArray(value)?value:value?[value]:[]).slice(0,4).map(normalizeGovernmentSources).filter(Boolean);
    return rows.length?rows:null;
  }
  function normalizeMarketState(value={}){
    const input=value&&typeof value==="object"?value:{};
    const signals=(Array.isArray(input.signals)?input.signals:[]).slice(0,20).map(normalizeSignal);
    const icps=(Array.isArray(input.icps)?input.icps:[]).slice(0,8).map(item=>({
      id:clean(item?.id)||`icp-${slug(item?.name)}`,type:clean(item?.type)||"custom",name:clean(item?.name)||"ICP",active:item?.active!==false,
      ...(typeof item?.requestedActive==="boolean"?{requestedActive:item.requestedActive}:{}),
      ...(item?.userDisabled===true?{userDisabled:true}:{}),
      ...(typeof item?.referenceFingerprint==="string"?{referenceFingerprint:clean(item.referenceFingerprint)}:{}),
      ...(typeof item?.referenceModelAvailable==="boolean"?{referenceModelAvailable:item.referenceModelAvailable}:{}),
      description:clean(item?.description),targetMarkets:clean(item?.targetMarkets),buyerRoles:clean(item?.buyerRoles),value:clean(item?.value),exclusions:clean(item?.exclusions),offers:clean(item?.offers),rationale:clean(item?.rationale)
    }));
    // The canonical reference lens supersedes the hidden legacy lens. Keep its
    // saved preference, but never let a hidden duplicate drive company research.
    if(icps.some(item=>item.id==="icp-reference-lookalike"))for(const item of icps){
      if(item.type==="lookalike"){if(typeof item.requestedActive!=="boolean")item.requestedActive=item.active!==false;item.active=false;}
    }
    const researchMode=RESEARCH_MODES[input.researchMode]?input.researchMode:"quick";
    const defaultResearchSources=researchMode==="quick"?["news"]:["news","jobs","investments","company","registries"];
    const researchSourceTypes=splitList(input.researchSourceTypes).filter(type=>SOURCE_TYPES[type]).slice(0,6);
    const researchCustomSources=splitList(input.researchCustomSources).map(normalizeUrl).filter(Boolean).slice(0,20);
    const researchInstructions=clean(input.researchInstructions).slice(0,1200);
    const researchQueries=(Array.isArray(input.researchQueries)?input.researchQueries:[]).slice(0,RESEARCH_MODES[researchMode].maxQueries).map(item=>({id:clean(item?.id),market:clean(item?.market),offer:clean(item?.offer),sourceType:clean(item?.sourceType),researchCategory:clean(item?.researchCategory)||"commercial",query:clean(item?.query)})).filter(item=>item.id&&item.query);
    // Mode limits bound newly selected run evidence. Durable citations survive mode changes and reruns; workspace byte quotas govern persistence.
    const researchResults=(Array.isArray(input.researchResults)?input.researchResults:[]).map(item=>({
      queryId:clean(item?.queryId),market:clean(item?.market),query:clean(item?.query),researchCategory:clean(item?.researchCategory)||"commercial",url:canonicalUrl(item?.url),title:clean(item?.title),description:clean(item?.description),text:String(item?.text||"").slice(0,12000),date:clean(item?.date),dateSource:clean(item?.dateSource),sourceProviders:normalizeProviders(item?.sourceProviders),extractedBy:clean(item?.extractedBy),extractedAt:clean(item?.extractedAt),qualityScore:Math.max(0,Math.min(100,Number(item?.qualityScore)||0)),sourceClass:clean(item?.sourceClass),...(item?.evidenceKind?{evidenceKind:item.extractedAt?"source_excerpt":clean(item.evidenceKind).slice(0,40)}:{}),
      ...(item?.verification&&typeof item.verification==="object"?{verification:{provider:clean(item.verification.provider||"gemini"),role:"verification",relevance:["strong","moderate","weak","reject"].includes(item.verification.relevance)?item.verification.relevance:"weak",commercialFit:["strong","moderate","weak","unknown"].includes(item.verification.commercialFit)?item.verification.commercialFit:"unknown",contradiction:Boolean(item.verification.contradiction),rationale:clean(item.verification.rationale).slice(0,600),...(item.verification.advice?{advice:normalizeMarketAdvice(item.verification.advice)}:{}),missingEvidence:(Array.isArray(item.verification.missingEvidence)?item.verification.missingEvidence:[]).map(clean).filter(Boolean).slice(0,8)}}:{})
    })).filter(item=>item.url);
    const opportunities=(Array.isArray(input.opportunities)?input.opportunities:[]).slice(0,12).map(item=>{
      const hasEvidence=Array.isArray(item?.evidence)&&item.evidence.length>0;
      return {...item,id:clean(item?.id),market:clean(item?.market),title:clean(item?.title),active:item?.active!==false,profileOnly:!hasEvidence,score:hasEvidence?item.score:{fit:0,intent:0,timing:0,value:0,evidence:0,total:0}};
    }).filter(item=>item.id);
    const allowed=new Set(["idle","running","complete","partial","error"]),sourceAllowed=new Set(["idle","running","complete","partial","error","unavailable"]);
    const rawSourceStatus=input.researchSourceStatus&&typeof input.researchSourceStatus==="object"?input.researchSourceStatus:{};
    const researchSourceStatus={...(sourceAllowed.has(rawSourceStatus.discovery)?{discovery:rawSourceStatus.discovery}:{}),...(sourceAllowed.has(rawSourceStatus.perplexity)?{perplexity:rawSourceStatus.perplexity}:{}),...(sourceAllowed.has(rawSourceStatus.anthropic)?{anthropic:rawSourceStatus.anthropic}:{}),openai:sourceAllowed.has(rawSourceStatus.openai)?rawSourceStatus.openai:"idle",firecrawl:sourceAllowed.has(rawSourceStatus.firecrawl)?rawSourceStatus.firecrawl:"idle",gemini:sourceAllowed.has(rawSourceStatus.gemini)?rawSourceStatus.gemini:"idle"};
    const rawVerification=input.researchVerification&&typeof input.researchVerification==="object"?input.researchVerification:{};
    const researchVerification={status:rawVerification.status==="skipped"?"skipped":sourceAllowed.has(rawVerification.status)?rawVerification.status:"idle",provider:clean(rawVerification.provider||(rawVerification.status&&rawVerification.status!=="idle"?"gemini":"none")),role:"verification",webSearch:false,reason:clean(rawVerification.reason).slice(0,300),summary:clean(rawVerification.summary).slice(0,1000),disagreements:(Array.isArray(rawVerification.disagreements)?rawVerification.disagreements:[]).map(clean).filter(Boolean).slice(0,12),missingEvidence:(Array.isArray(rawVerification.missingEvidence)?rawVerification.missingEvidence:[]).map(clean).filter(Boolean).slice(0,12),verifiedAt:clean(rawVerification.verifiedAt),...(rawVerification.coverage&&typeof rawVerification.coverage==="object"?{coverage:Object.fromEntries(["supplied","eligible","reviewed","omitted","unreviewed"].map(key=>[key,Math.max(0,Math.min(2000,Math.floor(Number(rawVerification.coverage[key])||0)))]))}:{})};
    const rawProgress=input.researchProgress&&typeof input.researchProgress==="object"?input.researchProgress:{};
    const researchProgress={completed:Math.max(0,Number(rawProgress.completed)||0),total:Math.max(0,Number(rawProgress.total)||0)};
    const researchErrors=(Array.isArray(input.researchErrors)?input.researchErrors:[]).slice(0,12).map(item=>({provider:clean(item?.provider).slice(0,40),query:clean(item?.query).slice(0,180),message:clean(item?.message).slice(0,240),attempts:Math.max(0,Number(item?.attempts)||0),responseTimeMs:Math.max(0,Number(item?.responseTimeMs)||0),failureReason:clean(item?.failureReason).slice(0,240)})).filter(item=>item.provider||item.message);
    return {
      ...DEFAULT_MARKET_STATE,opportunityAutoActivationRunId:clean(input.opportunityAutoActivationRunId).slice(0,180),strategyApproval:input.strategyApproval?.version===1&&clean(input.strategyApproval.signature)?{version:1,signature:clean(input.strategyApproval.signature).slice(0,120),approvedAt:clean(input.strategyApproval.approvedAt),...(input.strategyApproval.researchBasis==='profile'&&{researchBasis:'profile',profileSignature:clean(input.strategyApproval.profileSignature).slice(0,120)})}:null,icps,signals,deletedSignalIds:[...new Set((Array.isArray(input.deletedSignalIds)?input.deletedSignalIds:[]).map(clean).filter(Boolean))],lastRemovedSignal:input.lastRemovedSignal?.signal?.id?{signal:normalizeSignal(input.lastRemovedSignal.signal),index:Math.max(0,Math.min(19,Number(input.lastRemovedSignal.index)||0))}:null,researchQueries,researchResults,opportunities:opportunities.map(item=>input.researchQuality?.passed===false&&item.confidence==="High"?{...item,confidence:"Medium"}:item),researchSourceStatus,researchVerification,researchProgress,researchErrors,
      governmentSources:normalizeGovernmentSourceList(input.governmentSources),
      researchExecution:normalizeResearchExecution(input.researchExecution),researchExecutionHistory:(Array.isArray(input.researchExecutionHistory)?input.researchExecutionHistory:[]).slice(-10).map(normalizeResearchExecution).filter(Boolean),
      strategyApprovalInvalidated:input.strategyApprovalInvalidated&&typeof input.strategyApprovalInvalidated==="object"?{code:clean(input.strategyApprovalInvalidated.code).slice(0,80),reason:clean(input.strategyApprovalInvalidated.reason).slice(0,400),at:clean(input.strategyApprovalInvalidated.at).slice(0,80)}:null,
      researchProfileLink:input.researchProfileLink&&typeof input.researchProfileLink==="object"?{linkedAt:clean(input.researchProfileLink.linkedAt),evidenceDate:clean(input.researchProfileLink.evidenceDate),sourceCount:Math.max(0,Number(input.researchProfileLink.sourceCount)||0)}:null,
      ...(input.researchCustomerEstimate?{researchCustomerEstimate:(typeof module==='object'&&module.exports?require('./market-customer-estimate.js'):globalThis.LeadIntelMarketCustomerEstimate)?.normalize(input.researchCustomerEstimate)||null}:{}),
      researchReportsInitialized:input.researchReportsInitialized===true,
      researchReports:typeof globalThis.LeadIntelResearchReport?.normalize==='function'?globalThis.LeadIntelResearchReport.normalize(input.researchReports):(Array.isArray(input.researchReports)?input.researchReports:[]).slice(0,10),
      researchStatus:allowed.has(input.researchStatus)?input.researchStatus:"idle",researchMode,researchSourceTypes:researchSourceTypes.length||input.researchSourceTypesCustomized===true?researchSourceTypes:defaultResearchSources,researchSourceTypesCustomized:input.researchSourceTypesCustomized===true,researchCustomSources,researchInstructions,...(clean(input.priorityBuyerRole)?{priorityBuyerRole:clean(input.priorityBuyerRole).slice(0,120)}:{}),...(typeof input.campaignRequirements==="string"&&input.campaignRequirements?{campaignRequirements:input.campaignRequirements.slice(0,4000)}:{}),...salesRouteSetting(input),...signalSourcesSetting(input),...sellerTypeSetting(input),
      researchHistory:(Array.isArray(input.researchHistory)?input.researchHistory:[]).slice(0,20).map(item=>({id:clean(item?.id),mode:RESEARCH_MODES[item?.mode]?item.mode:"quick",status:clean(item?.status),sourceCount:Math.max(0,Number(item?.sourceCount)||0),queryCount:Math.max(0,Number(item?.queryCount)||0),completedAt:clean(item?.completedAt)})).filter(item=>item.id),monitoring:normalizeMonitoring(input.monitoring),
      researchStartedAt:Math.max(0,Number(input.researchStartedAt)||0),researchPhase:clean(input.researchPhase),openAiRetryProgress:input.openAiRetryProgress&&typeof input.openAiRetryProgress==="object"?{...input.openAiRetryProgress}:null,researchContextFingerprint:String(input.researchContextFingerprint||"").slice(0,20000),lastResearchAt:clean(input.lastResearchAt),marketConditions:input.marketConditions&&typeof input.marketConditions==="object"?input.marketConditions:null,researchQuality:input.researchQuality&&typeof input.researchQuality==="object"?input.researchQuality:null,researchContextStale:input.researchContextStale===true,researchSignalGaps:[...new Set((Array.isArray(input.researchSignalGaps)?input.researchSignalGaps:[]).map(item=>clean(item)).filter(Boolean))].slice(0,20),strategyApproved:Boolean(input.strategyApproved),strategyApprovedAt:clean(input.strategyApprovedAt),contentLanguage:['en','lv'].includes(input.contentLanguage)?input.contentLanguage:'',contentVariants:input.contentVariants&&typeof input.contentVariants==='object'?input.contentVariants:{}
    };
  }

  function recoverInterruptedResearch(value={}){
    const next=normalizeMarketState(value);
    if(next.researchStatus!=="running")return next;
    next.researchStatus="error";
    next.researchSourceStatus=Object.fromEntries(Object.entries(next.researchSourceStatus).map(([provider,status])=>[provider,status==="running"?"error":status]));
    next.researchProgress={completed:0,total:0};
    next.researchErrors=[{provider:"LeadIntel",query:"Interrupted research run",message:"The page was closed or reloaded before research finished. Review the scope and retry."}];
    return next;
  }

  function withTimeout(operation,timeoutMs=30000,label="Research request"){
    const controller=new AbortController();
    return new Promise((resolve,reject)=>{
      let settled=false;
      const finish=(callback,value)=>{if(settled)return;settled=true;clearTimeout(timer);callback(value);};
      const timer=setTimeout(()=>{controller.abort();finish(reject,new Error(`${label} timed out`));},Math.max(1,Number(timeoutMs)||30000));
      Promise.resolve().then(()=>operation(controller.signal)).then(value=>finish(resolve,value),error=>finish(reject,error));
    });
  }

  async function mapWithConcurrency(items,worker,{concurrency=3,onProgress=()=>{}}={}){
    const list=Array.from(items||[]),results=new Array(list.length);
    let cursor=0,completed=0;
    async function runWorker(){
      while(cursor<list.length){
        const index=cursor++;
        results[index]=await worker(list[index],index);
        completed++;onProgress({completed,total:list.length});
      }
    }
    await Promise.all(Array.from({length:Math.min(Math.max(1,Number(concurrency)||1),list.length)},runWorker));
    return results;
  }

  return {normalizeGovernmentSourceList,channelProject,salesRouteSetting,SALES_ROUTES,PARTNER_KINDS,SELLER_TYPES,sellerTypeSetting,salesRouteSuggestion,signalSourcesSetting,SIGNAL_SOURCE_KINDS,companyResearchBrief,marketExample,commercialTerms,strategyActivationRequirement,profilePurposeHeadline,effectiveTargetingProfile,DEFAULT_MARKET_STATE,RESEARCH_MODES,SOURCE_TYPES,researchRuntimePolicy,effectiveResearchMarkets,buildIcpCandidates,normalizeSignals,removeSignal,restoreRemovedSignal,addCustomSignal,filterResearchSourceTypes,buildResearchQueries,buildResearchPlan,buildResearchRecommendations,buildSuggestedSources,normalizeSearchResults,mergeResearchResults,buildMarketOpportunities,revalidateMarketOpportunities,localizeGeneratedState,normalizeMarketState,recoverInterruptedResearch,withTimeout,mapWithConcurrency,normalizeMonitoring,appendResearchHistory,getMarketJourneyState,splitList};
});
