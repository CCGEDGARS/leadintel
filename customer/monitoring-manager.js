(function(root,factory){const api=factory(root);if(typeof module==='object'&&module.exports)module.exports=api;else root.LeadIntelMonitoringManager=api;})(typeof globalThis==='object'?globalThis:this,function(root){
'use strict';
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let automaticDeliveryAvailable=false,formats=[],overview=[],deps,dialog,context,returnFocus,monitors=[],categories=[],role='',strategyCurrent=false,edit=null,preview=null,categoryEdit=null,categoryBack=null,categoryBackDirty=false,dirty=false,busy=false,ticket=0,cacheScope='',legacyReturn=null;
const model=()=>root.LeadIntelMonitoringModel;
const current=()=>context&&deps.current(context);
const available=()=>categories.filter(c=>!c.archived);
const opts=(items,value)=>items.map(([id,label])=>'<option value="'+esc(id)+'" '+(id===value?'selected':'')+'>'+esc(label)+'</option>').join('');
function categoryOptions(value){return opts([...Object.entries(model().PURPOSES),...available().map(c=>[c.id,c.name]),['add-category','+ Add category…']],value);}
function selection(value){const c=available().find(c=>c.id===value);return c?{purpose:c.purpose,categoryId:c.id,categoryDefinitionHash:c.definition_hash,queryTerms:c.criteria?.queryTerms||[],excludeTerms:c.criteria?.excludeTerms||[]}:Object.hasOwn(model().PURPOSES,value)?{purpose:value}:{};}
function field(name){return dialog.querySelector('[name="'+name+'"]');}
function say(text){const el=dialog.querySelector('[data-mm-notice]');if(el){el.textContent=text;el.focus({preventScroll:true});}}
async function api(path,method='GET',body){const owner=context;if(!current())throw Error('Workspace changed. Reopen Monitors.');const value=await deps.api('/api/market-monitoring'+path,{method,...(body?{body:JSON.stringify(body)}:{})},owner);if(context!==owner||!current())throw Error('Workspace changed. Reopen Monitors.');return value;}
function shell(title='Website monitors'){dialog.innerHTML='<header><div><span class="eyebrow">Monitoring</span><h2 id="monitoring-manager-title">'+esc(title)+'</h2></div><button type="button" data-mm="close" aria-label="Close monitor settings">×</button></header><p data-mm-notice role="status" aria-live="polite" tabindex="-1"></p><section data-mm-content></section>';}
function content(html){dialog.querySelector('[data-mm-content]').innerHTML=html;dirty=false;}
function health(m){const h=model().monitorHealth(m);return '<div class="mm-health '+(h.blocked?'mm-health-error':'')+'"><strong>'+esc(h.status)+'</strong><p>Last successful check: '+esc(h.lastSuccess)+'</p><p>Next planned check: '+esc(h.next)+'</p>'+(h.issue?'<p>'+esc(h.issue)+'</p>':'')+'</div>';}
function metrics(id){
 const m=overview.find(x=>x.monitor_id===id);
 if(!m)return '';
 const keys=[['opportunities','New','Jaunas'],['reviewed','Reviewed','Izskatītas'],['dismissed','Dismissed','Noraidītas'],['drafts','Drafts','Melnraksti'],['queued','Queued','Rindā'],['sent','Sent','Nosūtītas'],['replies','Replies','Atbildes'],['held','Held','Aizturētas']];
 return '<div class="radar-metrics">'+keys.map(([k,en,lv])=>'<span>'+lang(en,lv)+' <b>'+Number(m[k]||0)+'</b></span>').join('')+'</div>';
}
function list(){edit=null;preview=null;categoryEdit=null;shell('Opportunity Radar');const canWrite=['owner','researcher'].includes(role);content('<p>Each monitor has its own websites, criteria and schedule. All findings come together in the Monitoring inbox.</p><div class="mm-toolbar"><button class="radar-add" data-mm="radar" '+(!canWrite?'disabled':'')+'>'+lang('New Opportunity Radar','Jauns iespēju radars')+'</button><button data-mm="add"  '+(!canWrite?'disabled':'')+'>'+lang('+ Classic monitor','+ Parastā uzraudzība')+'</button><button data-mm="inbox">Open Monitoring inbox →</button><button data-mm="refresh">Refresh</button></div>'+(strategyCurrent?'':'<p class="mm-warning">Approve Strategy in Step 3 before enabling scheduled checks. You can save paused drafts now. <button data-mm="strategy">Review Strategy →</button></p>')+'<div class="mm-list">'+monitors.map(m=>'<article class="mm-card"><div><span class="mm-tag">'+esc(m.archived?'Archived':m.enabled?'Active':'Paused')+' · '+esc(cadence(m))+' · '+esc(m.researchDepth)+'</span><h3>'+esc(m.name)+'</h3><p>'+esc(available().find(c=>c.id===m.workflow.categoryId)?.name||model().PURPOSES[m.workflow.purpose])+' · '+m.customSources.length+' website'+(m.customSources.length===1?'':'s')+'</p>'+health(m)+metrics(m.id)+'</div><div class="mm-toolbar"><button data-mm="edit" data-id="'+esc(m.id)+'" '+(m.archived?'disabled':'')+'>'+(m.id==='legacy'?'Open settings':'Edit / test')+'</button><button data-mm="history" data-id="'+esc(m.id)+'">History</button>'+(m.enabled&&canWrite?'<button data-mm="pause" data-id="'+esc(m.id)+'">Pause</button>':'')+(m.id!=='legacy'&&!m.archived&&canWrite?'<button data-mm="archive" data-id="'+esc(m.id)+'">Archive</button>':'')+'</div></article>').join('')+'</div>'+(!monitors.length?'<p class="mm-empty">No monitors saved yet. Add a monitor, test a public page, then enable its schedule.</p>':'')+'<details><summary>Workspace categories ('+categories.length+')</summary><p>Categories are reusable search criteria. A category’s base type determines which fields can be extracted.</p>'+(role==='owner'?'<button data-mm="category-new">+ Add category</button>':'')+categories.map(c=>'<div class="mm-category"><span><strong>'+esc(c.name)+'</strong> · '+esc(model().PURPOSES[c.purpose])+(c.archived?' · Archived':'')+'</span>'+(role==='owner'?'<button data-mm="category-edit" data-id="'+esc(c.id)+'">Edit category</button>':'')+'</div>').join('')+'</details><p class="mm-footnote">Quick: up to 4 searches or page reads per monitor per run. Deep: up to 12. Each enabled monitor uses your connected credits independently. Creating a monitor does not approve or send messages.</p>');}
async function load(){const own=++ticket;const [m,c]=await Promise.all([api('/monitors'),api('/categories')]);if(own!==ticket||!current())return;monitors=m.monitors;automaticDeliveryAvailable=m.automaticDeliveryAvailable===true;formats=m.formats??deps.templates?.()??[];overview=m.overview||[];categories=c.categories;role=m.role;strategyCurrent=m.strategyCurrent;cacheScope=JSON.stringify(context);list();}
const lang=(en,lv)=>/^lv/i.test(root.document.documentElement?.lang||'')?lv:en;
const cadence=m=>m.workflow?.radar?.intervalHours?lang('Every ','Ik pēc ')+m.workflow.radar.intervalHours+lang(' h',' st.'):m.frequency;
function radarForm(w){
 const r=w.radar;if(!r)return '';
 return '<div class="radar-plan mm-wide"><span class="eyebrow">Opportunity Radar</span><label>'+lang('What would make a company worth contacting?','Kāds notikums liecinātu par sadarbības iespēju?')+
 '<textarea name="brief" rows="2" maxlength="800" placeholder="'+lang('Find companies recruiting sales managers in Denmark.','Atrodi uzņēmumus, kas Dānijā meklē pārdošanas vadītājus.')+'">'+esc(r.brief)+'</textarea></label>'+
 '<div class="mm-toolbar"><button data-mm="suggest">'+lang('Find sources & suggest triggers','Ieteikt avotus un meklēšanas frāzes')+'</button><button data-mm="skills">'+lang('Choose writing skills','Izvēlēties rakstīšanas prasmes')+'</button></div>'+
 '<div data-radar-skills>'+esc(r.skillRefs.length?lang('Skills selected: ','Izvēlētās prasmes: ')+r.skillRefs.length:'')+'</div>'+
 '<small>'+lang('Optional AI search. You can also enter phrases and URLs below. Each phrase is an alternative.','MI meklēšana nav obligāta. Varat ievadīt frāzes un adreses zemāk. Pietiek ar vienu atbilstošu frāzi.')+'</small><div data-radar-results aria-live="polite"></div></div>';
}
function radarRules(w){
 const r=w.radar;if(!r)return '';
 const input=(key,title,kind='text',extra='')=>'<label>'+title+'<input name="'+key+'" type="'+kind+'" '+extra+' value="'+esc(r[key])+'"></label>';
 return input('target',lang('Organization name contains (optional)','Uzņēmuma nosaukumā ietilpst (pēc izvēles)'),'text','maxlength="140"')+input('maxAgeHours',lang('Maximum age in hours','Maksimālais vecums stundās'),'number','min="1" max="2160"')+
 input('operations',lang('Operations per check','Darbību skaits vienā pārbaudē'),'number','min="1" max="12"')+
 '<small class="mm-wide">'+lang('The first successful check of each source records a baseline. Only new or changed, dated matches trigger alerts. Pages rotate within the per-check limit. Date-only notices use midnight UTC.','Pirmajā sekmīgajā pārbaudē saglabājam sākotnējo stāvokli. Paziņosim tikai par jauniem vai mainītiem ierakstiem ar datumu. Avotus pārbaudām secīgi noteiktā limita ietvaros. Ja nav norādīts laiks, izmantojam pusnakti pēc UTC.')+'</small>';
}
function writingControls(r){
 const money=(key,en,lv)=>'<label>'+lang(en,lv)+'<input type="number" min="0.0001" max="99999.9999" step="0.0001" name="'+key+'" value="'+esc(r[key]??'')+'"></label>';
 const input=(key,en,lv,n)=>'<label>'+lang(en,lv)+'<input name="'+key+'" maxlength="'+n+'" value="'+esc(r[key])+'"></label>';
 return '<section class="mm-wide radar-plan" data-writing-controls><strong>'+lang('Message setup','Ziņojuma iestatījumi')+'</strong><div class="mm-grid">'+
 '<label>'+lang('How to write','Sagatavošana')+'<select name="writing">'+opts([['personalized',lang('AI-personalized template','MI personalizēta veidne')],['fixed',lang('Fixed template','Fiksēta veidne')],['original',lang('Fully AI-generated · review','MI veidots ziņojums · pārskatīt')]],r.writing)+'</select></label>'+
 '<label data-live>'+lang('AI requests per day (UTC)','MI pieprasījumi dienā (UTC)')+'<input type="number" min="1" max="25" name="aiLimit" value="'+r.aiLimit+'"></label></div>'+
 '<details data-live'+(r.dailyEuro?' open':'')+'><summary>'+lang('Optional daily writing budget (€)','Tekstu veidošanas dienas budžets (€)')+'</summary><div class="mm-grid">'+
 money('dailyEuro','Estimated € per UTC day','Aplēstais limits dienā (UTC), €')+money('euroRate','Highest € per million tokens','Augstākā maksa par miljonu tokenu, €')+'</div>'+
 '<small>'+lang('Enter the higher input or output rate for your model. Scheduled writing reserves one token per UTF-8 byte plus 776 tokens, even on failure. Excludes research. This estimate cannot cap your provider bill. Clear both fields for request limits only.','Norādiet lielāko no modeļa ievades un izvades cenām. Katram plānotajam tekstam rezervē vienu tokenu par UTF-8 baitu un vēl 776 tokenus arī kļūdas gadījumā. Izpēte nav iekļauta. Aplēse neierobežo pakalpojuma sniedzēja rēķinu. Atstājiet abus laukus tukšus, lai ierobežotu tikai pieprasījumu skaitu.')+'</small></details>'+
 '<div class="mm-grid" data-live>'+input('language','Language','Valoda',40)+input('tone','Tone','Tonis',60)+input('offer','Offer for AI writing','Piedāvājums MI tekstam',400)+
 '<small>'+lang('One writing request per new scheduled match. Failed requests count. Original emails always require review.','Viens MI pieprasījums katrai jaunai atbilstībai. Arī neveiksmīgie tiek uzskaitīti. MI veidotie e-pasti ir jāpārskata.')+'</small></div>'+
 '<label data-openings>'+lang('Approved openings · one per line, up to four. AI selects one for automatic delivery.','Apstiprinātie ievadi · līdz četriem, katru savā rindā. MI izvēlas vienu automātiskai sūtīšanai.')+'<textarea name="alternatives" rows="3" placeholder="I noticed {{event}}.">'+esc(r.alternatives)+'</textarea></label>'+
 '<div data-library><pre data-script-preview style="white-space:pre-wrap;overflow-wrap:anywhere;max-height:12rem;overflow:auto"></pre>'+
 (role==='owner'?'<details data-compose><summary>'+lang('Create a template in My templates','Izveidot veidni sadaļā Manas veidnes')+'</summary><p>'+lang('Shared with Messages → Script Library. Use fields such as','Pieejama arī skriptu bibliotēkā. Pieejamie lauki')+' {{buyerCompany}}, {{event}}, {{reference}}, {{jobRole}}, {{sender}}, {{offer}}.</p>'+
 '<label>'+lang('Template name','Veidnes nosaukums')+'<input name="scriptName" maxlength="80"></label><label>'+lang('Subject','Temats')+'<input name="scriptSubject" maxlength="500"></label><label>'+lang('Email body','E-pasta teksts')+'<textarea name="scriptBody" rows="6" maxlength="12000"></textarea></label><button type="button" data-mm="script">'+lang('Save and select template','Saglabāt un atlasīt veidni')+'</button></details>':'')+'</div></section>';
}
async function createScript(){
 const value=k=>field(k).value.trim(),owner=context;
 const payload={name:value('scriptName'),subject:value('scriptSubject'),body:value('scriptBody'),channel:'email',style:'original',expectedRevision:0};
 if(!payload.name||!payload.subject||!payload.body)throw Error(lang('Complete all three template fields.','Aizpildiet visus trīs veidnes laukus.'));
 const form=dialog.querySelector('[data-compose]');
 form.dataset.id ||= 'personal-'+root.crypto.randomUUID();
 const result=await deps.api('/api/script-library/personal/'+form.dataset.id,{method:'PUT',body:JSON.stringify(payload)},owner);
 if(owner!==context||!current()||!form.isConnected)return;
 const t=result.script;
 formats.unshift(t);
 const select=field('templateId'),option=root.document.createElement('option');
 option.value=t.id;option.textContent=t.name;select.append(option);select.value=t.id;
 for(const key of ['scriptName','scriptSubject','scriptBody'])field(key).value='';
 delete form.dataset.id;form.open=false;dirty=true;preview=null;ruleState();
 say(lang('Template saved in Messages and selected. Save your monitor next.','Veidne saglabāta un atlasīta. Saglabājiet uzraudzību.'));
}
// Delivery is workspace-wide. Never turn it on as a side effect of a monitor save.
async function reviewDelivery(){
 const owner=context;
 const status=async()=>{
  const data=await deps.api('/api/outreach-automation/status',{},owner);
  if(!current()||owner!==context)throw Error('Workspace changed. Reopen Radar.');
  return data;
 };
 const {usage,queue,policy:p}=await status();
 if(!usage.mailboxEmail)throw Error(lang('Connect the owner’s Gmail in Setup.','Pievienojiet īpašnieka Gmail kontu iestatījumos.'));
 if(p.automaticDelivery!=='enabled'||p.paused||p.emergencyStop)throw Error(lang('Delivery is stopped or unavailable. Check workspace controls.','Sūtīšana apturēta vai nav pieejama. Pārbaudiet iestatījumus.'));
 const info=usage.mailboxEmail+' · '+p.timezone+' · '+p.sendWindowStart+'–'+p.sendWindowEnd+' · '+p.workingDays.join(', ')+' · '+lang('Daily limits, workspace / mailbox ','Dienas limiti, darbvieta / pastkaste ')+p.workspaceDailyLimit+' / '+p.mailboxDailyLimit;
 if(p.enabled&&p.mode==='automatic')return say(lang('Workspace delivery enabled. ','Darbvietas sūtīšana ieslēgta. ')+info);
 if(queue.queued||queue.blockedByLimit||queue.sequences.length||p.approvedWorkflow)throw Error(lang('Review existing queues in Delivery before enabling workspace sending.','Pirms ieslēgšanas pārbaudiet esošo rindu sūtīšanas sadaļā.'));
 const review=lang('Enable automatic delivery for this entire workspace? Previously approved messages may be sent. This does not activate this monitor.','Ieslēgt automātisku sūtīšanu visai darbvietai? Var tikt nosūtīti iepriekš apstiprinātie ziņojumi. Šī uzraudzība paliks neaktīva.');
 if(!await confirm(review+'\n'+info,lang('Workspace delivery','Darbvietas sūtīšana'),lang('Enable automatic delivery','Ieslēgt automātisku sūtīšanu')))return;
 const check=await status();
 if(check.usage.mailboxEmail!==usage.mailboxEmail||JSON.stringify(check.policy)!==JSON.stringify(p)||JSON.stringify(check.queue)!==JSON.stringify(queue))throw Error('Delivery settings changed. Review again.');
 await deps.api('/api/outreach-automation/policy',{method:'PUT',body:JSON.stringify({mode:'automatic',enabled:true})},owner);
 const saved=await status();
 if(!saved.policy.enabled||saved.policy.mode!=='automatic')throw Error('Automatic delivery could not be confirmed.');
 say(lang('Workspace delivery enabled. Review the monitor separately.','Sūtīšana ieslēgta. Atsevišķi pārskatiet uzraudzību.'));
}
function radarDelivery(w){
 const r=w.radar;if(!r)return '';
 if(w.purpose==='court')return '<p class="mm-warning mm-wide">'+lang('Internal case review only. Outreach to court parties is disabled.','Tikai lietas iekšējai izvērtēšanai. Ziņojumu sūtīšana lietas dalībniekiem ir izslēgta.')+'</p>';
 return writingControls(r)+'<div class="mm-wide" data-radar-letter><p data-radar-format class="mm-footnote"></p><label>'+lang('Optional opening for the personal format','Neobligāts ievads personīgajai veidnei')+
 '<textarea name="intro" maxlength="420" rows="2">'+esc(r.intro)+'</textarea></label><small>'+lang('The AI opening stays editable. Only the approved text and named fields are used on future runs.','MI ieteikto ievadu varat rediģēt. Turpmāk izmantosim tikai apstiprināto tekstu un norādītos laukus.')+'</small></div>'+
 (['custom','hiring'].includes(w.purpose)?'<label class="mm-wide" data-radar-audience>'+lang('Who receives it','Kam sūtīt')+'<select name="audience">'+opts([['single',lang('One fixed business mailbox','Vienai noteiktai uzņēmuma adresei')],['crm',lang('Each watched company’s confirmed buyer from CRM','Katra uzraudzītā uzņēmuma apstiprinātajam pircējam no CRM')]],r.audience||'single')+'</select><small>'+lang('CRM: every website above must belong to a saved CRM company with a confirmed work email on its own domain. Note: email marketing rules (consent) differ by country. You decide.','CRM: katrai vietnei jāpieder CRM uzņēmumam ar apstiprinātu darba e-pastu tā domēnā. Piezīme: e-pasta mārketinga noteikumi (piekrišana) atšķiras pa valstīm. Jūs izlemjat.')+'</small></label>':'')+
 (role==='owner'&&['custom','hiring'].includes(w.purpose)?'<div class="radar-plan mm-wide" data-radar-rule><button type="button" data-mm="delivery">'+lang('Check or enable workspace delivery','Pārbaudīt vai ieslēgt sūtīšanu darbvietā')+'</button><label class="radar-choice"><input type="checkbox" name="auto" '+(r.auto?'checked':'')+'>'+lang('Authorize automatic sending for future matches','Atļaut automātisku nosūtīšanu nākamajām atbilstībām')+'</label>'+

 '<div class="mm-grid" data-radar-recipient><label>'+lang('Exact organization name','Precīzs uzņēmuma nosaukums')+'<input maxlength="150" name="organization" value="'+esc(r.organization)+'"></label><label>'+lang('Authorized mailbox','Atļautā e-pasta adrese')+'<input type="email" name="recipient" value="'+esc(r.recipient)+'"></label><label class="mm-wide">'+lang('Contact source on its domain','Kontakta avots uzņēmuma vietnē')+'<input type="url" name="permissionUrl" value="'+esc(r.permissionUrl)+'"></label><small class="mm-wide">'+lang('Only new referenced events on the organization’s own HTTPS page qualify. The recipient must have requested these messages. A published address alone is insufficient.','Tikai jauni ieraksti ar identifikatoru uzņēmuma HTTPS lapā. Adresātam iepriekš jāpiekrīt šādiem ziņojumiem. Ar publicētu adresi vien nepietiek.')+'</small></div></div>':'');
}
function ruleState(){
 if(!edit?.workflow?.radar||!field('messageMode'))return;
 const court=selection(field('purpose').value).purpose==='court';
 if(court){field('messageMode').value='alerts';field('messageMode').disabled=true;field('nextAction').value='case_review';field('nextAction').disabled=true;}
 const writing=field('writing')?.value,original=writing==='original';
 const modeField=field('messageMode');
 if(original&&modeField.value==='automatic')modeField.value='draft';
 if(writing){
  const automatic=modeField.querySelector('[value="automatic"]');
  automatic.disabled=original||!automaticDeliveryAvailable;
  automatic.textContent=!automaticDeliveryAvailable?lang('Automatic delivery unavailable','Automātiskā sūtīšana nav pieejama'):
   original?lang('AI originals require manual review','MI oriģināli jāpārskata manuāli'):lang('Reviewed automatic delivery','Automātiska sūtīšana pēc pārskatīšanas');
 }
 const mode=modeField.value,rule=dialog.querySelector('[data-radar-rule]');
 const letter=dialog.querySelector('[data-radar-letter]');
 if(letter){
  letter.hidden=mode==='alerts'||writing!=='fixed';
  const controls=dialog.querySelector('[data-writing-controls]');
  controls.hidden=mode==='alerts';
  controls.querySelectorAll('[data-live]').forEach(x=>x.hidden=writing==='fixed');
  controls.querySelector('[data-library]').hidden=original;
  controls.querySelector('[data-openings]').hidden=writing!=='personalized'||mode!=='automatic'||!field('auto')?.checked;
  const t=formats.find(x=>x.id===field('templateId').value);
  controls.querySelector('[data-script-preview]').textContent=t?[t.subject,t.body].join('\n\n'):lang('Select an email template or create one here.','Izvēlieties vai izveidojiet e-pasta veidni.');

  letter.querySelector('[data-radar-format]').textContent=field('templateId').value?
   lang('Preview the tailored format in the inbox for each eligible match.','Katras atbilstošās iespējas ziņojuma priekšskatījums būs iesūtnē.'):
   lang('Choose a saved personal format for automatic draft previews. Without one you can select a format later in the inbox.','Lai automātiski veidotu melnrakstu, izvēlieties personīgo veidni. To varēsiet izvēlēties arī vēlāk iesūtnē.');
 }
 if(rule){
  rule.hidden=mode!=='automatic'||field('readMode').value!=='page';
  if(rule.hidden)field('auto').checked=false;
 }
 const target=dialog.querySelector('[data-radar-recipient]');
 const crm=field('audience')?.value==='crm';
 const audience=dialog.querySelector('[data-radar-audience]');
 if(audience)audience.hidden=mode==='alerts'||field('readMode').value!=='page';
 if(target)target.hidden=!field('auto').checked||crm;
 field('templateId').closest('label').hidden=mode==='alerts'||original;
 if(writing&&mode!=='alerts'&&!original)field('templateId').options[0].textContent=writing==='fixed'?'Choose in the inbox':lang('Select a template','Izvēlieties veidni');
 field('dailyLimit').closest('label').hidden=mode!=='automatic';
}
function readRadar(){
 const r=edit.workflow.radar;if(!r)return {};
 const val=k=>field(k)?.value||'';
 const choices=dialog.querySelector('[data-radar-skills][data-loaded]');
 const skillRefs=choices?Array.from(dialog.querySelectorAll('[data-skill-ref]:checked'),i=>({id:i.value,revision:Number(i.dataset.revision)})):r.skillRefs;
 const auto=!!field('auto')?.checked&&val('messageMode')==='automatic'&&val('readMode')==='page';
 return {radar:{version:1,writing:val('writing')||r.writing,language:val('language'),tone:val('tone'),offer:val('offer'),dailyEuro:val('dailyEuro'),euroRate:val('euroRate'),aiLimit:val('aiLimit')||r.aiLimit,alternatives:val('alternatives'),target:val('target'),brief:val('brief'),maxAgeHours:val('maxAgeHours'),operations:val('operations'),skillRefs,
  intervalHours:val('frequency')==='hourly'?1:val('frequency')==='six'?6:0,intro:val('intro'),auto,
  audience:val('messageMode')!=='alerts'&&val('readMode')==='page'&&val('audience')==='crm'?'crm':'single',
  organization:auto?val('organization'):'',recipient:auto?val('recipient'):'',permissionUrl:auto?val('permissionUrl'):''}};
}
async function loadSkills(){
 const refs=readRadar().radar.skillRefs;
 const owner=context;
 const catalogue=await deps.api('/api/workspace-skills',{},owner);
 if(owner!==context||!current())return;
 const skills=[...(catalogue.builtIns||[]),...(catalogue.skills||[])].filter(s=>s.enabled&&s.status==='Ready');
 const target=dialog.querySelector('[data-radar-skills]');
 target.dataset.loaded='true';
 if(refs.some(ref=>!skills.some(s=>ref.id===s.id&&ref.revision===s.revision))){
  dirty=true;preview=null;say(lang('A selected skill changed or became unavailable. Review the current list.','Izvēlētā prasme ir mainīta vai vairs nav pieejama. Pārskatiet sarakstu.'));
 }
 target.innerHTML=skills.length?'<p>'+lang('Choose up to three skills for suggestions and scheduled AI writing.','Izvēlieties līdz trim prasmēm ievada veidošanai.')+'</p>'+skills.map(s=>'<label class="radar-choice"><input type="checkbox" data-skill-ref data-revision="'+s.revision+'" value="'+esc(s.id)+'" '+(refs.some(ref=>ref.id===s.id&&ref.revision===s.revision)?'checked':'')+'>'+esc(s.title)+'</label>').join(''):'<p>'+lang('No enabled writing skills. Import or enable a skill in Messages first.','Nav aktīvu prasmju. Vispirms importējiet vai aktivizējiet prasmi sadaļā Ziņojumi.')+'</p>';
}
async function suggest(){
 const w=read().workflow;
 if(readRadar().radar.skillRefs.length>3)throw Error(lang('Choose up to three skills.','Izvēlieties līdz trim prasmēm.'));
 if(w.radar.brief.length<6)throw Error(lang('Describe an opportunity first.','Vispirms aprakstiet iespēju.'));
 if(!await confirm(lang('Use your connected providers for one web search, up to one fallback and one writing request? The brief and market inform web search. Selected skills inform writing only. No schedule or outreach starts.','Izmantot pieslēgtos pakalpojumus vienai meklēšanai, vienam rezerves mēģinājumam un vienam rakstīšanas pieprasījumam? Aprakstu un tirgu izmantosim meklēšanai, prasmes tikai rakstīšanai. Uzraudzība un sūtīšana netiks sākta.'),'Opportunity Radar',lang('Find sources','Meklēt avotus')))return;
 const fingerprint=JSON.stringify(read());
 say(lang('Looking for public sources…','Meklējam publiskus avotus…'));
 const result=await api('/monitors/suggest','POST',{brief:w.radar.brief,purpose:w.purpose,skillRefs:w.radar.skillRefs,confirmResearch:true});
 if(JSON.stringify(read())!==fingerprint)throw Error(lang('Settings changed. Recommendations discarded.','Iestatījumi mainījās. Ieteikumi ir atmesti.'));
 const target=dialog.querySelector('[data-radar-results]');
 target.innerHTML='<p><strong>'+lang('Review suggested pages','Pārskatiet ieteiktās lapas')+'</strong> · '+esc(result.provider)+' · '+result.attempts.length+' '+lang('search attempts','meklēšanas mēģinājumi')+'</p>'+
 result.pages.map((p,i)=>'<div class="radar-source"><label class="radar-choice"><input type="checkbox" data-page="'+i+'">'+esc(p.title)+'</label><a target="_blank" rel="noopener noreferrer" href="'+esc(p.url)+'">'+esc(p.url)+'</a><small>'+esc(p.reason)+'</small></div>').join('')+
 (!result.pages.length?'<p>'+lang('No public pages confirmed. Add a URL manually.','Nav apstiprinātu publisku lapu. Ievadiet adresi manuāli.')+'</p>':'')+
 (result.queryTerms?.length&&!w.categoryId?'<label class="radar-choice"><input type="checkbox" data-terms>'+lang('Add matching phrases','Pievienot meklēšanas frāzes')+' · '+esc(result.queryTerms.join(' / '))+'</label>'+(result.excludeTerms.length?'<p>'+lang('Exclusions','Izņēmumi')+' · '+esc(result.excludeTerms.join(' / '))+'</p>':''):'')+
 (result.intro&&field('intro')&&field('writing')?.value==='fixed'?'<label class="radar-choice"><input type="checkbox" data-intro>'+esc(result.intro)+'</label>':'')+
 '<button type="button" data-apply-radar>'+lang('Use selected suggestions','Lietot izvēlētos ieteikumus')+'</button>';
 target.querySelector('[data-apply-radar]').onclick=async()=>{
  if(!current()||busy)return;
  const pages=Array.from(target.querySelectorAll('[data-page]:checked'),c=>result.pages[c.dataset.page].url);
  const merge=(key,values)=>[...new Set(field(key).value.split('\n').map(v=>v.trim()).filter(Boolean).concat(values))].join('\n');
  const sites=merge('customSources',pages);
  if(sites.split('\n').length>20)return say(lang('Select up to 20 pages.','Izvēlieties līdz 20 lapām.'));
  const useIntro=target.querySelector('[data-intro]')?.checked;
  if(useIntro&&field('intro').value&&!await confirm(lang('Replace your opening?','Aizstāt ievadu?'),'Opportunity Radar',lang('Replace','Aizstāt')))return;
  if(!current()||!target.isConnected)return;
  field('customSources').value=sites;
  if(target.querySelector('[data-terms]')?.checked){
   field('queryTerms').value=merge('queryTerms',result.queryTerms);field('excludeTerms').value=merge('excludeTerms',result.excludeTerms);
  }
  if(useIntro)field('intro').value=result.intro;
  field('customSources').dispatchEvent(new root.Event('input',{bubbles:true}));
  target.innerHTML='';say(lang('Review the settings below, then test a page.','Pārskatiet iestatījumus un pārbaudiet lapu.'));
 };
 say(result.warning||lang('Select suggestions to add. The page test checks actual readability.','Izvēlieties ieteikumus. Lapas pārbaudē noskaidrosim, vai avots ir lasāms.'));
}
function coverage(run){
 if(run.writingOnly)return '<p>'+lang('Draft retry · 1 AI request · saved source','Atkārtots melnraksts · 1 MI pieprasījums · saglabātais avots')+
  (run.writingMicros?' · €'+(run.writingMicros/1e6).toFixed(6)+lang(' reserved',' rezervēti'):'')+'</p>';
 let rows=[];try{rows=JSON.parse(run.coverage||'[]');}catch{}
 return rows.length?'<details><summary>'+run.operations+' · AI '+Number(run.writingCalls||0)+(run.writingMicros?' · €'+(run.writingMicros/1e6).toFixed(6)+lang(' reserved',' rezervēti'):'')+' '+lang('operations · coverage','darbības · pārklājums')+'</summary>'+rows.map(r=>'<p class="radar-source">'+esc(r.url)+' · '+esc(r.status)+(r.omittedEntries?' · '+esc(r.omittedEntries)+lang(' notices omitted',' izlaisti paziņojumi'):'')+(r.partialSource?lang(' · truncated page',' · saīsināta lapa'):'')+(r.baseline&&r.status==='read'?' · '+lang('baseline','sākotnējā pārbaude'):'')+'</p>').join('')+'</details>':'';
}
async function enableMonitor(){
 if(edit.workflow.radar&&edit.workflow.messageMode==='automatic'&&!automaticDeliveryAvailable)
  throw Error(lang('Automatic delivery is unavailable. Select reviewed drafts or alerts.','Automātiskā sūtīšana nav pieejama. Izvēlieties melnrakstus vai paziņojumus.'));
 if(dirty||!preview?.canActivate)throw Error('Settings changed. Test the updated page before enabling.');
 const r=edit.workflow.radar,t=formats.find(t=>t.id===edit.workflow.templateId);
 if(r?.auto&&r.writing==='personalized'&&!r.alternatives)throw Error('Add at least one approved opening for automatic delivery.');
 if(r?.auto){
  const owner=context,{policy,usage}=await deps.api('/api/outreach-automation/status',{},owner);
  if(owner!==context||!current())return;
  if(!usage.mailboxEmail||policy.mode!=='automatic'||!policy.enabled||policy.paused||policy.emergencyStop)throw Error('Check or enable workspace delivery before activating this rule.');
 }
 if(r?.auto&&!t)throw Error('Choose a saved personal format for this rule.');
 const limit=Math.min(edit.researchDepth==='quick'?4:12,r?.operations||12);
 const ai=r&&r.writing!=='fixed'&&edit.workflow.messageMode!=='alerts';
 if(ai&&r.writing!=='original'&&!t)throw Error('Choose or create a personal template before enabling.');
 const budget=ai?lang(' Scheduled AI requests per UTC day, up to ',' MI pieprasījumi UTC dienā līdz ')+r.aiLimit+(r.dailyEuro?' · €'+r.dailyEuro+lang(' estimated daily at €',' dienā pēc aplēses, €')+r.euroRate+lang('/million tokens',' par miljonu tokenu'):'')+' · '+r.writing+' · '+r.language+' · '+r.tone+' · '+r.offer+'\n':'';
 const review=r?.auto?lang('I confirm permission for automatic delivery to ','Apstiprinu automātiskas sūtīšanas atļauju adresātam ')+(r.audience==='crm'?lang('each watched company’s confirmed CRM buyer','katra uzraudzītā uzņēmuma apstiprinātajam CRM pircējam')+'\n'+edit.customSources.join('\n'):r.organization+' · '+r.recipient+'\n'+r.permissionUrl)+'\n'+t.subject+'\n'+(ai?r.alternatives:r.intro)+'\n'+t.body:edit.workflow.messageMode==='automatic'?lang('Sending requires an exact approval.','Sūtīšanai vajadzīgs atsevišķs apstiprinājums.'):lang('This monitor will not send email.','Šis monitors nesūtīs e-pastus.');
 if(!await confirm(lang('Enable monitoring for ','Ieslēgt uzraudzību ')+edit.name+' · '+cadence(edit)+' · '+limit+lang(' searches and page reads maximum per check. ',' meklējumi un lapu lasījumi vienā pārbaudē. ')+budget+review,'Enable monitoring',r?.auto?lang('Authorize and enable','Atļaut un ieslēgt'):'Enable schedule'))return;
 if(dirty||!preview?.canActivate)return;
 await api('/monitors/'+encodeURIComponent(edit.id),'PUT',{...edit,enabled:true,confirmWriting:!!ai,writingRevision:t?.revision,previewId:preview.id,...(r?.auto?{confirmRule:true,reviewSubject:t.subject,reviewBody:t.body}:{})});
 await load();say('Monitor enabled. Findings will appear in the Monitoring inbox.');
}

function fresh(radar=false){return {name:'',enabled:false,frequency:'daily',researchDepth:'quick',minimumScore:70,customSources:[],workflow:model().normalizeWorkflow({purpose:'custom',...(radar?{readMode:'page',messageMode:'draft',nextAction:'prepare_message',radar:{version:1,writing:'personalized',tone:'Professional'}}:{})}),revision:0};}
// Setup hands over the pages chosen there. The monitor is an unsaved, paused draft: the user reviews it, tests a
// page and switches it on here. Court cases stay alerts for review; no message is prepared from them.
function prefilled(setup){
 if(!['owner','researcher'].includes(role)){say('Only the workspace owner or a researcher can add a monitor.');return;}
 const pages=setup.pages.slice(0,20),existing=monitors.find(m=>!m.archived&&(m.workflow?.purpose||'')===setup.purpose&&pages.every(page=>(m.customSources||[]).includes(page)));
 if(existing){editor(JSON.parse(JSON.stringify(existing)));say(pages.length?'A monitor for these pages already exists. Review it below.':'You already have a monitor of this kind. Review it below.');return;}
 const radar=setup.purpose!=='court',draft=fresh(radar),defaults=model().normalizeWorkflow({purpose:setup.purpose});
 draft.name=model().PURPOSES[setup.purpose];draft.customSources=pages;
 draft.workflow=model().normalizeWorkflow({...draft.workflow,purpose:setup.purpose,readMode:'page',nextAction:defaults.nextAction,...(radar?{}:{messageMode:defaults.messageMode})});
 editor(draft);dirty=true;say(pages.length?'Pages from Setup are filled in. Review the settings, then test a page before switching it on.':'Add the page addresses below, then test a page before switching it on.');
}
function editorTitle(m){
 if(!m.workflow?.radar)return m.id?'Edit monitor':'Add monitor';
 return m.id?lang('Edit Opportunity Radar','Rediģēt iespēju radaru'):lang('New Opportunity Radar','Jauns iespēju radars');
}
function editor(m){edit=m;preview=null;categoryEdit=null;shell(editorTitle(m));renderEditor();}
function renderEditor(){dialog.querySelector('#monitoring-manager-title').textContent=editorTitle(edit);const w=edit.workflow||model().normalizeWorkflow({}),selected=w.categoryId||w.purpose,category=available().find(c=>c.id===w.categoryId),templates=formats;content('<button data-mm="back">← All monitors</button><p>1. Save a paused draft. 2. Test one public page. 3. Enable the schedule. Editing and saving settings pauses this monitor until you test and enable it again.</p><div class="mm-grid">'+radarForm(w)+'<label>Monitor name<input name="name" maxlength="100" value="'+esc(edit.name)+'" placeholder="e.g. Danish industrial hiring"></label><label>What should we watch?<select name="purpose">'+categoryOptions(selected)+'</select></label><label class="mm-wide">What to find / matching words · one per line<textarea name="queryTerms" '+(category?'readonly':'')+'>'+esc(w.queryTerms.join('\n'))+'</textarea></label><label>Exclude words · one per line<textarea name="excludeTerms" '+(category?'readonly':'')+'>'+esc(w.excludeTerms.join('\n'))+'</textarea></label><label>Source access<select name="readMode">'+opts([['indexed','Search indexed public pages'],['page','Read selected public pages']],w.readMode)+'</select></label><label class="mm-wide">Websites · one public URL per line<textarea name="customSources" rows="3" placeholder="https://…">'+esc(edit.customSources.join('\n'))+'</textarea></label><label>Frequency<select name="frequency">'+opts([...(w.radar?[['hourly',lang('Every hour','Katru stundu')],['six',lang('Every 6 hours','Ik pēc 6 stundām')]]:[]),['daily','Daily'],['weekly','Weekly'],['monthly','Monthly']],w.radar?.intervalHours===1?'hourly':w.radar?.intervalHours===6?'six':edit.frequency)+'</select></label><label>Research depth<select name="researchDepth">'+opts([['quick','Quick · up to 4 operations'],['deep','Deep · up to 12 operations']],edit.researchDepth)+'</select></label>'+radarRules(w)+'<label>Minimum alert score<input name="minimumScore" type="number" min="1" max="100" value="'+edit.minimumScore+'"></label><label>Next action<select name="nextAction">'+opts([['review','Review finding'],['company_research','Research company'],['case_review','Review case'],['bid_review','Review bid'],['prepare_message','Prepare message']],w.nextAction)+'</select></label><label>Messages<select name="messageMode">'+opts([['alerts','Alerts only'],['draft','Prepare reviewed drafts'],['automatic','Reviewed automatic delivery']],w.messageMode)+'</select></label><label>Saved personal message format<select name="templateId">'+opts([['','Choose in the inbox'],...templates.map(t=>[t.id,t.name])],w.templateId)+'</select></label><label>Daily message limit for this monitor<input name="dailyLimit" type="number" min="1" max="50" value="'+w.dailyLimit+'"></label>'+radarDelivery(w)+'</div>'+(category?'<p class="mm-footnote">Criteria come from “'+esc(category.name)+'”. Edit the category to update them; linked monitors will pause for review.</p>':'')+'<p class="mm-footnote">Unknown page layouts, identities and contact permission stay open. No paid contact enrichment runs here. '+(w.radar?lang('Draft previews never send. Automatic rules require explicit owner permission and respect Delivery limits.','Melnrakstus nenosūtām. Automātiskām darbībām vajadzīga īpašnieka atļauja. Spēkā ir sūtīšanas limiti.'):'Messages need exact recipient and message approval in the inbox and follow the shared Delivery policy.')+'</p><div class="mm-toolbar"><button data-mm="save">Save paused draft</button><button data-mm="test">Test on a page</button></div><section class="mm-preview" data-mm-preview aria-live="polite"></section>');ruleState();}
function read(){const raw=Object.fromEntries(['name','readMode','frequency','researchDepth','minimumScore','nextAction','messageMode','templateId','dailyLimit','queryTerms','excludeTerms','customSources'].map(k=>[k,field(k).value])),s=selection(field('purpose').value),workflow=model().normalizeWorkflow({...raw,...s,...readRadar(),...(!s.categoryId?{queryTerms:raw.queryTerms,excludeTerms:raw.excludeTerms}:{})});return {...edit,name:raw.name.trim(),enabled:false,frequency:['six','hourly'].includes(raw.frequency)?'daily':raw.frequency,researchDepth:raw.researchDepth,minimumScore:Number(raw.minimumScore),customSources:raw.customSources.split('\n').map(s=>s.trim()).filter(Boolean),workflow};}
async function save(){
 if(edit.workflow.radar){
  if(['scriptName','scriptSubject','scriptBody'].some(k=>field(k)?.value.trim()))throw Error('Save or clear the unfinished template first.');
  if(field('dailyEuro')&&(!['dailyEuro','euroRate'].every(k=>field(k).checkValidity())||!!field('dailyEuro').value!==!!field('euroRate').value||read().workflow.radar.dailyEuro===0))
   throw Error(lang('Enter both positive budget values or clear both.','Ievadiet abas pozitīvās summas vai notīriet abus laukus.'));
  if(field('aiLimit')&&(!field('aiLimit').value||!field('aiLimit').checkValidity()))throw Error('Choose 1–25 AI requests per day.');
  if(field('alternatives')&&(field('alternatives').value.split('\n').length>4||field('alternatives').value.split('\n').some(x=>x.length>280)))throw Error('Use up to four openings, each up to 280 characters.');
  if(!['maxAgeHours','operations','dailyLimit','minimumScore'].every(key=>field(key).value&&field(key).checkValidity()))throw Error(lang('Review numeric limits.','Pārbaudiet skaitliskos ierobežojumus.'));
  if(readRadar().radar.skillRefs.length>3)throw Error(lang('Choose up to three skills.','Izvēlieties līdz trim prasmēm.'));
 }
 const draft=read();const r=await api('/monitors'+(draft.id?'/'+encodeURIComponent(draft.id):''),draft.id?'PUT':'POST',draft);edit=r.monitor;preview=null;renderEditor();say('Paused draft saved. Test a public page, then enable its schedule.');return edit;}
function previewWarnings(){
 if(!edit.workflow.radar)return '';
 const warnings=[],hours=model().radarCycleHours(edit);
 if(hours>edit.workflow.radar.maxAgeHours)warnings.push(lang('A full rotation takes up to about '+hours+' hours. Some notices may expire first. Adjust the schedule, page count or age limit.','Pilns cikls ilgst aptuveni '+hours+' stundas. Daļa paziņojumu var novecot. Pielāgojiet grafiku, vietņu skaitu vai vecuma ierobežojumu.'));
 if(preview.assessments?.some(a=>a.baselineOnly)&&!preview.assessments.some(a=>a.meetsThreshold))warnings.push(lang('Only historical examples matched. The first successful check records a baseline.','Atbilst tikai vēsturiski piemēri. Pirmā sekmīgā pārbaude fiksēs sākotnējo stāvokli.'));
 if(preview.events?.some(e=>e.omittedEntries||e.partialSource))warnings.push(lang('Partial coverage. Up to 20 notices and 60,000 characters are checked per page. Use a narrower listing.','Daļējs pārklājums. Vienā lapā pārbauda līdz 20 paziņojumiem un 60 000 rakstzīmēm. Izvēlieties precīzāku sarakstu.'));
 return warnings.map(w=>'<p role="status">'+esc(w)+'</p>').join('');
}
function showPreview(){const target=dialog.querySelector('[data-mm-preview]');target.innerHTML='<h3>Page test · 1 page read</h3><p>'+esc(preview.sourceUrl||'')+'</p>'+previewWarnings()+(preview.events||[]).map((e,i)=>'<article><h4>'+esc(e.title)+'</h4><dl><dt>Reference</dt><dd>'+esc(e.reference||'Unknown')+'</dd><dt>Identified parties / organizations</dt><dd>'+esc((e.subjects||[]).map(s=>s.name+' ('+s.kind+')').join(', ')||'Not identified')+'</dd><dt>Fields</dt><dd>'+esc(Object.entries(e.fields||{}).filter(([,v])=>v).map(([k,v])=>({jobRole:'Advertised role',caseNumber:'Case number',tenderId:'Notice reference',cpv:'CPV code'}[k]||k)+': '+v).join(' · ')||'None extracted')+'</dd></dl><ul>'+(preview.assessments?.[i]?.gaps||[]).map(g=>'<li>'+esc(g)+'</li>').join('')+'</ul></article>').join('')+'<p>'+(preview.canActivate?'This page produced usable extraction. Review the facts before enabling.':'This page is not ready for automatic monitoring. Use a direct notice/detail page or adjust the category and test again.')+'</p><button data-mm="enable" '+(!preview.canActivate||!strategyCurrent?'disabled':'')+'>Enable '+esc(cadence(edit))+' monitoring</button>';target.scrollIntoView?.({block:'nearest'});}
function categoryForm(c=null,back=null){categoryBackDirty=dirty;categoryBack=back;categoryEdit=c;shell(c?'Edit category':'Add category');const criteria=c?.criteria||{};content('<button data-mm="category-back">← Back</button><p>A reusable category defines what to find. Choose an existing base type; new names do not add support for unknown website layouts.</p><div class="mm-grid"><label>Category name<input name="categoryName" maxlength="100" value="'+esc(c?.name||'')+'" placeholder="e.g. Civil hearings"></label><label>Base type<select name="basePurpose">'+opts(Object.entries(model().PURPOSES),c?.purpose||'custom')+'</select></label><label class="mm-wide">What are you looking for?<textarea name="description" maxlength="1000">'+esc(c?.description||'')+'</textarea></label><label>Matching words · one per line<textarea name="categoryTerms">'+esc((criteria.queryTerms||[]).join('\n'))+'</textarea></label><label>Exclude words · one per line<textarea name="categoryExcludes">'+esc((criteria.excludeTerms||[]).join('\n'))+'</textarea></label></div><p class="mm-warning">Changing criteria or archiving pauses linked monitors and holds pending messages. Renaming alone preserves schedules.</p><div class="mm-toolbar"><button data-mm="category-save">Save category</button>'+(c?'<button data-mm="category-archive">'+(c.archived?'Restore category':'Archive category')+'</button>':'')+'</div>');}
async function confirm(text,title,action){const own=context,yes=await root.LeadIntelDialogs.confirm(text,{title,action});return yes&&own===context&&current();}
async function action(event){const b=event.target.closest('[data-mm]');if(!b||busy)return;const act=b.dataset.mm,id=b.dataset.id;if(act==='close'){await close();return;}const previous=dialog.querySelector('[data-mm-content]');try{busy=true;b.disabled=true;if(previous)previous.inert=true;
 if(act==='delivery')await reviewDelivery();else if(act==='script')await createScript();else if(act==='radar')editor(fresh(true));else if(act==='suggest')await suggest();else if(act==='skills')await loadSkills();else if(act==='add')editor(fresh());else if(act==='refresh')await load();else if(act==='inbox'){await close(false);root.LeadIntelMonitoringInbox?.open();}else if(act==='back'){if(!dirty||await confirm('Discard unsaved monitor changes?','Unsaved changes','Discard'))list();}
 else if(act==='edit'){const m=monitors.find(m=>m.id===id);if(id==='legacy'){await close(false);deps.legacy();}else editor(m);}
 else if(act==='strategy'){await close(false);deps.reviewStrategy?.();}else if(act==='save')await save();
 else if(act==='test'){if(!await confirm('Test one public page using 1 page read? It uses your Firecrawl credits, or our own free reader when Firecrawl is not available. This saves a paused draft first. No contacts or messages will be sent.','Test public page','Test page'))return;const m=await save();say('Reading one public page…');const r=await api('/previews','POST',{config:m,url:m.customSources[0]});preview=r.preview;showPreview();say(preview.canActivate?'Page test complete. Review the extracted facts below.':'Page test needs attention. Your paused draft is saved.');}
 else if(act==='enable')await enableMonitor();
 else if(act==='pause'||act==='archive'){const m=monitors.find(m=>m.id===id);if(act==='archive'&&!await confirm('Archive '+m.name+'? Its schedule stops. Saved findings and history remain.','Archive monitor','Archive'))return;await api('/monitors/'+encodeURIComponent(id)+'/'+act,'POST',{revision:m.revision});await load();say(act==='pause'?'Monitor paused. Other monitors keep their own schedules.':'Monitor archived. Saved findings remain in the inbox.');}
 else if(act==='history'){const r=await api('/monitors/'+encodeURIComponent(id)+'/runs');shell('Monitor history');content('<button data-mm="back">← All monitors</button><h3>'+esc(monitors.find(m=>m.id===id)?.name)+'</h3>'+(r.runs.length?r.runs.map(r=>'<article class="mm-card"><strong>'+esc(r.status)+'</strong><span>'+esc(r.started_at)+' · '+r.source_count+' sources · '+r.alert_count+' new findings</span><small>'+esc(model().runIssue(r.error_message)||r.error_message||'')+'</small>'+coverage(r)+'</article>').join(''):'<p>No runs yet. The scheduler checks due monitors hourly.</p>'));}
 else if(act==='category-new')categoryForm();else if(act==='category-edit')categoryForm(categories.find(c=>c.id===id));else if(act==='category-back'){if(dirty&&!await confirm('Discard unsaved category changes?','Unsaved category','Discard'))return;if(legacyReturn){legacyReturn=null;await close(false);}else if(categoryBack){edit=categoryBack;categoryBack=null;renderEditor();dirty=categoryBackDirty;}else list();}
 else if(act==='category-save'||act==='category-archive'){if(role!=='owner')throw Error('Only the workspace owner can manage categories.');if(act==='category-archive'&&!await confirm('This stops linked schedules and holds pending messages. Existing findings stay saved.','Change category availability',categoryEdit.archived?'Restore':'Archive'))return;const terms=field('categoryTerms').value.split('\n').filter(Boolean),body={name:field('categoryName').value,description:field('description').value,purpose:field('basePurpose').value,queryTerms:terms,excludeTerms:field('categoryExcludes').value.split('\n').filter(Boolean),revision:categoryEdit?.revision||0,archived:act==='category-archive'?!categoryEdit.archived:!!categoryEdit?.archived},r=await api('/categories'+(categoryEdit?'/'+encodeURIComponent(categoryEdit.id):''),categoryEdit?'PUT':'POST',body);categories=categories.filter(c=>c.id!==r.category.id).concat(r.category);if(legacyReturn){const select=legacyReturn;legacyReturn=null;await decorate(select,{...selection(r.category.id),purpose:r.category.purpose});await close(false);select.dispatchEvent(new root.Event('change',{bubbles:true}));}else if(categoryBack){edit={...categoryBack,workflow:model().normalizeWorkflow({...categoryBack.workflow,...selection(r.category.id),readMode:model().normalizeWorkflow(selection(r.category.id)).readMode,nextAction:model().normalizeWorkflow(selection(r.category.id)).nextAction})};categoryBack=null;renderEditor();dirty=true;say('Category saved and selected. Save this monitor next.');}else{await load();say('Category saved. Changed criteria pause linked monitors for review.');}}
 }catch(e){if(current()){say(e.message);if(/Strategy/i.test(e.message)&&deps.reviewStrategy){const button=root.document.createElement('button');button.dataset.mm='strategy';button.textContent='Review Strategy →';dialog.querySelector('[data-mm-notice]').append(' ',button);}}}finally{busy=false;if(previous)previous.inert=false;if(b.isConnected)b.disabled=false;}}
async function close(check=true){if(check&&dirty&&!await confirm('Discard unsaved changes?','Unsaved changes','Discard'))return false;ticket++;dialog?.close();context=null;edit=null;preview=null;dirty=false;returnFocus?.focus?.();return true;}
async function open(prefill){if(!deps)return;const setup=prefill&&typeof prefill==='object'&&model().PURPOSES[prefill.purpose]&&Array.isArray(prefill.pages)?prefill:null;returnFocus=root.document.activeElement;context=deps.capture();edit=null;preview=null;categories=[];monitors=[];formats=[];overview=[];role='';legacyReturn=null;shell();content('<button data-mm="refresh">Retry loading monitors</button>');dialog.showModal();say('Loading monitors…');try{await load();if(setup&&current())prefilled(setup);}catch(e){if(current()){say(e.message);if(/Strategy/i.test(e.message)&&deps.reviewStrategy){const button=root.document.createElement('button');button.dataset.mm='strategy';button.textContent='Review Strategy →';dialog.querySelector('[data-mm-notice]').append(' ',button);}}}}
function configure(options){deps=options;if(!root.document||dialog)return;dialog=root.document.createElement('dialog');dialog.id='monitoring-manager';dialog.className='monitoring-manager';dialog.setAttribute('aria-labelledby','monitoring-manager-title');root.document.body.append(dialog);dialog.addEventListener('click',action);dialog.addEventListener('input',()=>{dirty=true;preview=null;const p=dialog.querySelector('[data-mm-preview]');if(p)p.innerHTML='Settings changed. Test again before enabling.';});dialog.addEventListener('change',async e=>{dirty=true;if(e.target.name!=='purpose'){ruleState();return;}if(['scriptName','scriptSubject','scriptBody'].some(k=>field(k)?.value.trim())){e.target.value=edit.workflow.categoryId||edit.workflow.purpose;say('Save or clear the unfinished template first.');return;}const value=e.target.value;if(value==='add-category'){if(role!=='owner'){say('Only the workspace owner can add a category.');e.target.value=edit.workflow.categoryId||edit.workflow.purpose;return;}categoryForm(null,read());}else{const next=read(),s=selection(value),defaults=model().normalizeWorkflow(s);next.workflow=model().normalizeWorkflow({...next.workflow,...s,readMode:defaults.readMode,nextAction:defaults.nextAction});edit=next;renderEditor();dirty=true;}});dialog.addEventListener('cancel',e=>{e.preventDefault();if(!busy)void close();});root.document.querySelector('#open-opportunity-radar')?.addEventListener('click',open);root.document.querySelector('#monitoring-manage')?.addEventListener('click',open);root.setInterval(()=>{if(dialog.open&&!current())void close(false);},1000);root.addEventListener('leadintel:workspace-changed',()=>{if(dialog.open)void close(false);categories=[];formats=[];overview=[];cacheScope='';});}
async function decorate(select,workflow){if(!select||!deps)return;const captured=deps.capture(),scope=JSON.stringify(captured),value=workflow.categoryId||workflow.purpose;
 const render=()=>{select.innerHTML=categoryOptions(value);if(value.startsWith('MC-')&&!categories.some(c=>c.id===value)){const o=root.document.createElement('option');o.value=value;o.textContent='Saved category · review settings';select.prepend(o);}select.value=value;};
 render();select.dataset.previousPurpose=value;if(!captured.authenticated||cacheScope===scope)return;try{const r=await deps.api('/api/market-monitoring/categories',{},captured);if(!deps.current(captured)||!select.isConnected)return;categories=r.categories;cacheScope=scope;const now=select.value;render();select.value=now;}catch{/* Existing settings remain usable while categories load later. */}}
async function legacyCategory(select){if(select.value!=='add-category')return false;const previous=select.dataset.previousPurpose||'custom';select.value=previous;await open();legacyReturn=select;categoryForm();return true;}
return {configure,open,close,selection,decorate,legacyCategory,escape:esc};
});
