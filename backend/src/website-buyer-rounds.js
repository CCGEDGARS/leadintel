export const WEBSITE_BUYER_ROUND_LIMITS=Object.freeze({read:10,search:10,apollo:4,independent:2});
export const websiteBuyerTaskKind=(kind,value)=>kind==='search'&&value.startsWith('Apollo people search')?'apollo':kind;
export const websiteBuyerTaskPhase=(round,phase)=>`website-${round}-${phase}`;

export function websiteBuyerQueries(candidate,roles,deep,D){
 const company=candidate.company;
 const people=(candidate.people||[]).slice(0,5);
 const missing=roles.filter(role=>!people.some(person=>person.matchedBuyerRole===role));
 const gaps=people.flatMap(person=>{
  const subject=`"${person.publicName||person.name}" "${company}"`;
  return [
   ...(!person.publicLinkedinUrl&&!person.linkedin_url?[`${subject} LinkedIn`]:[]),
   ...(!person.publicEmail?[`${subject} work email`]:[]),
   ...(!person.publicPhone?[`${subject} direct phone`]:[])
  ];
 });
 const queries=[...missing.map(role=>`"${company}" ${candidate.market||''} ${D.localBuyerRoleAliases(role,candidate.market).slice(0,3).join(' ')}`.trim()),...gaps];
 return [...new Set(queries)].slice(0,deep?3:5).map(query=>deep?query+' current official source ' +(candidate.market||candidate.domain):query);
}

// The related company's own page must identify both the named buyer and its
// relationship with the target. A search snippet or shared surname is insufficient.
export function websiteBuyerAffiliations(candidate,pages,D){
 const company=String(candidate.company||'').replace(/\s+(?:a\/s|aps|ltd|inc|gmbh|llc)\.?$/i,'').toLowerCase();
 if(!company)return [];
 const affiliations=[];
 for(const page of pages){
  const domain=D.canonicalDomain(page.url);
  if(!page.sourceRead||!domain||domain===candidate.domain||D.isBlockedDomain(domain))continue;
  const body=String(page.markdown||'').toLowerCase();
  const lines=body.split(/[\n.!?]+/);
  if(!lines.some(line=>line.includes(company)&&/spin[- ]?off from|subsidiary of|sister company (?:of|to)|part of the same group|datterselskab af|søsterselskab til/.test(line)))continue;
  for(const person of candidate.people||[]){
   const name=person.publicName||person.name;
   if(!D.hasFullBuyerName(name)||!body.includes(name.toLowerCase())||person.publicLinkedinUrl||person.linkedin_url)continue;
   affiliations.push({domain,name});
  }
 }
 return [...new Map(affiliations.map(item=>[item.domain+'|'+item.name,item])).values()].slice(0,2);
}
