const test=require('node:test');
const assert=require('node:assert/strict');
const {JSDOM}=require('jsdom');

test('private drawer keeps read status separate from resolution and guards workspace switches',async()=>{
  const {attachSuggestions}=await import('../copilot-suggestions.js');
  const doc=new JSDOM('<aside><header><div id="actions"></div></header><section id="chat"></section></aside>').window.document;
  let workspace='pilot',last=null,released=null,delay=false;
  const card={code:'research_deadline_missed',title:'Research has stalled',impact:'Pending results are not ready.',next:'Review the existing run.',status:'investigating',revision:1,unread:true};
  const calls=[];
  const request=async(body)=>{
    calls.push(body??null);
    if(body?.action==='read')card.unread=false;
    const value={cards:[{...card}],unread:Number(card.unread)};
    if(delay)return new Promise(resolve=>{released=()=>resolve(value);});
    return value;
  };
  const host=attachSuggestions({drawer:doc.querySelector('aside'),header:doc.querySelector('header'),body:doc.querySelector('#chat'),headActions:doc.querySelector('#actions'),scope:()=>workspace,request,onChange:data=>{last=data;},closeOverlays:()=>{}});
  assert.equal(host.tabs.hidden,true);
  await host.load();
  assert.equal(last.unread,1);
  host.suggestions.click();
  assert.equal(doc.querySelector('#copilot-ask-view').hidden,true);
  assert.match(host.panel.textContent,/Investigating.*Research has stalled/s);
  assert.match(host.panel.textContent,/Pending results.*Review the existing run/s);
  host.panel.querySelector('[data-suggestion-read]').click();
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(calls.at(-1).revision,1);
  assert.equal(last.unread,0);
  assert.match(host.panel.textContent,/Investigating.*Research has stalled/s);
  delay=true;
  const pending=host.load();
  workspace='other';host.reset();released();await pending;
  assert.equal(host.tabs.hidden,true);
  assert.equal(host.panel.textContent,'');
  assert.equal(doc.querySelector('#copilot-ask-view').hidden,false);
});
