import {creditFailure} from './provider-credit-health.js';

function retryReason(error){
  const message=String(error?.message||error||'');
  if(/timed? out|timeout/i.test(message))return 'timeout';
  const match=message.match(/(?:(?:OpenAI|Anthropic|Gemini) )?(?:request failed|returned) \(?([0-9]{3})\)?/i);
  if(!match)return '';
  const status=Number(match[1]);
  // A refused key or an empty balance fails the same way on every request until a person repairs the account,
  // so another connected provider answers. Anthropic reports an empty balance with status 400.
  if([401,402,403].includes(status))return 'provider_refused';
  if(creditFailure(status,message))return 'quota_or_rate_limit';
  if(status===408)return 'timeout';
  if(status===429)return 'quota_or_rate_limit';
  if(status>=500&&status<=599)return 'provider_outage';
  return '';
}

export async function generateCompanyExtraction({
  task='',fallbackProvider='',primaryIntegration=null,getFallbackIntegration,request={},runProvider
}={}){
  if(typeof runProvider!=='function')throw new TypeError('A provider request function is required');
  try{
    return {ok:true,result:await runProvider(primaryIntegration,request),fallback:{status:'not_used',used:false}};
  }catch(primaryError){
    const reason=retryReason(primaryError);
    const isEligible=['company-extraction','buyer-fit'].includes(task)
      &&['researcher','gemini'].includes(fallbackProvider)
      &&primaryIntegration?.provider
      &&Boolean(reason);
    if(!isEligible)return {ok:false,error:primaryError,fallback:{status:'not_used',used:false}};

    let candidates;
    try{candidates=[].concat(await getFallbackIntegration?.()||[]).filter(row=>row?.provider&&row.provider!==primaryIntegration.provider);}
    catch{return {ok:false,error:primaryError,fallback:{status:'lookup_failed',used:false,provider:fallbackProvider,reason}};}
    if(!candidates.length)return {ok:false,error:primaryError,fallback:{status:'not_configured',used:false,provider:fallbackProvider,reason}};

    let error,provider;
    for(const integration of candidates){
      provider=integration.provider;
      try{
        const result=await runProvider(integration,request);
        return {ok:true,result,fallback:{status:'used',used:true,from:primaryIntegration.provider,provider,reason}};
      }catch(cause){
        error=cause;
        // A third provider is asked only when the second one refused at once; a second timeout ends the request.
        if(!['provider_refused','quota_or_rate_limit'].includes(retryReason(cause)))break;
      }
    }
    return {ok:false,error,fallback:{status:'failed',used:false,from:primaryIntegration.provider,provider,reason}};
  }
}
