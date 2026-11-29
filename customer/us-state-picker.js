(function(root){
  const geo=root.LeadIntelUSMarket,doc=root.document;
  let owner,apply,selected=[],active=false,initialized=false;
  function render(markets,codes,onApply,workspace){
    const row=doc.getElementById('us-scope'),dialog=doc.getElementById('us-state-dialog');
    if(!row||!dialog)return;
    const next=geo.normalize(codes),enabled=markets.includes('United States');
    if(dialog.open&&(owner!==workspace||!enabled||String(selected)!==String(next)))dialog.close();
    owner=workspace;apply=onApply;selected=next;active=enabled;
    row.hidden=!enabled;
    doc.getElementById('us-scope-summary').textContent=geo.summary(selected);
    if(initialized)return;
    initialized=true;
    const search=dialog.querySelector('[type=search]'),list=dialog.querySelector('.us-state-options'),save=dialog.querySelector('[data-apply]');
    const all=dialog.querySelector('[value=all]'),some=dialog.querySelector('[value=some]');
    function update(){
      const query=search.value.trim().toLowerCase();
      for(const item of list.children)item.hidden=!item.textContent.toLowerCase().includes(query);
      list.hidden=search.hidden=all.checked;
      save.disabled=some.checked&&!list.querySelector(':checked');
    }
    for(const [code,name] of Object.entries(geo.states)){
      const label=doc.createElement('label'),input=doc.createElement('input');
      input.type='checkbox';input.value=code;label.append(input,name+' ('+code+')');list.append(label);
    }
    row.querySelector('button').onclick=()=>{
      all.checked=!selected.length;some.checked=!!selected.length;search.value='';
      for(const input of list.querySelectorAll('input'))input.checked=selected.includes(input.value);
      update();dialog.showModal();
    };
    dialog.onchange=search.oninput=update;
    dialog.querySelector('[data-cancel]').onclick=()=>dialog.close();
    save.onclick=()=>{
      if(!active||!dialog.open||save.disabled)return;
      const codes=all.checked?[]:[...list.querySelectorAll(':checked')].map(input=>input.value);
      dialog.close();apply(codes.length===50?[]:codes);
    };
  }
  root.LeadIntelUSPicker={render};
})(window);
