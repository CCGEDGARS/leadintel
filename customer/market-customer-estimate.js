(function(root,factory){
  const api=factory();
  if(typeof module!=='undefined'&&module.exports)module.exports=api;
  if(root&&typeof module==='undefined')root.LeadIntelMarketCustomerEstimate=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(){
  'use strict';
  const clean=(value,limit=400)=>typeof value==='string'?value.replace(/\s+/gu,' ').trim().slice(0,limit):'';
  const fold=value=>clean(value,16000).normalize('NFD').replace(/\p{M}/gu,'').toLowerCase();
  const industries=new Set(['industry','broadIndustry','productionModel','businessModel','sizeBand']);
  const roles=new Set(['count','classification','crosscheck','sample']);
  const insuff=reason=>({version:1,status:'insufficient',reason});
  const getArray=value=>Array.isArray(value)?value:[];
  const within=(host,domain)=>host===domain||host.endsWith('.'+domain);
  function sourceUrl(input){
    try{
      const url=new URL(clean(input,1200));
      if(url.protocol!=='https:'||url.port||url.username||url.password||!url.hostname.includes('.')||/^[\d.]+$/.test(url.hostname)||/\.(?:local|test|localhost|internal)$/i.test(url.hostname))return '';
      url.hash='';return url.href;
    }catch{return '';}
  }
  function hostOf(href){return new URL(href).hostname.replace(/^www\./,'');}
  function publisher(host){
    if(['firmas.lv','lursoft.lv','ur.gov.lv'].some(domain=>within(host,domain)))return 'lv-enterprise-register-family';
    if(within(host,'stat.gov.lv'))return 'latvia-official-statistics';
    if(within(host,'europa.eu'))return 'europa.eu';
    const pieces=host.split('.');
    return pieces.slice(/^(?:co|org|gov|com)\.[a-z]{2}$/.test(pieces.slice(-2).join('.'))?-3:-2).join('.');
  }
  function primary(host){
    return ['firmas.lv','lursoft.lv','ur.gov.lv','stat.gov.lv','ec.europa.eu','census.gov','statisticscanada.gc.ca','statcan.gc.ca','ons.gov.uk','oecd.org','destatis.de','insee.fr','scb.se','stat.fi','ssb.no','dst.dk','stat.ee','stat.gov.lt','bfs.admin.ch','abs.gov.au'].some(domain=>within(host,domain))||
      /(?:^|\.)gov\.[a-z]{2}$/.test(host);
  }
  const geoWords={latvia:['latvia','latvian','latvija','latvijas'],estonia:['estonia','estonian','eesti'],lithuania:['lithuania','lithuanian','lietuva','lietuvos'],germany:['germany','german','deutschland','deutsche'],sweden:['sweden','swedish','sverige','svenska']};
  function phrase(haystack,needle){
    const normalized=fold(needle);if(normalized.length<3)return false;
    const tokens=x=>x.replace(/[^\p{L}\p{N}]+/gu,' ').trim();
    return (' '+tokens(fold(haystack))+' ').includes(' '+tokens(normalized)+' ');
  }
  function scopeFor({markets,profile={},models=[]}={}){
    const countries=[...new Set(getArray(markets).map(m=>clean(m,90)).filter(Boolean))];
    if(countries.length!==1||!clean(profile.idealCustomer,360))return null;
    const market=countries[0],traits=[],counts=new Set();
    for(const model of getArray(models).slice(0,12)){
      const listed=getArray(model?.markets);
      if(listed.length&&!listed.some(item=>fold(item)===fold(market)))continue;
      for(const row of getArray(model?.dna?.dimensions)){
        if(!industries.has(row?.key)||!['high','medium'].includes(row.confidence)||Number(row.evidenceCount)<1)continue;
        for(const value of getArray(row.values).slice(0,5)){
          const label=clean(value,100);if(!label||traits.some(item=>item.key===row.key&&fold(item.value)===fold(label)))continue;
          traits.push({key:row.key,value:label});counts.add(row.key);
        }
      }
    }
    if(!['industry','broadIndustry','productionModel'].some(key=>counts.has(key)))return null;
    return {market,customer:clean(profile.idealCustomer,360),exclusions:clean(profile.exclusions||profile.exclude,260),traits:traits.slice(0,18)};
  }
  function scopeKey(scope){return scope?JSON.stringify(scope):'';}
  function publicQuery(scope){
    const industry=scope?.traits?.find(row=>['industry','broadIndustry'].includes(row.key));
    if(!industry)return '';
    const words=clean(industry.value,80).replace(/[^\p{L}\p{N} .-]/gu,' ').trim();
    const market=clean(scope.market,70).replace(/[^\p{L}\p{N} .-]/gu,' ').trim();
    return market&&words?[market,words,'number of economically active enterprises business statistics',/^(?:latvia|latvija)$/i.test(market)?'(site:stat.gov.lv OR site:lursoft.lv OR site:firmas.lv OR industry association)':'(official statistics OR business registry OR industry association)'].join(' '):'';
  }
  const matchesMarket=(scope,text)=>(geoWords[fold(scope.market)]||[scope.market]).some(value=>phrase(text,value));
  const sectorTraits=scope=>scope.traits.filter(row=>['industry','broadIndustry','productionModel'].includes(row.key));
  const matchesSector=(scope,text)=>sectorTraits(scope).some(row=>phrase(text,row.value));
  // A source found by a market-size search, or one that describes official
  // statistics, a register or an industry classification.
  const sizingQuery=/\b(?:official statistics|business statistics|business regist(?:er|ry)|economically active enterprises|number of (?:active )?(?:companies|enterprises))\b/;
  const sizingText=/\b(?:statistics?|statistical|census|regist(?:er|ry)|classification|nace)\b/;
  function sizingSource(row,text){return clean(row?.queryId,80)==='market-sizing'||sizingQuery.test(fold(clean(row?.query,400)))||sizingText.test(fold(text))?1:0;}
  function evidenceFor(results,scope=null){
    const candidates=[],seen=new Set();
    for(const row of getArray(results).slice(0,240)){
      const url=sourceUrl(row?.url);
      const extractedAt=clean(row?.extractedAt,45);
      const text=clean(row?.text,1800);
      if(scope&&(!matchesMarket(scope,text)||!matchesSector(scope,text)))continue;
      if(!url||seen.has(url)||!extractedAt||!Number.isFinite(Date.parse(extractedAt))||text.length<35||row?.verification?.contradiction)continue;
      const host=hostOf(url);
      const rank=primary(host)?sourceNumber(text,'count')||sourceNumber(text,'range')?2:1:0;
      seen.add(url);candidates.push({url,title:clean(row.title,140)||host,date:clean(row.date,60),extractedAt,text,rank,sizing:sizingSource(row,text),packet:/^size-\d+$/.test(clean(row?.id,20))});
    }
    // Only five sources reach the reviewer. Arrival order of concurrent
    // searches must not decide which ones: a statistics/registry source that
    // can support the classification or cross-check outranks company news.
    // A packet that was already selected (rows carry size-N ids) keeps its order and ids:
    // the query that ranked it is not part of the packet, and the reviewer's claims cite those ids.
    const ordered=candidates.length&&candidates.every(row=>row.packet)?candidates:candidates.sort((a,b)=>b.rank-a.rank||b.sizing-a.sizing);
    const replies=[],publishers=new Set();
    for(const {rank,sizing,packet,url,...row} of ordered){
      const family=publisher(hostOf(url));if(publishers.has(family))continue;
      publishers.add(family);
      replies.push({id:'size-'+(replies.length+1),url,...row});
      if(replies.length===5)break;
    }
    return replies;
  }
  const numberToken='(?:[1-9]\\d{0,2}(?:[, .\\u00a0\\u202f]\\d{3})+|[1-9]\\d*|0)';
  const business='(?:companies|enterprises|businesses|firms|uznemumi|uznemumu|komersanti|komersantu)';
  const active='(?:active|operating|aktivi|aktivie|aktivus|aktivu|aktivie|aktivaj(?:i|u)em)';
  const asInt=x=>Number(x.replace(/[^\d]/g,''));
  function sourceNumber(quote,kind,scope=null){
    const text=fold(quote);
    if(!new RegExp('\\b'+active+'\\b').test(text))return null;
    // The number and unit must be in the same clause, not a population,
    // founding date, registration ID, or unrelated number elsewhere on the page.
    const prefix=kind==='range'?'('+numberToken+')\\s*(?:[–—-]|to|lidz)\\s*('+numberToken+')':'('+numberToken+')';
    const re=new RegExp('(?:^|[^\\d.,%])'+prefix+'\\s+(?<descriptor>[\\p{L} -]{0,88}?)\\b'+business+'\\b','gu');
    const hits=[...text.matchAll(re)].filter(m=>!scope||matchesSector(scope,m.groups.descriptor)).filter(m=>new RegExp('\\b'+active+'\\b').test(m.groups.descriptor)||/\b(?:operated|were active|darbojas)\b/u.test(text.slice(m.index+m[0].length,m.index+m[0].length+40)));
    if(hits.length!==1||kind==='count'&&/[–—-]\s*\d|\b(?:about|approximately|roughly|estimated|more than|at least|around|aptuveni|sample|surveyed)\b/.test(text))return null;
    return kind==='range'?[asInt(hits[0][1]),asInt(hits[0][2])]:[asInt(hits[0][1])];
  }
  function sampleNumber(quote){
    const text=fold(quote);
    if(!/\b(?:random(?:ly selected)? sample|probability sample)\b/.test(text))return null;
    const matches=[...text.matchAll(/\b(\d+)\s+(?:out )?of\s+(\d+)\s+(?:companies|enterprises|businesses|firms)\s+(?:met|matched|qualified)\b/g)];
    return matches.length===1?[Number(matches[0][1]),Number(matches[0][2])]:null;
  }
  function populationRange(population,matches,sampleSize){
    const p=matches/sampleSize,z=1.96,d=1+z*z/sampleSize,center=(p+z*z/(2*sampleSize))/d;
    const half=z*Math.sqrt((p*(1-p)+z*z/(4*sampleSize))/sampleSize)/d;
    return {low:Math.max(matches,Math.floor(population*(center-half))),high:Math.min(population-sampleSize+matches,Math.ceil(population*(center+half)))};
  }
  function validate(scope,evidence,review,{asOfYear=new Date().getUTCFullYear()}={}){
    if(!scope)return insuff('There is no single selected market with enough analysed reference-company evidence.');
    const kind=review?.method;
    if(review?.full_scope!==true||!['count','range','sample'].includes(kind))return insuff('No defensible company count was found for this market and customer fit.');
    const period=review.period,year=asOfYear;
    if(!Number.isInteger(period)||period<year-5||period>year)return insuff('The size evidence has no recent, identifiable reporting year.');
    const byId=new Map(getArray(evidence).map(row=>[row.id,row]));
    const valid=[],domains=new Set(),quotes=new Set();let count=null,sample=null;
    const inScope=quote=>matchesMarket(scope,quote)&&matchesSector(scope,quote);
    for(const claim of getArray(review.claims).slice(0,8)){
      const row=byId.get(claim?.id),role=claim?.role,quote=clean(claim?.quote,350);
      if(!row||!roles.has(role)||quote.length<25||!clean(row.text,4000).includes(quote)||!inScope(quote))continue;
      const host=hostOf(row.url),family=publisher(host);if(domains.has(family)||quotes.has(fold(quote)))continue;
      if(role==='count'){
        const industries=scope.traits.filter(row=>row.key==='industry');
        if(industries.length>1&&!industries.every(row=>phrase(quote,row.value)))continue;
        if(!primary(host)||!new RegExp('\\b'+period+'\\b').test(quote)||count)continue;
        const figures=sourceNumber(quote,kind==='sample'?'count':kind,scope);
        if(!figures||figures.some(value=>!Number.isSafeInteger(value)||value<0||value>1e8))continue;
        if(kind!=='range'&&review.value!==figures[0])continue;
        if(kind==='range'&&(review.low!==figures[0]||review.high!==figures[1]||figures[1]<=figures[0]))continue;
        count=kind==='range'?{low:figures[0],high:figures[1]}:{value:figures[0]};
      }else if(role==='sample'){
        if(kind!=='sample'||sample||!new RegExp('\\b'+period+'\\b').test(quote))continue;
        const figures=sampleNumber(quote);
        if(!figures||figures[0]!==review.matches||figures[1]!==review.sampleSize||figures[1]<30||figures[0]<0||figures[0]>figures[1])continue;
        sample={matches:figures[0],sampleSize:figures[1]};
      }
      domains.add(family);quotes.add(fold(quote));
      valid.push({url:row.url,title:row.title,date:row.date,extractedAt:row.extractedAt,role,quote});
      if(valid.length===5)break;
    }
    if(!count||valid.length<3||!valid.some(row=>row.role==='crosscheck'))return insuff('Not enough independent source evidence supports an active company count at this scope.');
    if(kind==='sample'){
      if(!sample||sample.sampleSize>count.value)return insuff('The source does not establish a representative sample of this company population.');
      return {version:1,status:kind,...populationRange(count.value,sample.matches,sample.sampleSize),population:count.value,...sample,scope,period,sources:valid};
    }
    if(kind==='count'&&valid.slice(0,5).some(row=>row.role==='crosscheck'&&primary(hostOf(row.url))&&new RegExp('\\b'+period+'\\b').test(row.quote)&&(sourceNumber(row.quote,'count',scope)||[count.value])[0]!==count.value))return insuff('Comparable published counts conflict.');
    return {version:1,status:kind,...count,scope,period,sources:valid};
  }
  function normalizeScope(scope){
    if(!scope||!clean(scope.market,90)||!clean(scope.customer,360))return null;
    const traits=getArray(scope.traits).slice(0,18).filter(row=>industries.has(row?.key)&&clean(row?.value,100)).map(row=>({key:row.key,value:clean(row.value,100)}));
    return traits.length?{market:clean(scope.market,90),customer:clean(scope.customer,360),exclusions:clean(scope.exclusions,260),traits}:null;
  }
  function reviewInput(value){
    const scope=normalizeScope(value?.scope);
    const evidence=evidenceFor(value?.evidence);
    return scope&&evidence.length>=3?{scope,evidence}:null;
  }
  function normalize(value){
    if(!value||value.version!==1)return null;
    const runId=clean(value.runId,160);if(!runId)return null;
    if(value.status==='insufficient')return {...insuff(clean(value.reason,240)||'The available evidence does not support a figure.'),runId};
    const safeScope=normalizeScope(value.scope);if(!safeScope)return null;
    const evidence=getArray(value.sources).slice(0,5).map((row,i)=>({id:'size-'+(i+1),url:sourceUrl(row?.url),title:clean(row?.title,140),date:clean(row?.date,60),extractedAt:clean(row?.extractedAt,45),text:clean(row?.quote,350),role:row?.role}));
    if(evidence.length<3||evidence.some(row=>!row.url||!Number.isFinite(Date.parse(row.extractedAt))))return null;
    const asOfYear=Math.max(...evidence.map(row=>new Date(row.extractedAt).getUTCFullYear()));
    const restored=validate(safeScope,evidence,{method:value.status,full_scope:true,value:value.status==='sample'?value.population:value.value,low:value.low,high:value.high,matches:value.matches,sampleSize:value.sampleSize,period:value.period,claims:evidence.map(row=>({id:row.id,role:row.role,quote:row.text}))},{asOfYear});
    return {...restored,runId};
  }
  function forRun(market={}){
    const value=normalize(market.researchCustomerEstimate);
    return market.researchMode==='deep'&&value&&value.runId===market.researchExecution?.runId&&!market.researchContextStale?value:null;
  }
  function label(value){
    if(!value||value.status==='insufficient')return 'Not enough evidence to estimate';
    const format=new Intl.NumberFormat(undefined,{maximumFractionDigits:0});
    return (value.status!=='count'?format.format(value.low)+'–'+format.format(value.high):format.format(value.value))+' companies · '+value.scope.market+' ('+value.period+')';
  }
  return {scopeFor,scopeKey,publicQuery,evidenceFor,reviewInput,validate,normalize,forRun,label,insufficient:insuff};
});
