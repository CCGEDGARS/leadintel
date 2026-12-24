const fs=require('node:fs');
const vm=require('node:vm');
const Integrity=require('../../strategy-integrity.js');
const source=fs.readFileSync(require.resolve('../../discovery-ui.js'),'utf8');
const market=source.slice(source.indexOf('function discoveryMarket('),source.indexOf('function mainState()'));
const helpers=source.slice(source.indexOf('function fingerprint('),source.indexOf('function sameStrategyFingerprint('));
const projection=source.slice(source.indexOf('function companyQualificationProfile('),source.indexOf('\n}',source.indexOf('function companyQualificationProfile('))+2);
const roleParser=source.slice(source.indexOf('function roleList('),source.indexOf('function candidateBuyerRoles('));
const installed=new WeakSet();
module.exports=function install(context){
 if(installed.has(context))return context;
 installed.add(context);
 context.window||=context;
 context.window.LeadIntelStrategyIntegrity=Integrity;
 if(!context.localStorage){const storage=new Map();context.localStorage={getItem:key=>storage.get(key)||null,setItem:(key,value)=>storage.set(key,String(value)),removeItem:key=>storage.delete(key)};}
 // Older extracted-function fixtures return a new bridge literal on each read.
 // Keep one bridge identity while its workspace/session still reflect the fixture's live values.
 if(context.bridge){let accessor;const replace=read=>{const bridge=new Proxy({}, {get:(_,key)=>read()?.[key]});accessor=()=>bridge;};replace(context.bridge);Object.defineProperty(context,'bridge',{configurable:true,get:()=>accessor,set:replace});}
 context.mainState||=()=>({profile:{}});
 // The page reads its main section from storage. A fixture that gives only mainState() stores the same section here,
 // so a fingerprint is always worked out from what that fixture's workspace holds at that moment.
 const key='leadintel_customer_v2_state',base=context.localStorage;let reading=false;
 if(!('MAIN_STORAGE_KEY' in context))context.MAIN_STORAGE_KEY=key;
 context.localStorage=new Proxy(base,{get(target,name){
  if(name!=='getItem'){const value=target[name];return typeof value==='function'?value.bind(target):value;}
  return item=>{const saved=target.getItem(item);if(saved||item!==context.MAIN_STORAGE_KEY||reading)return saved;reading=true;try{return JSON.stringify(context.mainState());}finally{reading=false;}};
 }});
 vm.runInNewContext(market+'\n'+helpers+'\n'+projection+'\n'+roleParser,context);
 return context;
};
