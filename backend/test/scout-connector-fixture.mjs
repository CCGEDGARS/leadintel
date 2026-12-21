import {indexProfiles} from '../src/scout-secondary-index.js';
import {encryptSecret,importAesKey} from '../src/oauth.js';
import {APOLLO_PEOPLE_SEARCH_URL} from '../src/enrichment.js';
import {isDeepStrictEqual} from 'node:util';

// Isolated benchmark only. No account secret, provider URL forwarding or
// network retry. Consume a recent connector response for the exact request.
export async function connectSnapshot(env,workspaceId,batches){
 const index=new Map(),responses=new Map();
 env.SCOUT_PROFILE_INDEX={get:k=>index.get(k),put:(k,v)=>index.set(k,v)};
 for(const c of batches){
  for(const entry of c.entries)await indexProfiles(env.SCOUT_PROFILE_INDEX,workspaceId,c,entry);
  responses.set(c.domain,{...c.apollo,at:Math.min(...c.entries.map(e=>e.at))});
 }
 const credential=await encryptSecret('offline-snapshot',await importAesKey(env.OAUTH_TOKEN_ENCRYPTION_KEY));
 await env.DB.prepare("INSERT INTO workspace_service_integrations(workspace_id,provider,encrypted_api_key,key_hint,metadata_json) VALUES(?,'apollo',?,'test',?)")
  .bind(workspaceId,credential,JSON.stringify({discovery_enabled:true,email_enrichment_enabled:false,phone_enrichment_enabled:false})).run();
 return (url,init)=>{
  if(url!==APOLLO_PEOPLE_SEARCH_URL||init.method!=='POST')throw Error('Outside search-only scope');
  const body=JSON.parse(init.body);
  const batch=responses.get(body.q_organization_domains_list?.[0]);
  if(!batch||!isDeepStrictEqual(body,batch.args)||Date.now()-batch.at>=900000)throw Error('No matching connector search');
  return Response.json({people:batch.people.map(({title,organization_name,last_name_obfuscated,name})=>
   ({title,organization_name,last_name_obfuscated,name}))});
 };
}
