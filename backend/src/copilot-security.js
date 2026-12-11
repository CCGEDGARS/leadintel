const PROTECTED_KEY_NAMES=new Set([
  'api_key','apikey','encrypted_api_key','access_token','refresh_token','password','secret',
  'client_secret','cookie','authorization','private_key','database_url','connection_string'
]);
const MAX_SCREEN_LABEL=160;
const MAX_ENTITY_TYPE=80;
const MAX_ENTITY_ID=180;
const MAX_EXTERNAL_QUERY=1000;
// B2 (2026-10-25): what the person just did — event kinds, step numbers and entity ids only, never page or form contents.
const MAX_ACTIVITY=20;
const ACTIVITY_KINDS=new Set(['step','module','edit','save','research','crm','website','outreach','discovery','settings','sync','control']);
const OBSERVED_ACTIONS=new Set(['website_activation','material_upload','material_change','service_settings','ai_settings','paid_preferences','profile_research','profile_synthesis','profile_approval','profile_edit','strategy_activation','strategy_research','strategy_edit','strategy_monitoring','company_selection','company_save','company_discovery','buyer_selection','buyer_contact','buyer_research','buyer_review','buyer_save','message_save','message_delivery','message_generation','message_translation','message_reopen','message_approval','delivery_send','delivery_manual','delivery_queue','delivery_recovery','delivery_pause']);
function sanitizeActivity(value){
  if(!Array.isArray(value))return null;
  const out=[];
  for(const item of value.slice(-MAX_ACTIVITY*2)){
    if(!item||typeof item!=='object'||Array.isArray(item))continue;
    const kind=cleanText(item.kind,24).toLowerCase();if(!ACTIVITY_KINDS.has(kind))continue;
    const entry={at:/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?Z?$/.test(String(item.at||''))?String(item.at).slice(0,24):'',kind};
    const step=Math.floor(Number(item.step));if(step>=1&&step<=7)entry.step=step;
    const label=cleanText(item.label,80);if(label)entry.label=label;
    const entityType=cleanText(item.entityType??item.entity_type,MAX_ENTITY_TYPE);if(entityType)entry.entityType=entityType;
    const entityId=cleanText(item.entityId??item.entity_id,MAX_ENTITY_ID);if(entityId)entry.entityId=entityId;
    if(kind==='control'&&/^[a-z][a-z0-9_-]{0,79}$/i.test(item.controlId||''))entry.controlId=item.controlId;
    out.push(entry);
  }
  return out.slice(-MAX_ACTIVITY);
}

function normalizedKey(value){return String(value??'').trim().toLowerCase().replace(/[\s.-]+/g,'_');}
function cleanText(value,max){return String(value??'').replace(/[\u0000-\u001f\u007f]+/g,' ').replace(/\s+/g,' ').trim().slice(0,max);}
function redactSecretLikeText(value,max=20000){
  return String(value??'').slice(0,max)
    .replace(/\b(?:authorization\s*:\s*)?bearer\s+[A-Za-z0-9._~+/=-]{8,}/gi,'[redacted]')
    .replace(/\bsk-(?:proj-|live-|test-)?[A-Za-z0-9_-]{12,}\b/gi,'[redacted]')
    .replace(/\b(api[_ -]?key|apikey|password|client[_ -]?secret|access[_ -]?token|refresh[_ -]?token)\s*[:=]\s*[^\s,;]+/gi,'$1=[redacted]');
}
function containsSecretLikeText(value){
  const text=String(value??'');
  return /\b(?:authorization\s*:\s*)?bearer\s+[A-Za-z0-9._~+/=-]{8,}/i.test(text)
    || /\bsk-(?:proj-|live-|test-)?[A-Za-z0-9_-]{12,}\b/i.test(text)
    || /\b(?:api[_ -]?key|apikey|password|client[_ -]?secret|access[_ -]?token|refresh[_ -]?token)\s*[:=]\s*(?!\[redacted\])[^\s,;]+/i.test(text);
}

export function containsProtectedKeyName(key){
  const normalized=normalizedKey(key);
  if(PROTECTED_KEY_NAMES.has(normalized))return true;
  if(/(^|_)(?:api_?key|access_?token|refresh_?token|password|secret|cookie|authorization|private_?key|database_?url|connection_?string)($|_)/i.test(normalized))return true;
  return false;
}

export function redactProtectedData(value,depth=0){
  if(depth>12)return null;
  if(value===null||value===undefined)return value;
  if(Array.isArray(value))return value.slice(0,100).map(item=>redactProtectedData(item,depth+1));
  if(typeof value==='object'){
    const out={};
    for(const [key,item] of Object.entries(value)){
      if(containsProtectedKeyName(key))continue;
      out[key]=redactProtectedData(item,depth+1);
    }
    return out;
  }
  if(typeof value==='string')return redactSecretLikeText(value);
  return value;
}

export function sanitizeClientScreenContext(input){
  const source=input&&typeof input==='object'&&!Array.isArray(input)?input:{};
  const step=Math.max(1,Math.min(7,Math.floor(Number(source.step)||1)));
  const label=cleanText(source.label,MAX_SCREEN_LABEL);
  const entityType=cleanText(source.entityType??source.entity_type,MAX_ENTITY_TYPE);
  const entityId=cleanText(source.entityId??source.entity_id,MAX_ENTITY_ID);
  const out={step,label};
  if(source.saveState&&['saved','unsaved','conflict','unknown'].includes(source.saveState.status))out.saveState={status:source.saveState.status,...(Number.isSafeInteger(source.saveState.version)&&source.saveState.version>=0?{version:source.saveState.version}:{})};
  if(entityType)out.entityType=entityType;
  if(entityId)out.entityId=entityId;
  const activity=sanitizeActivity(source.activity);
  if(activity)out.activity=activity;
  // Companies form targeting (country + two-digit industry codes) for the official market size; not personal data.
  if(source.marketSelection&&typeof source.marketSelection==='object'){
    const market=redactSecretLikeText(cleanText(source.marketSelection.market,90)).replace(/[\w.+-]+@[\w.-]+\.[a-z]{2,}/gi,'');
    const industries=Array.isArray(source.marketSelection.industries)?[...new Set(source.marketSelection.industries.map(code=>String(code??'').trim()).filter(code=>/^\d{2}$/.test(code)))].sort().slice(0,40):[];
    if(market)out.marketSelection={market,industries};
  }
  if(source.controls&&Array.isArray(source.controls.items))out.controls={items:source.controls.items.slice(0,40).map(item=>({label:redactSecretLikeText(cleanText(item?.label,100)).replace(/[\w.+-]+@[\w.-]+\.[a-z]{2,}/gi,'[redacted]'),id:/^[a-z][a-z0-9_-]{0,79}$/i.test(item?.id||'')?item.id:'',disabled:item?.disabled===true})),omitted:Math.max(0,Math.min(10000,Number(source.controls.omitted)||0)),coverage:'Untrusted visible control labels; not proof of execution or exhaustive app coverage.'};
  if(step===5&&Array.isArray(source.companyScores))out.companyScores=source.companyScores.slice(0,10).flatMap(row=>{
    const domain=row?.domain;
    if(typeof domain!=='string'||domain.length>160||!/^(?:[a-z0-9-]+\.)+[a-z0-9-]+$/i.test(domain)||!Number.isFinite(row.score)||row.score<0||row.score>100||!['current','previous'].includes(row.state))return [];
    return [{domain:domain.toLowerCase(),score:row.score,state:row.state}];
  });
  if(Array.isArray(source.operations))out.operations=source.operations.slice(-12).filter(row=>OBSERVED_ACTIONS.has(row?.action)).map(row=>({action:row.action,stage:Number.isInteger(row.stage)&&row.stage>=1&&row.stage<=7?row.stage:null,phase:['start','request','response','provider','persistence','complete','context'].includes(row.phase)?row.phase:'unknown',outcome:['started','pending','pass','fail','blocked','canceled','stale','partial','uncertain','timeout','retry','resumed','duplicate_hold'].includes(row.outcome)?row.outcome:'unknown',operationId:/^(?:setup|profile|strategy|companies|buyers|messages|delivery)-[a-z0-9-]{1,60}$/i.test(row.operationId||'')?row.operationId:'',at:/^\d{4}-\d\d-\d\dT[\d:.]+Z$/.test(row.at||'')?row.at:''}));
  return out;
}

export function sanitizeExternalResearchQuery(value){
  let text=cleanText(value,4000);
  text=redactSecretLikeText(text,4000)
    .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi,'[redacted]')
    .replace(/\b(?=[A-Za-z0-9_-]{32,}\b)(?=[A-Za-z0-9_-]*[A-Za-z])(?=[A-Za-z0-9_-]*\d)[A-Za-z0-9_-]+\b/g,'[redacted]')
    .replace(/(?:\[redacted\]\s*){2,}/gi,'[redacted] ')
    .replace(/\s+/g,' ')
    .trim();
  return text.slice(0,MAX_EXTERNAL_QUERY);
}

function findUnsafe(value,path='root',depth=0){
  if(depth>16)return `${path}: nesting too deep`;
  if(typeof value==='string'&&containsSecretLikeText(value))return `${path}: protected credential-like value`;
  if(!value||typeof value!=='object')return '';
  if(Array.isArray(value)){
    for(let index=0;index<value.length;index++){const found=findUnsafe(value[index],`${path}[${index}]`,depth+1);if(found)return found;}
    return '';
  }
  for(const [key,item] of Object.entries(value)){
    if(containsProtectedKeyName(key))return `${path}.${key}: protected key`;
    const found=findUnsafe(item,`${path}.${key}`,depth+1);if(found)return found;
  }
  return '';
}

export function assertModelSafe(value){
  const unsafe=findUnsafe(value);
  if(unsafe)throw new Error(`Copilot model context contains protected or unsafe data (${unsafe})`);
  return value;
}
