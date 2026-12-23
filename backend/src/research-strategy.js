export async function meteredBuyerResearchAllowed(env,workspaceId){
 const settings=await env.DB.prepare('SELECT full_research_policy FROM workspace_research_settings WHERE workspace_id=?').bind(workspaceId).first();
 return settings?.full_research_policy!=='free_only';
}
export async function allowFullResearch(env,workspaceId){
 if(!await meteredBuyerResearchAllowed(env,workspaceId)){
  throw Object.assign(Error('Metered research is disabled in Settings → AI engines → Search strategy.'),{status:403,code:'FULL_RESEARCH_DISABLED'});
 }
}

// LinkedIn profile search runs in every buyer search unless the workspace turned it off. A workspace with no saved
// settings, or a settings read that fails, keeps it on.
export async function linkedinBuyerSearchOn(env,workspaceId){
 try{
  const settings=await env.DB.prepare('SELECT linkedin_buyer_search FROM workspace_research_settings WHERE workspace_id=?').bind(workspaceId).first();
  return Number(settings?.linkedin_buyer_search??1)!==0;
 }catch{return true;}
}
