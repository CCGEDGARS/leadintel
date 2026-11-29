// Common geography for Setup, browser discovery and server-side company lists.
(function(root){
  const names = 'AL Alabama|AK Alaska|AZ Arizona|AR Arkansas|CA California|CO Colorado|CT Connecticut|DE Delaware|FL Florida|GA Georgia|HI Hawaii|ID Idaho|IL Illinois|IN Indiana|IA Iowa|KS Kansas|KY Kentucky|LA Louisiana|ME Maine|MD Maryland|MA Massachusetts|MI Michigan|MN Minnesota|MS Mississippi|MO Missouri|MT Montana|NE Nebraska|NV Nevada|NH New Hampshire|NJ New Jersey|NM New Mexico|NY New York|NC North Carolina|ND North Dakota|OH Ohio|OK Oklahoma|OR Oregon|PA Pennsylvania|RI Rhode Island|SC South Carolina|SD South Dakota|TN Tennessee|TX Texas|UT Utah|VT Vermont|VA Virginia|WA Washington|WV West Virginia|WI Wisconsin|WY Wyoming';
  const states=Object.fromEntries(names.split('|').map(s=>[s.slice(0,2),s.slice(3)]));
  function normalize(value){
    return Array.isArray(value)?Object.keys(states).filter(code=>value.includes(code)):[];
  }
  function scope(markets,value){
    const codes=normalize(value);
    return markets?.includes('United States')&&codes.length&&codes.length<50?{usStates:codes}:{};
  }
  function summary(codes){
    return codes?.length?'Local partners: '+codes.map(code=>states[code]).join(', ')+' · National partners: US-wide':'All 50 states';
  }
  const nationalRole=/\b(?:we (?:are|operate as)|our (?:company|business) is|as (?:a|an)|(?:is|are) (?:a|an))\s+(?:(?:a|an|leading|national|regional|wholesale|exclusive|specialist|independent|US|U\.S\.)\s+)*(?:importer|distributor|private[- ]label (?:brand|manufacturer))s?\b|\bwe (?:import|distribute|manufacture under our own brand)\b/i;
  const localRole=/\b(showrooms?|retail locations?|stores?|sales lots?|dealer lots?|projects?|installations?|service area|garden cent(?:er|re)s?|branches|we serve|we operate)\b/i;
  function match(codes,evidence,company=''){
    const records=evidence.flatMap(e=>{
      if(!/^https?:\/\//i.test(e?.url||''))return [];
      return String(e.quote||'').split(/(?:[.!?]\s+(?=[A-Z])|\n+)/).filter(Boolean).map(quote=>({quote:quote.trim().slice(0,1200),url:e.url}));
    });
    const qualified=records.filter(e=>! /\b(?:no longer|do not|does not|planning to|plans to|might|may open|proposed|formerly)\b/i.test(e.quote));
    const national=qualified.find(e=>nationalRole.test(e.quote)&&(
      /^(?:we |our company |our business |as an? )/i.test(e.quote)||
      (company&&e.quote.toLowerCase().startsWith(company.toLowerCase()+' '))));
    let result;
    if(national){
      const reach=qualified.find(e=>/\b(?:we (?:serve|ship|distribute|deliver|supply).{0,50}(?:nationwide|all 50 states|across the (?:United States|US))|nationwide (?:distribution|dealer network|coverage))\b/i.test(e.quote));
      const regional=qualified.find(e=>/\b(?:serve|distribut\w*|dealer network)\b.{0,50}\b(?:Pacific Northwest|Midwest|Mid-Atlantic|New England|Southeast|Southwest|Northeast)\b/i.test(e.quote));
      result={...(reach||regional||national),label:reach?'National coverage':regional?regional.quote:'Coverage unverified'};
    }else{
      for(const code of codes?.length?codes:Object.keys(states)){
        const stateName=new RegExp('\\b'+states[code]+'\\b','i'),postal=new RegExp(',\\s*'+code+'(?:\\s+\\d{5}\\b|\\b(?=[.,;]|$))');
        const found=qualified.find(e=>{
          // Match an operating site in the same clause. A headquarters address alone is insufficient.
          return e.quote.split(/;|\b(?:but|while|whereas|and (?:our|we))\b/i).some(clause=>localRole.test(clause)&&(stateName.test(clause)||postal.test(clause))&&!/\b(?:headquarters|head office|not serving|do not serve|no showroom|closed permanently)\b/i.test(clause)&&!(code==='VA'&&/west virginia/i.test(clause))&&!(code==='WA'&&/washington,?\s+d\.?c\.?/i.test(clause)));
        });
        if(found){result={...found,label:states[code]+' · '+(found.quote.match(localRole)||['Operating location'])[0]};break;}
      }
    }
    if(result&&/hurricane|gulf coast|high[- ]snow/i.test(result.quote))result.climate='Review local wind or snow requirements';
    return result||null;
  }
  function ownEvidence(website,items){
    function host(value){try{return new URL(value).hostname.replace(/^www\./,'');}catch{return '';}}
    const domain=host(website);if(!domain)return [];
    return items.flat().filter(Boolean).flatMap(e=>{
      const url=e.url||e.sourceUrl;
      if(!/^https?:\/\//i.test(url||''))return [];
      return host(url)===domain?[{url,quote:e.quote||e.text||e.excerpt||e.description||''}]:[];
    });
  }
  const isUS=value=>/^(?:us|u\.s\.|usa|united states(?: of america)?)$/i.test(String(value||'').trim());
  const api={isUS,states,normalize,scope,summary,match,ownEvidence};
  if(typeof module==='object'&&module.exports)module.exports=api;
  root.LeadIntelUSMarket=api;
})(globalThis);
