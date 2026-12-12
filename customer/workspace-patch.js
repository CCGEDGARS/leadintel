(function(root,factory){
  const api=factory();
  if(typeof module!=="undefined"&&module.exports)module.exports=api;
  if(root)root.LeadIntelWorkspacePatch=api;
})(typeof globalThis!=="undefined"?globalThis:this,function(){
  "use strict";
  // Save only what changed. The browser sends the difference between the
  // workspace the server acknowledged (the base, at the CAS version) and the
  // workspace it wants stored, plus a hash of the whole intended workspace.
  // The server rebuilds the workspace from its own current copy and accepts it
  // only when the hash matches, so a patch can never store something the
  // browser did not hold. Any mismatch makes the browser send the full copy.
  const FORMAT='leadintel-workspace-patch-v1';
  const SECTIONS=['main','discovery','outreach','delivery','meta'];
  const LIST_KEYS=['id','domain','key','uuid','slug','url'];
  const isObject=value=>Boolean(value)&&typeof value==='object'&&!Array.isArray(value);
  function normalize(payload){const out={};for(const key of SECTIONS)if(Object.prototype.hasOwnProperty.call(Object(payload),key))out[key]=isObject(payload[key])?payload[key]:{};return out;}

  function equal(a,b){
    if(a===b)return true;
    if(typeof a!=='object'||typeof b!=='object'||a===null||b===null)return typeof a==='number'&&typeof b==='number'&&Number.isNaN(a)&&Number.isNaN(b);
    const arrayA=Array.isArray(a);if(arrayA!==Array.isArray(b))return false;
    if(arrayA){if(a.length!==b.length)return false;for(let i=0;i<a.length;i++)if(!equal(a[i],b[i]))return false;return true;}
    const keysA=Object.keys(a).filter(key=>a[key]!==undefined),keysB=Object.keys(b).filter(key=>b[key]!==undefined);if(keysA.length!==keysB.length)return false;
    for(const key of keysA)if(!Object.prototype.hasOwnProperty.call(b,key)||!equal(a[key],b[key]))return false;
    return true;
  }
  function identity(item){if(!isObject(item))return null;for(const key of LIST_KEYS){const value=item[key];if((typeof value==='string'&&value)||Number.isFinite(value))return key+':'+value;}return null;}
  const size=value=>{try{return JSON.stringify(value)?.length||0;}catch{return Infinity;}};

  // An op is {s:value} (replace), {o:{key:op},d:[keys]} (object edit) or
  // {l:[[from,to] | {v:item} | {p:[baseIndex,op]}]} (list rebuilt from base items).
  function diffValue(base,next){
    if(equal(base,next))return undefined;
    if(isObject(base)&&isObject(next))return diffObject(base,next);
    if(Array.isArray(base)&&Array.isArray(next)&&next.length>=4&&base.length>=4){const op=diffList(base,next);if(op&&size(op)<size(next))return op;}
    return {s:next===undefined?null:next};
  }
  function diffObject(base,next){
    const o={},d=[];
    for(const key of Object.keys(base))if(base[key]!==undefined&&(!Object.prototype.hasOwnProperty.call(next,key)||next[key]===undefined))d.push(key);
    for(const key of Object.keys(next)){if(next[key]===undefined)continue;const op=Object.prototype.hasOwnProperty.call(base,key)&&base[key]!==undefined?diffValue(base[key],next[key]):{s:next[key]};if(op)o[key]=op;}
    if(!d.length&&!Object.keys(o).length)return undefined;
    return d.length?{o,d}:{o};
  }
  function diffList(base,next){
    const byId=new Map(),byValue=new Map();
    base.forEach((item,index)=>{const id=identity(item);if(id!==null&&!byId.has(id))byId.set(id,index);else if(item===null||typeof item!=='object'){const key=typeof item+':'+String(item);if(!byValue.has(key))byValue.set(key,index);}});
    const out=[];let run=null;
    const flush=()=>{if(run){out.push([run[0],run[1]]);run=null;}};
    next.forEach((item,index)=>{
      const id=identity(item);let match=id!==null?byId.get(id):(item===null||typeof item!=='object')?byValue.get(typeof item+':'+String(item)):undefined;
      if(match===undefined&&index<base.length&&id===null&&identity(base[index])===null)match=index;
      if(match!==undefined&&equal(base[match],item)){if(run&&run[1]===match)run[1]++;else{flush();run=[match,match+1];}return;}
      flush();
      if(match!==undefined&&isObject(base[match])&&isObject(item)){const op=diffObject(base[match],item);if(op&&size(op)<size(item)){out.push({p:[match,op]});return;}}
      out.push({v:item});
    });
    flush();
    return {l:out};
  }

  function applyValue(base,op){
    if(!isObject(op))throw new Error('Invalid workspace patch');
    if(Object.prototype.hasOwnProperty.call(op,'s'))return op.s;
    if(op.o){
      if(!isObject(base)||!isObject(op.o))throw new Error('Workspace patch does not match the saved workspace');
      const out={...base};for(const key of Array.isArray(op.d)?op.d:[])delete out[String(key)];
      for(const [key,child] of Object.entries(op.o))out[key]=Object.prototype.hasOwnProperty.call(base,key)?applyValue(base[key],child):applyValue(undefined,child);
      return out;
    }
    if(Array.isArray(op.l)){
      if(!Array.isArray(base))throw new Error('Workspace patch does not match the saved workspace');
      const out=[];
      for(const entry of op.l){
        if(Array.isArray(entry)){const [from,to]=entry;if(!Number.isInteger(from)||!Number.isInteger(to)||from<0||to<from||to>base.length)throw new Error('Workspace patch does not match the saved workspace');for(let i=from;i<to;i++)out.push(base[i]);}
        else if(isObject(entry)&&Object.prototype.hasOwnProperty.call(entry,'v'))out.push(entry.v);
        else if(isObject(entry)&&Array.isArray(entry.p)&&Number.isInteger(entry.p[0])&&entry.p[0]>=0&&entry.p[0]<base.length)out.push(applyValue(base[entry.p[0]],entry.p[1]));
        else throw new Error('Invalid workspace patch');
      }
      return out;
    }
    if(base===undefined)throw new Error('Invalid workspace patch');
    throw new Error('Invalid workspace patch');
  }

  // Key-order independent JSON, so the browser and the server hash the same
  // workspace to the same value whatever order its keys were parsed in.
  function canonical(value){
    const parts=[];
    const walk=item=>{
      if(item===null||typeof item!=='object'){parts.push(item===undefined||typeof item==='function'?'null':JSON.stringify(item));return;}
      if(typeof item.toJSON==='function'){walk(item.toJSON());return;}
      if(Array.isArray(item)){parts.push('[');item.forEach((entry,index)=>{if(index)parts.push(',');walk(entry);});parts.push(']');return;}
      parts.push('{');let first=true;
      for(const key of Object.keys(item).sort()){const entry=item[key];if(entry===undefined||typeof entry==='function')continue;if(!first)parts.push(',');first=false;parts.push(JSON.stringify(key),':');walk(entry);}
      parts.push('}');
    };
    walk(value);return parts.join('');
  }
  async function hash(payload){
    const digest=await globalThis.crypto.subtle.digest('SHA-256',new TextEncoder().encode(canonical(normalize(payload))));
    return Array.from(new Uint8Array(digest),byte=>byte.toString(16).padStart(2,'0')).join('');
  }

  // Returns the patch payload, or null when there is nothing to gain over a
  // full upload. `base` and `next` are restored (uncompressed) workspaces.
  async function createPatch(base,next){
    const from=normalize(base),to=normalize(next);
    const op=diffObject(from,to)||{o:{}};
    return {format:FORMAT,target:await hash(to),op};
  }
  function isPatch(payload){return isObject(payload)&&payload.format===FORMAT;}
  function applyPatch(base,patch){
    if(!isPatch(patch)||typeof patch.target!=='string'||!/^[0-9a-f]{64}$/.test(patch.target))throw new Error('Invalid workspace patch');
    return normalize(applyValue(normalize(base),patch.op));
  }
  return {FORMAT,createPatch,applyPatch,isPatch,hash,canonical,normalize,equal};
});
