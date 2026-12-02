const LABELS={investigating:'Investigating',fix_in_progress:'Fix in progress',needs_your_input:'Needs your input',awaiting_verification:'Awaiting verification',fixed:'Fixed'};
function element(doc,tag,copy){
  const node=doc.createElement(tag);if(copy!==undefined)node.textContent=String(copy);return node;
}
export function attachSuggestions({drawer,header,body,headActions,scope,request,onChange,closeOverlays}){
  const doc=drawer.ownerDocument;
  const tabs=element(doc,'div');tabs.className='copilot-view-tabs';tabs.setAttribute('role','tablist');tabs.setAttribute('aria-label','Ask LeadIntel views');
  const panel=element(doc,'section');panel.id='leadintel-advice-inbox';panel.className='leadintel-advice-inbox';panel.setAttribute('role','tabpanel');panel.setAttribute('aria-labelledby','leadintel-advice-inbox-tab');panel.tabIndex=0;
  body.id='copilot-ask-view';
  const ask=element(doc,'button','Ask'),suggestions=element(doc,'button','Suggestions');
  ask.id='copilot-ask-tab';suggestions.id='leadintel-advice-inbox-tab';
  for(const [button,target] of [[ask,body],[suggestions,panel]]){
    button.type='button';button.setAttribute('role','tab');button.setAttribute('aria-controls',target.id);
  }
  tabs.append(ask,suggestions);header.append(tabs);drawer.append(panel);
  const notices=element(doc,'p');notices.setAttribute('role','status');
  let generation=0,selected=false,current='',busy=false;
  function show(next){
    selected=next;panel.hidden=!next;body.hidden=next;headActions.hidden=next;
    for(const [button,active] of [[ask,!next],[suggestions,next]]){button.setAttribute('aria-selected',String(active));button.tabIndex=active?0:-1;}
  }
  function reset(){
    generation++;current='';busy=false;tabs.hidden=true;panel.replaceChildren();show(false);
    body.removeAttribute('role');body.removeAttribute('aria-labelledby');
    suggestions.textContent='Suggestions';
  }
  function render(value){
    const cards=Array.isArray(value?.cards)?value.cards:[];
    notices.textContent='';panel.replaceChildren(notices);
    suggestions.textContent=value.unread>0?'Suggestions ('+value.unread+')':'Suggestions';
    if(!cards.length)panel.append(element(doc,'p','No suggestions need your attention.'));
    for(const card of cards){
      const article=element(doc,'article');article.className='leadintel-advice-card';
      const status=element(doc,'small',LABELS[card.status]||'Investigating');status.className='leadintel-advice-status';article.append(status,element(doc,'h3',card.title));
      if(card.status==='fixed'){
        article.append(element(doc,'p',card.note));
        if(typeof card.sha==='string'&&/^[a-f0-9]{40}$/.test(card.sha))article.append(element(doc,'small','Release '+card.sha.slice(0,12)+' · '));
        if(/^[1-9][0-9]{0,19}$/.test(card.proofRun||'')){
          const proof=element(doc,'a','Release verification');proof.href='https://github.com/CCGEDGARS/leadintel/actions/runs/'+card.proofRun;proof.target='_blank';proof.rel='noopener noreferrer';article.append(proof);
        }
      }else{
        article.append(element(doc,'p',card.impact),element(doc,'p',card.note||card.next));
      }
      if(card.unread){
        const read=element(doc,'button','Mark as read');read.type='button';read.dataset.suggestionRead='';
        read.addEventListener('click',()=>{void perform({action:'read',code:card.code,revision:card.revision},read);});article.append(read);
      }
      if(card.status!=='fixed')article.append(progressForm(card));
      panel.append(article);
    }
    tabs.hidden=false;body.setAttribute('role','tabpanel');body.setAttribute('aria-labelledby',ask.id);
    onChange(value);
  }
  function progressForm(card){
    const details=element(doc,'details');details.append(element(doc,'summary','Record issue progress'));
    const form=element(doc,'form'),state=element(doc,'select');
    for(const [key,label] of Object.entries(LABELS)){
      if(key===card.status||(key==='fixed'&&(card.status!=='awaiting_verification'||card.signalActive)))continue;
      const option=element(doc,'option',key==='fixed'?'Record verified fix':label);option.value=key;state.append(option);
    }
    state.setAttribute('aria-label','Issue status');
    const fields=element(doc,'fieldset');fields.append(element(doc,'legend','Production verification already completed'));
    const makeInput=(label,placeholder,max)=>{
      const wrap=element(doc,'label',label),input=element(doc,'input');input.placeholder=placeholder;input.maxLength=max;input.required=true;
      wrap.append(input);fields.append(wrap);return input;
    };
    const sha=makeInput('Release SHA','40-character commit SHA',40);
    const run=makeInput('Release proof run ID','GitHub Actions run number',20);
    const note=makeInput('Affected workflow recheck','What you verified in production (no customer data)',300);
    fields.append(element(doc,'small','Confirm the exact release proof is PROVEN before recording. This form does not run release verification.'));
    const ownerLabel=element(doc,'label','What do you need from the owner?');
    const ownerNote=element(doc,'input');ownerNote.required=true;ownerNote.maxLength=300;
    ownerNote.placeholder='A specific decision or action (no customer data)';
    ownerLabel.append(ownerNote);
    function syncFields(){
      fields.hidden=state.value!=='fixed';fields.disabled=fields.hidden;
      ownerLabel.hidden=state.value!=='needs_your_input';ownerNote.disabled=ownerLabel.hidden;
    }
    syncFields();state.addEventListener('change',syncFields);
    const save=element(doc,'button','Save status');save.type='submit';form.append(state,ownerLabel,fields,save);details.append(form);
    form.addEventListener('submit',event=>{
      event.preventDefault();
      void perform({action:'progress',code:card.code,revision:card.revision,status:state.value,...(state.value==='fixed'?{sha:sha.value.trim(),proofRun:run.value.trim(),note:note.value.trim()}:state.value==='needs_your_input'?{note:ownerNote.value.trim()}:{})},save);
    });
    return details;
  }
  async function perform(command,control){
    if(busy||!current||current!==scope())return;
    if(command)busy=true;
    const run=++generation,expected=current;
    if(control)control.disabled=true;
    try{
      const data=await request(command);
      if(run!==generation||scope()!==expected)return;
      if(!data){reset();return;}
      render(data);
      if(command)notices.textContent=command.action==='read'?'Marked as read.':'Issue status updated.';
    }catch(error){
      if(run!==generation||scope()!==expected)return;
      if(error?.status===401||error?.status===403||error?.status===404){reset();return;}
      if(selected)notices.textContent=error?.status===409?'The card changed. Reopen Suggestions to refresh.':'Suggestions could not be updated. Try again.';
    }finally{
      if(run===generation)busy=false;
      if(control)control.disabled=false;
    }
  }
  function load(){
    const next=scope();
    if(next!==current){reset();current=next;}
    return perform();
  }
  ask.addEventListener('click',()=>show(false));
  suggestions.addEventListener('click',()=>{closeOverlays();show(true);void load();});
  tabs.addEventListener('keydown',event=>{
    if(!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;
    event.preventDefault();
    const button=event.key==='Home'?ask:event.key==='End'?suggestions:selected?ask:suggestions;
    button.focus();button.click();
  });
  reset();
  return {tabs,panel,suggestions,load,reset,scopeChanged:()=>{if(current!==scope())reset();},showAsk:()=>show(false)};
}
