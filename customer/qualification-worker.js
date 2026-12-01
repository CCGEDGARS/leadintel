importScripts('./evidence-policy.js?operating-evidence=20261020-v5&companies-audit=20261031-v1&company-exclusions=20261113-v1&company-exclusion-bounds=20261113-v1&publication-dateline=20261126-v1','./market-engine.js?search-relevance=20261020-v1&strategy-audit=20261030-v1','./discovery-engine.js?operating-evidence=20261020-v5&strategy-audit=20261030-v1&companies-audit=20261031-v1&company-exclusions=20261113-v1&company-exclusion-bounds=20261113-v1&offer-engine=20261114-v13&publication-dateline=20261126-v1&list-review=20261130-v1&staff-card-title-above=20261130-v1&staff-card-direct-read=20261130-v1&staff-card-portrait-roles=20261130-v1&staff-card-page-title=20261201-v1&staff-directory=20261201-v1&staff-card-lists=20261201-v1&staff-title-above=20261201-v1&section-headings=20261201-v1&staff-from-addresses=20261201-v1&bold-name-proof=20261201-v1&page-name-form=20261201-v1&decision-makers=20261130-v1&website-project-fit=20261201-v1');
self.onmessage=event=>{
  const {profile,market,rows}=event.data;
  const results=rows.map(row=>({id:row.id,result:LeadIntelDiscovery.assessCompanyQualification(row.candidate,profile,market,row.settings)}));
  self.postMessage({results});
};
