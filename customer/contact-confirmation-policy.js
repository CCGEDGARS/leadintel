(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;root.LeadIntelContactPolicy=api;})(typeof globalThis!=='undefined'?globalThis:this,function(){
  const domain=value=>{try{return new URL(/^https?:\/\//i.test(value)?value:'https://'+value).hostname.toLowerCase().replace(/^www\./,'');}catch{return '';}};
  function level(value='public_confirmed'){return value==='public_confirmed'?'public_confirmed':'provider_verified';}
  function listedSource(email,name,url,companyDomain){
    try{const source=new URL(url),local=String(email).toLowerCase().split('@')[0];return source.protocol==='https:'&&!source.username&&!source.password&&String(name||'').trim().split(/\s+/).length>=2&&/^[a-z0-9]+(?:[._+-][a-z0-9]+)*@[a-z0-9.-]+\.[a-z]{2,}$/i.test(email)&&local.length<=64&&String(email).length<=254&&Boolean(domain(companyDomain))&&String(email).toLowerCase().endsWith('@'+domain(companyDomain))&&!/^(?:info|sales|contact|support|office|admin|hello|team|no[._-]?reply|hr|press|ir|investor[._-]?relations|recruitment|careers|jobs|privacy|procurement|purchasing|accounts|billing|reception)(?:[._+-]|$)/i.test(local);}catch{return false;}
  }
  // Owner decision, 26 December 2026: a named address on the staff's own mail domain, printed on the company's own
  // staff page, is usable although the domain is not the website's. This function checks the form only. That two
  // staff cards prove the domain is checked by the server on its saved copy of the page when the contact is saved,
  // and the server then marks the row with staffDomainMark(address); a row whose address changes loses the mark.
  const staffDomainMark=email=>'staff-page:'+String(email||'').trim().toLowerCase();
  function staffDomainSource(email,name,url,companyDomain){
    try{const source=new URL(url),site=domain(companyDomain),host=domain(source.href),address=String(email||'').trim().toLowerCase(),local=address.split('@')[0];return source.protocol==='https:'&&!source.username&&!source.password&&Boolean(site)&&(host===site||host.endsWith('.'+site))&&String(name||'').trim().split(/\s+/).length>=2&&/^[a-z0-9]+(?:[._+-][a-z0-9]+)*@[a-z0-9.-]+\.[a-z]{2,}$/i.test(address)&&local.length<=64&&address.length<=254&&!address.endsWith('@'+site)&&!address.endsWith('.'+site)&&!/@(?:gmail|googlemail|outlook|hotmail|live|msn|yahoo|ymail|icloud|me|mac|aol|gmx|web|mail|proton|protonmail|pm|yandex|inbox|zoho)\.[a-z.]{2,}$/i.test(address)&&!/^(?:info|sales|contact|support|office|admin|hello|team|no[._-]?reply|hr|press|ir|investor[._-]?relations|recruitment|careers|jobs|privacy|procurement|purchasing|accounts|billing|reception)(?:[._+-]|$)/i.test(local);}catch{return false;}
  }
  function rejectedListing(email,url,person={}){
    const address=String(email||'').trim().toLowerCase(),mailbox=person.hunterChecks?.[address],check=person.publicEmailSourceCheck;
    return ['invalid','undeliverable'].includes(mailbox?.status)||mailbox?.deliverability==='undeliverable'||Boolean(check?.status==='failed'&&String(check.email||'').trim().toLowerCase()===address&&String(check.url||'')===String(url||''));
  }
  function publicSource(email,name,url,companyDomain){
    try{const source=new URL(url);return source.protocol==='https:'&&!source.username&&!source.password&&Boolean(domain(companyDomain)&&(domain(source.href)===domain(companyDomain)||domain(source.href).endsWith('.'+domain(companyDomain))))&&String(name||'').trim().split(/\s+/).length>=2&&/^[a-z0-9]+(?:[._+-][a-z0-9]+)*@[a-z0-9.-]+\.[a-z]{2,}$/i.test(email)&&String(email).toLowerCase().endsWith('@'+domain(companyDomain))&&!/^(info|sales|contact|support|office|admin|team|noreply|hr|press)@/i.test(email);}catch{return false;}
  }
  function accepted(contact={},companyDomain='',confirmationLevel='public_confirmed',now=Date.now()){
    const addresses=[contact.normalized_email,contact.work_email,contact.email].filter(value=>value!==undefined&&value!==null&&String(value).trim()!=='').map(value=>String(value).trim().toLowerCase());
    if(new Set(addresses).size!==1)return false;
    const email=addresses[0]||'';
    if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||String(contact.name||'').trim().split(/\s+/).length<2||/^(info|sales|contact|support|office|admin|team|noreply|hr|press)@/i.test(email)||contact.archived_at)return false;
    const personal=contact.email_type==='personal'&&Boolean(contact.external_person_id);
    const staffDomain=contact.email_status==='public_listed'&&contact.source==='public_listing'&&contact.verification_provider===staffDomainMark(email)&&Boolean(contact.verified_at)&&staffDomainSource(email,contact.name,contact.public_email_url,companyDomain);
    if(!email.endsWith('@'+domain(companyDomain))&&!personal&&!staffDomain)return false;
    // Owner policy, 16 November: a named published work address is usable.
    // This records a listing, never a mailbox/deliverability verification.
    if(contact.email_status==='public_listed')return contact.source==='public_listing'&&(staffDomain||listedSource(email,contact.name,contact.public_email_url,companyDomain));
    if(String(contact.email_status).toLowerCase()==='verified')return (contact.verification_provider==='Firecrawl'&&contact.email_type==='work'&&Boolean(contact.external_person_id)&&Boolean(contact.verified_at))||[contact.verification_provider,contact.source].some(value=>['apollo','hunter','treg'].includes(String(value||'').toLowerCase()));
    const stamp=String(contact.verified_at||''),age=now-Date.parse(/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(stamp)?stamp.replace(' ','T')+'Z':stamp);
    return ['public_confirmed','provider_verified'].includes(confirmationLevel)&&contact.email_status==='public_confirmed'&&contact.verification_provider==='Public source'&&publicSource(email,contact.name,contact.public_email_url,companyDomain)&&age>=0&&age<30*86400000;
  }
  return {level,publicSource,listedSource,staffDomainSource,staffDomainMark,rejectedListing,accepted};
});
