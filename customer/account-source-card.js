// Sites that need the customer's own account. LeadIntel never logs in: it says what the site holds, opens it for the
// customer, and takes in a file the customer may export. The file is read in the browser; only website addresses are sent.
(function(root,factory){
  const api=factory(root);
  if(typeof module!=='undefined'&&module.exports)module.exports=api;
  else root.LeadIntelAccountSources=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(root){
  'use strict';
  const CHECKED='26 Dec 2026',CAP=1500,PER_CALL=500,CALL_CHARS=20000;
  const NO_ROBOTS='Its terms do not allow automatic collection without permission. Keep monitoring off.';
  // Read from the sites' own pages and terms on the date above. No account was opened, so nothing here is seen behind a login.
  const KNOWN=[
    {hosts:['lursoft.lv'],adds:'Latvian company reports: turnover, profit, employees and people.',price:'from €21 a month',rule:NO_ROBOTS},
    {hosts:['lassox.com'],adds:'Danish company data: employees, accounts, management and owners.',rule:NO_ROBOTS},
    {hosts:['datapeeps.dk'],adds:'Danish company lists with CVR numbers and direct phones. Exports to Excel or CSV.',price:'from 800 DKK a month',rule:NO_ROBOTS},
    {hosts:['licitationen.dk','metal-supply.dk'],adds:'Full trade news articles. Headlines are public.',rule:NO_ROBOTS},
    {hosts:['projektagenten.dk'],adds:'Danish building projects with possible supplier work.',price:'30,000 DKK a year for all Danish phases',rule:'One login is for one person. We found no rule on automatic reading.',noExport:true},
    {hosts:['byggfakta.com','byggfakta.dk'],adds:'Nordic building projects with decision-makers.'},
    {hosts:['mercell.com'],adds:'Tender documents, matching and early signals.'}
  ];
  const clean=value=>String(value??'').replace(/\s+/g,' ').trim();
  const esc=value=>clean(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const under=(host,parent)=>host===parent||host.endsWith(`.${parent}`);
  function hostOf(value){
    const text=clean(value).split(/[\s;,]+/)[0]||'';
    if(!text||text.includes('@'))return '';
    try{
      const url=new URL(/^https?:\/\//i.test(text)?text:`https://${text}`),host=url.hostname.replace(/^www\./i,'').toLowerCase();
      return /^[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:[a-z]{2,}|xn--[a-z0-9-]+)$/.test(host)?host:'';
    }catch{return '';}
  }
  const facts=url=>{const host=hostOf(url);return host?KNOWN.find(site=>site.hosts.some(parent=>under(host,parent)))||null:null;};
  const needsAccount=source=>Boolean(facts(source?.url))||Boolean(source?.authMode&&source.authMode!=='public');

  // Addresses that many companies share say nothing about one company's own website.
  const SOCIAL=['linkedin.com','facebook.com','instagram.com','youtube.com','x.com','twitter.com','google.com','goo.gl'];
  const MAILBOX=/^(?:gmail|googlemail|hotmail|outlook|live|msn|yahoo|ymail|icloud|me|mac|aol|gmx|web|t-online|freenet|proton|protonmail|mail|inbox|youseemail|stofanet|jubii|ofir|tdcadsl|tele2|apollo|one)\.(?:[a-z]{2,4}|co\.uk)$/;
  // One mail domain under three different company names is a bookkeeper or a mail provider; three contacts of one
  // company are not. Without a company column the domain is kept: the list that reads the site refuses a wrong kind.
  const SHARED_MAIL=3,COMPANY=/^(?:cvr.*|company(?: name)?|firma(?:navn)?|firmenname|unternehmen|virksomhed(?:snavn|ens navn)?|selskab(?:snavn)?|organi[sz]ation(?: name)?|uzņēmums|uzņēmuma nosaukums|nosaukums)$/i;
  function mailHost(value){
    const found=clean(value).match(/^(?:mailto:)?[^\s@;,<>]+@([^\s@;,<>]+)/i),host=found?hostOf(found[1]):'';
    return host&&!MAILBOX.test(host)?host:'';
  }
  // The column with the most DIFFERENT addresses: a column of profile links on the database's own site has only one.
  function bestColumn(rows,read){
    const seen=[];
    for(const row of rows)row.forEach((cell,index)=>{const host=read(cell);if(host)(seen[index]||=new Set()).add(host);});
    let best=-1;seen.forEach((hosts,index)=>{if(hosts&&hosts.size>(seen[best]?.size||0))best=index;});
    return {index:best,count:seen[best]?.size||0};
  }
  function companySites(sheets,sourceUrl=''){
    const own=facts(sourceUrl)?.hosts||[hostOf(sourceUrl)].filter(Boolean);
    const site=value=>{const host=hostOf(value);return host&&![...own,...SOCIAL].some(parent=>under(host,parent))?host:'';};
    const mail=value=>{const host=mailHost(value);return host&&!own.some(parent=>under(host,parent))?host:'';};
    let best=null;
    for(const sheet of Array.isArray(sheets)?sheets:[]){
      const rows=(sheet?.rows||[]).filter(row=>Array.isArray(row)&&row.some(clean)).map(row=>Array.from(row,clean));
      const web=bestColumn(rows,site),post=bestColumn(rows,mail),count=web.count+post.count;
      if(count&&(!best||count>best.count))best={rows,web,post,count};
    }
    if(!best)return {sites:[],rows:0,fromEmail:0,without:0,repeated:0,left:0};
    const webOf=row=>site(row[best.web.index]),mailOf=row=>mail(row[best.post.index]);
    const start=best.rows.findIndex(row=>webOf(row)||mailOf(row)),data=start?best.rows.slice(1):best.rows;
    const names=best.rows.slice(0,start).map(row=>row.findIndex(cell=>COMPANY.test(cell))).find(index=>index>=0)??-1;
    const used=new Map();for(const row of names<0?[]:data){const host=mailOf(row);if(host)used.set(host,(used.get(host)||new Set()).add(row[names]||''));}
    const sites=new Set();let fromEmail=0,without=0,repeated=0;
    for(const row of data){
      const direct=webOf(row),byMail=direct?'':mailOf(row),host=direct||(byMail&&(used.get(byMail)?.size||0)<SHARED_MAIL?byMail:'');
      if(!host)without++;
      else if(sites.has(host))repeated++;
      else{sites.add(host);if(!direct)fromEmail++;}
    }
    const all=[...sites];
    return {sites:all.slice(0,CAP),rows:data.length,fromEmail,without,repeated,left:Math.max(0,all.length-CAP)};
  }
  function batches(sites){
    const out=[];let part=[],size=0;
    for(const host of sites){
      if(part.length&&(part.length>=PER_CALL||size+host.length+3>CALL_CHARS)){out.push(part);part=[];size=0;}
      part.push(host);size+=host.length+3;
    }
    if(part.length)out.push(part);
    return out;
  }
  const many=(count,one,more)=>`${count.toLocaleString('en-GB')} ${count===1?one:more}`;
  function preview(found){
    if(!found.sites.length)return 'No company websites were found in this file. It needs a column with websites or company e-mail addresses.';
    return [`${many(found.rows,'row','rows')} read, ${many(found.sites.length+found.left,'company website','company websites')} found.`,
      found.fromEmail?`${many(found.fromEmail,'website comes','websites come')} from the company e-mail address.`:'',
      found.without?`${many(found.without,'row has','rows have')} no website and will be left out.`:'',
      found.repeated?`${many(found.repeated,'row repeats','rows repeat')} a website.`:'',
      found.left?`One file adds up to ${CAP.toLocaleString('en-GB')}, so the last ${found.left.toLocaleString('en-GB')} are left out.`:''].filter(Boolean).join(' ');
  }
  function outcome(total,market){
    return [`${many(total.added,'company was','companies were')} added for ${market}.`,
      total.known?`${many(total.known,'was','were')} already known.`:'',
      total.notCompanies?`${many(total.notCompanies,'address is','addresses are')} not a company website.`:'',
      total.added?`They are not checked yet. Your next company list for ${market} checks them.`:''].filter(Boolean).join(' ');
  }

  const READ={full:'LeadIntel could read this page',partial:'LeadIntel could read part of this page',no_access:'LeadIntel could not read this page'};
  function publicPart(source){
    const status=source.anonymousAccessStatus&&READ[source.anonymousAccessStatus]?source.anonymousAccessStatus:source.accessStatus;
    if(!READ[status])return 'Not tested yet. Press Test Access.';
    const fields=status==='no_access'?[]:(source.extractableFields||[]).map(field=>clean(field).replaceAll('_',' '));
    return `${READ[status]}${fields.length?`: ${fields.join(', ')}`:''}.`;
  }
  const line=(label,text)=>text?`<li><b>${label}:</b> ${esc(text)}</li>`:'';
  function panel(source,markets=[]){
    if(!needsAccount(source))return '';
    const site=facts(source.url)||{},places=[...new Set((Array.isArray(markets)?markets:[]).map(clean).filter(Boolean))];
    const about=(source.geography||[]).map(value=>clean(value).toLowerCase()),guess=places.length===1?places[0]:places.find(place=>about.includes(place.toLowerCase()))||'';
    const upload=site.noExport?'':`<div class="source-account-upload" data-account-upload hidden>${places.length?`<label>Country of these companies<select data-account-market><option value="">Choose a country</option>${places.map(place=>`<option ${place===guess?'selected':''}>${esc(place)}</option>`).join('')}</select></label><label>Excel or CSV file<input type="file" data-account-file accept=".xlsx,.xls,.csv"></label><label class="source-account-right"><input type="checkbox" data-account-right> I am allowed to use this file here</label><p>The file stays on your computer. LeadIntel takes only the website addresses.</p><p data-account-status role="status"></p><button type="button" class="primary-btn" data-account-add disabled>Add companies</button>`:'<p>Choose a target market in Setup first.</p>'}</div>`;
    return `<section class="source-account" data-account-source><h4>The full content needs your own account</h4><ul>${line('Without an account',publicPart(source))}${line('The account adds',site.adds)}${line('Price',site.price?`${site.price} (checked ${CHECKED})`:'')}${line('Rule',site.rule?`${site.rule} (Terms checked ${CHECKED}.)`:'')}${site.noExport?line('File','This site offers no file export.'):''}</ul><p>You make the account and accept the terms yourself. LeadIntel does not log in and never asks for the password.</p><div class="source-account-actions"><a class="secondary-btn" href="${esc(source.url)}" target="_blank" rel="noopener noreferrer">Open site</a>${site.noExport?'':'<button type="button" class="secondary-btn" data-account-toggle aria-expanded="false">Add companies from a file</button>'}</div>${upload}</section>`;
  }
  const css='.source-account{margin-top:14px;padding:14px 16px;border:1px solid #e6d9ae;border-radius:12px;background:#fffaf0}.source-account h4{margin:0 0 8px;font-size:15px}.source-account ul{margin:0;padding-left:18px;font-size:13px;line-height:1.55}.source-account p{margin:8px 0 0;font-size:13px;line-height:1.5;color:#53645e}.source-account-actions{display:flex;gap:8px;flex-wrap:wrap;margin-top:12px}.source-account-actions a{text-decoration:none}.source-account-upload{display:grid;gap:10px;margin-top:12px;padding-top:12px;border-top:1px solid #e6d9ae}.source-account-upload[hidden]{display:none}.source-account-upload label{display:grid;gap:5px;font-size:13px;max-width:420px}.source-account-upload select,.source-account-upload input[type=file]{min-width:0;padding:9px;border:1px solid #ced9d4;border-radius:8px;background:#fff}.source-account-upload .source-account-right{display:flex;align-items:center;gap:7px}.source-account-upload .primary-btn{justify-self:start}.source-account-upload p{margin:0}';

  async function readFile(file){
    const XLSX=root.LeadIntelXlsx||await import('https://cdn.jsdelivr.net/npm/xlsx@0.18.5/+esm');
    const book=XLSX.read(await file.arrayBuffer(),{type:'array'});
    return book.SheetNames.map(name=>({name,rows:XLSX.utils.sheet_to_json(book.Sheets[name],{header:1,defval:'',raw:false})}));
  }
  // `host` gives {api, toast, workspaceId, source(id)} from the Preferred Sources window.
  function bind(modal,host){
    const picked=new WeakMap();
    const part=(box,name)=>box.querySelector(`[data-account-${name}]`);
    const ready=box=>{part(box,'file').disabled=part(box,'market').disabled=box.dataset.busy==='1';part(box,'add').disabled=!(picked.get(box)?.sites.length&&part(box,'market').value&&part(box,'right').checked)||box.dataset.busy==='1';};
    const say=(box,text)=>{part(box,'status').textContent=text;};
    async function choose(box,input){
      const file=input.files?.[0],workspace=host.workspaceId();
      picked.delete(box);ready(box);say(box,file?'Reading the file…':'');
      if(!file)return;
      try{
        const source=host.source(box.closest('[data-source-id]')?.dataset.sourceId),found=companySites(await readFile(file),source?.url||'');
        if(input.files?.[0]!==file)return;
        picked.set(box,{...found,workspace});say(box,preview(found));
      }catch{if(input.files?.[0]===file)say(box,'This file could not be read. Save it as Excel or CSV and try again.');}
      ready(box);
    }
    async function add(box){
      const found=picked.get(box),market=part(box,'market').value;
      if(!found?.sites.length||!market||!part(box,'right').checked||box.dataset.busy==='1')return;
      const total={added:0,known:0,notCompanies:0};box.dataset.busy='1';ready(box);say(box,'Adding companies…');
      try{
        for(const sites of batches(found.sites)){
          if(host.workspaceId()!==found.workspace)throw new Error('The workspace changed. Choose the file again.');
          const result=await host.api('/api/company-lists',{method:'POST',body:JSON.stringify({action:'offer_sites',market,sites})});
          for(const key of Object.keys(total))total[key]+=Number(result[key])||0;
        }
        picked.delete(box);part(box,'file').value='';
        say(box,outcome(total,market));host.toast(outcome(total,market));
      }catch(error){
        const done=total.added+total.known+total.notCompanies;
        say(box,`${done?`${many(total.added,'company was','companies were')} added before it stopped. `:''}${error?.message||'The companies could not be added.'}`);host.toast(error?.message||'The companies could not be added.');
      }finally{delete box.dataset.busy;ready(box);}
    }
    modal.addEventListener('click',event=>{
      const toggle=event.target.closest('[data-account-toggle]');
      if(toggle){const box=toggle.closest('[data-account-source]').querySelector('[data-account-upload]');box.hidden=!box.hidden;toggle.setAttribute('aria-expanded',String(!box.hidden));return;}
      const button=event.target.closest('[data-account-add]');if(button)void add(button.closest('[data-account-upload]'));
    });
    modal.addEventListener('change',event=>{
      const box=event.target.closest('[data-account-upload]');if(!box)return;
      if(event.target.matches('[data-account-file]'))void choose(box,event.target);else ready(box);
    });
  }
  return {facts,needsAccount,companySites,batches,preview,outcome,panel,bind,css,CAP};
});
