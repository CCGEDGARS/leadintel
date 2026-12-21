// Server-only search records. No client URLs, provider keys or raw query text
// in storage keys. The reader rechecks attribution before returning review leads.
const ttl=900;
export async function profileKey(workspaceId,c,q){
 const fields=[workspaceId,c.market,c.company,c.domain,q];
 if(fields.some(v=>typeof v!=='string'||!v.trim()||v.length>768))throw Error('Missing profile index scope');
 const bytes=new TextEncoder().encode(JSON.stringify(fields));
 const hash=await crypto.subtle.digest('SHA-256',bytes);
 return 'scout-profile-v1:'+Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,'0')).join('');
}
function records(q,hits){
 const site=q.split(' ')[0];
 if(!['site:xing.com/profile','site:linkedin.com/in'].includes(site)||!Array.isArray(hits)||hits.length>10)
  throw Error('Invalid profile index response');
 return hits.map(h=>{
  if(typeof h?.url!=='string'||typeof h.title!=='string'||typeof h.description!=='string'||
   h.title.length>320||h.description.length>5000||h.url.length>300||
   !(site==='site:xing.com/profile'?/^https:\/\/(?:www\.)?xing\.com\/profile\/[\w-]+\/?$/:/^https:\/\/(?:(?:www|[a-z]{2})\.)?linkedin\.com\/in\/[\w-]+\/?$/).test(h.url))
    throw Error('Invalid profile record');
  return {url:h.url,title:h.title,description:h.description};
 });
}
// Only the trusted connector importer can populate the independent index.
// Never reset the original retrieval time during replay.
export async function indexProfiles(store,workspaceId,c,{q,hits,at}){
 const key=await profileKey(workspaceId,c,q);
 const age=Date.now()-at;
 if(!Number.isSafeInteger(at)||age<0||age>(ttl-61)*1000)throw Error('Expired index input');
 await store.put(key,JSON.stringify({key,at,hits:records(q,hits)}),{expirationTtl:ttl-Math.ceil(age/1000)});
}
async function cachedProfiles(store,workspaceId,c,q,signal){
 const key=await profileKey(workspaceId,c,q);
 signal.throwIfAborted();
 let stop;
 try{
  const raw=await Promise.race([store.get(key),new Promise((_,reject)=>{
   stop=()=>reject(signal.reason);
   signal.addEventListener('abort',stop,{once:true});
  })]);
  if(typeof raw!=='string'||raw.length>80000)throw Error('Index not populated');
  const batch=JSON.parse(raw),age=Date.now()-batch.at;
  if(batch.key!==key||!Number.isSafeInteger(batch.at)||age<0||age>=ttl*1000)throw Error('Index not current');
  return records(q,batch.hits);
 }finally{signal.removeEventListener('abort',stop)}
}

// A private service binding can refresh missing records. The only request
// fields leaving the worker are the public query, result cap and zero budget.
export async function secondaryProfiles(store,workspaceId,c,q,signal,source){
 if(store){
  try{return await cachedProfiles(store,workspaceId,c,q,signal);}
  catch(error){if(!source||signal.aborted)throw error;}
 }
 signal.throwIfAborted();
 await profileKey(workspaceId,c,q);
 records(q,[]);
 let abort;
 try{
  const result=await Promise.race([
   source.searchFreeProfiles({query:q,limit:10,maxCredits:0}),
   new Promise((_,reject)=>{
    abort=()=>reject(signal.reason);
    signal.addEventListener('abort',abort,{once:true});
    if(signal.aborted)abort();
   })
  ]);
  if(result?.q!==q||result.credits!==0||!Number.isSafeInteger(result.at)||
    result.at>Date.now()||Date.now()-result.at>(ttl-61)*1000)throw Error('Invalid secondary response');
  const hits=records(q,result.hits);
  signal.throwIfAborted();
  return hits;
 }finally{signal.removeEventListener('abort',abort)}
}
