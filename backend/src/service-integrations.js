import {allowFullResearch} from './research-strategy.js';
import {scoutRestrictedText,scoutPublicCapture} from './scout-primary.js';
import {requestFirecrawl,pdfAddress,reportedFirecrawlCredits} from './firecrawl-request.js';
import {requestPerplexitySearch} from './perplexity-request.js';
import {apolloWebhookSigningSecret} from './apollo-crm-webhook.js';
import {exposePublishedEmailHtml} from './published-email-html.js';
import {loadConfirmationLevel} from './contact-confirmation-policy.js';
import {sha256,cookieValue} from './security.js';
import {importAesKey,encryptSecret,decryptSecret} from './oauth.js';
import {APOLLO_PEOPLE_SEARCH_URL,normalizeDomain as normalizeApolloDomain} from './enrichment.js';
import {fetchWithScrapling,scraplingConfigured,wakeScrapling} from './scrapling.js';
import {fetchWithBrowser,browserReaderConfigured} from './browser-reader.js';
import {creditFailure,recordProviderCredit,providerCreditIssue,verifiedCreditBalance} from './provider-credit-health.js';
import {parseRetryAfterMs,recordFirecrawlRateLimit} from './firecrawl-rate-gate.js';

const PROVIDERS=Object.freeze(['apollo','firecrawl','hunter','treg','perplexity']);
const PROVIDER_NAMES=Object.freeze({apollo:'Apollo.io',firecrawl:'Firecrawl',hunter:'Hunter',treg:'Treg',perplexity:'Perplexity'});
const MAX_DIRECT_PAGE_BYTES=2_000_000;
const MAX_DIRECT_PAGE_CHARS=60_000;
// One page can print a whole trade show: 185 exhibitors took 87,000 characters on a real list (25 December 2026), and the
// ordinary cap ended at the letter R. Only a read that asks for an exhibitor list gets this longer text.
const MAX_EXHIBITOR_LIST_CHARS=300_000;
const MAX_DIRECT_REDIRECTS=4;
const APOLLO_PEOPLE_SENIORITIES=Object.freeze(['owner','founder','c_suite','partner','vp','head','director','manager']);
const DNS_DOMAIN=/^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i;
const json=(value,status=200,headers={})=>new Response(JSON.stringify(value),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store',...headers}});
const error=(message,status,headers,code)=>json({error:message,...(code?{code}:{})},status,headers);
const uuid=()=>crypto.randomUUID();
const providerSignal=(request,timeout=30000)=>AbortSignal.any([request.signal,AbortSignal.timeout(timeout)]);
const cancelledResponse=(signal,cors)=>error(signal.reason?.name==='TimeoutError'?'Provider request timed out':'Provider request was cancelled',signal.reason?.name==='TimeoutError'?504:499,cors,'SERVICE_REQUEST_CANCELLED');
const clean=(value,max=1000)=>String(value??'').replace(/\s+/g,' ').trim().slice(0,max);
const keyHint=apiKey=>`••••${String(apiKey||'').slice(-4)}`;

async function sessionUser(request,env){
  const token=cookieValue(request,'leadintel_session');if(!token)return null;
  const tokenHash=await sha256(token);
  const user=await env.DB.prepare(`SELECT users.id,users.email,users.display_name,users.role,sessions.expires_at FROM sessions JOIN users ON users.id=sessions.user_id WHERE sessions.token_hash=? AND sessions.expires_at>datetime('now')`).bind(tokenHash).first();
  return user?{...user,sessionTokenHash:tokenHash}:null;
}
async function membership(env,workspaceId,userId){return env.DB.prepare('SELECT role FROM workspace_members WHERE workspace_id=? AND user_id=?').bind(workspaceId,userId).first();}
async function requireMember(request,env,workspaceId,roles=[]){
  const user=await sessionUser(request,env);if(!user)return {error:'Authentication required',status:401};
  const member=await membership(env,workspaceId,user.id);if(!member)return {error:'Workspace access denied',status:403};
  if(roles.length&&!roles.includes(member.role))return {error:'Workspace role is not permitted',status:403};
  return {user,member};
}
async function audit(env,{workspaceId,userId,type,provider,metadata={}}){
  try{await env.DB.prepare(`INSERT INTO audit_events(id,workspace_id,user_id,event_type,entity_type,entity_id,metadata_json) VALUES(?,?,?,?,?,?,?)`).bind(uuid(),workspaceId,userId,type,'workspace_service_integration',provider,JSON.stringify(metadata)).run();}catch{}
}
function normalizeProvider(value){const provider=clean(value,40).toLowerCase();return PROVIDERS.includes(provider)?provider:'';}
function validateApiKey(value){const apiKey=String(value||'').trim();if(apiKey.length<8||apiKey.length>8192||/[\r\n]/.test(apiKey))throw new Error('A valid provider API key is required');return apiKey;}
const OWNER_SESSION_GUARD="EXISTS(SELECT 1 FROM sessions s JOIN users u ON u.id=s.user_id JOIN workspace_members wm ON wm.user_id=u.id WHERE s.token_hash=? AND s.user_id=? AND s.expires_at>datetime('now') AND wm.workspace_id=? AND wm.role='owner')";
async function deniedOwnerCommit(env,{workspaceId,user,provider,operationId,cors}){
  const session=await env.DB.prepare("SELECT 1 FROM sessions JOIN users ON users.id=sessions.user_id WHERE sessions.token_hash=? AND sessions.user_id=? AND sessions.expires_at>datetime('now')").bind(user.sessionTokenHash,user.id).first();
  const member=session?await membership(env,workspaceId,user.id):null;
  const status=!session?401:member?.role!=='owner'?403:0;if(!status)return null;
  await audit(env,{workspaceId,userId:user.id,type:'service.provider_authorization_revoked',provider,metadata:{operation_id:operationId,reason:status===401?'session_expired_or_revoked':'workspace_owner_revoked'}});
  return error(status===401?'Authentication expired or was revoked. Sign in again before changing connections.':'Workspace owner permission changed. Reload Settings.',status,cors);
}
function encryptionConfigured(env){return Boolean(String(env.OAUTH_TOKEN_ENCRYPTION_KEY||'').trim());}
const TREG_CONNECTION_ERRORS=Object.freeze({
 TREG_AUTH_REJECTED:'Treg rejected the connection request (HTTP 401). The saved credential was not accepted.',
 TREG_ACCESS_DENIED:'Treg denied the connection request (HTTP 403). Team permissions or a provider access restriction need checking; this does not establish that the key is wrong.',
 TREG_RATE_LIMITED:'Treg temporarily rate-limited the connection check (HTTP 429). Keep the key and try later.',
 TREG_UNAVAILABLE:'Treg returned a server error during the connection check. Keep the key and try later.',
 TREG_REDIRECT_BLOCKED:'Treg redirected the connection check. LeadIntel did not forward your credential; the endpoint needs checking.',
 TREG_HTTP_ERROR:'Treg returned an unexpected HTTP status during the connection check.',
 TREG_TIMEOUT:'Treg connection check timed out. This does not establish that the key is wrong.',
 TREG_NETWORK_ERROR:'LeadIntel could not reach the Treg connection endpoint. This does not establish that the key is wrong.',
 TREG_INVALID_RESPONSE:'Treg returned an unreadable connection response. LeadIntel could not validate it.',
 TREG_TEAM_REQUIRED:'Treg answered, but no active team was returned for this credential.',
 TREG_BALANCE_RESPONSE_INVALID:'Treg answered, but its balance response did not match the expected format.'
});
function tregConnectionFailure(code,httpStatus){return Object.assign(new Error(TREG_CONNECTION_ERRORS[code]),{code,...(httpStatus?{httpStatus}:{})});}
function verificationDiagnostic(provider,cause){return provider==='treg'&&Object.hasOwn(TREG_CONNECTION_ERRORS,cause?.code)?{code:cause.code,...(Number.isInteger(cause.httpStatus)&&cause.httpStatus>=100&&cause.httpStatus<=599?{http_status:cause.httpStatus}:{})}:{};}
function verificationMessage(provider,cause){
  if(provider==='treg'&&Object.hasOwn(TREG_CONNECTION_ERRORS,cause?.code))return TREG_CONNECTION_ERRORS[cause.code];
  if(cause?.code==='CHECK_TIMEOUT')return PROVIDER_NAMES[provider]+' did not respond in time. Retry the connection check shortly.';
  if(cause?.code==='CHECK_CANCELLED')return PROVIDER_NAMES[provider]+' check cancelled. Retry when ready.';
  if(cause?.code==='CHECK_RESPONSE')return PROVIDER_NAMES[provider]+' returned an unexpected response. Retry the connection check shortly.';
  // Provider bodies and network errors can echo credentials or account details.
  return creditFailure(0,cause?.message)||/\(402\)/.test(String(cause?.message))?`${PROVIDER_NAMES[provider]} credits exhausted or payment required`:`${PROVIDER_NAMES[provider]} connection check failed. Check the API key and try again.`;
}
async function integrationRow(env,workspaceId,provider){return env.DB.prepare(`SELECT provider,encrypted_api_key,key_hint,metadata_json,verified_at,last_used_at FROM workspace_service_integrations WHERE workspace_id=? AND provider=?`).bind(workspaceId,provider).first();}
async function decryptRow(env,row){if(!row||!encryptionConfigured(env))return '';const key=await importAesKey(env.OAUTH_TOKEN_ENCRYPTION_KEY);return decryptSecret(row.encrypted_api_key,key);}

function invalidCheckResponse(){return Object.assign(new Error('Unexpected account response'),{code:'CHECK_RESPONSE'});}
function accountData(value){return !!value&&typeof value==='object'&&!Array.isArray(value);}
function creditCount(value){
  if(value==null)return null;
  if(typeof value==='number'&&Number.isFinite(value))return value;
  if(typeof value==='string'&&/^-?\d+(?:\.\d+)?$/.test(value.trim())&&Number.isFinite(Number(value)))return Number(value);
  throw invalidCheckResponse();
}
async function verifyApollo(apiKey,signal){
  const response=await fetch('https://api.apollo.io/api/v1/auth/health',{method:'GET',signal,headers:{'Content-Type':'application/json','Cache-Control':'no-cache','x-api-key':apiKey}});
  const payload=await response.json().catch(()=>({}));
  if(!response.ok||payload?.healthy===false||payload?.is_logged_in===false)throw new Error(payload?.error||`Apollo verification failed (${response.status})`);
  if(payload?.healthy!==true||payload?.is_logged_in!==true)throw invalidCheckResponse();
  return {healthy:true,is_logged_in:true};
}
async function verifyFirecrawl(apiKey,signal){
  const response=await fetch('https://api.firecrawl.dev/v2/team/credit-usage',{method:'GET',signal,headers:{Accept:'application/json',Authorization:`Bearer ${apiKey}`}});
  const payload=await response.json().catch(()=>({}));if(!response.ok||payload?.success===false)throw new Error(payload?.error||`Firecrawl verification failed (${response.status})`);
  if(payload?.success!==true||!accountData(payload.data))throw invalidCheckResponse();
  const data=payload.data;return {remaining_credits:creditCount(data.remainingCredits),plan_credits:creditCount(data.planCredits)??0,billing_period_end:data.billingPeriodEnd||null,credits_checked_at:new Date().toISOString()};
}
async function verifyHunter(apiKey,signal){
  const response=await fetch('https://api.hunter.io/v2/account',{method:'GET',signal,headers:{Accept:'application/json','X-API-KEY':apiKey}});
  const payload=await response.json().catch(()=>({}));
  if(!response.ok)throw new Error(creditFailure(response.status,JSON.stringify(payload))?'Hunter credits exhausted or payment required':response.status===401||response.status===403?'Hunter rejected this API key':`Hunter connection check failed (${response.status})`);
  if(!accountData(payload?.data)||(!accountData(payload.data.requests)&&!clean(payload.data.plan_name,80)))throw invalidCheckResponse();
  const remaining=kind=>creditCount(payload.data.requests?.[kind]?.remaining);
  return {plan:clean(payload.data.plan_name,80),remaining_credits:remaining('credits'),remaining_searches:remaining('searches'),remaining_verifications:remaining('verifications')};
}
export async function verifyTreg(apiKey,signal=AbortSignal.timeout(20000)){
  // Check the same REST credential surface as /call/, not MCP OAuth.
  // /home is a read-only member endpoint: it proves a resolved team and balance
  // without dispatching a metered contact lookup. Never forward this token in
  // Authorization: /call/ relays that header to upstream providers.
  let response;
  try{response=await fetch('https://treg.to/home',{method:'GET',headers:{'X-Treg-Token':apiKey,Accept:'application/json'},redirect:'manual',signal});}
  catch(cause){throw tregConnectionFailure(cause?.name==='TimeoutError'||cause?.name==='AbortError'?'TREG_TIMEOUT':'TREG_NETWORK_ERROR');}
  if(response.status>=300&&response.status<400)throw tregConnectionFailure('TREG_REDIRECT_BLOCKED',response.status);
  if(!response.ok)throw tregConnectionFailure(response.status===401?'TREG_AUTH_REJECTED':response.status===403?'TREG_ACCESS_DENIED':response.status===429?'TREG_RATE_LIMITED':response.status>=500?'TREG_UNAVAILABLE':'TREG_HTTP_ERROR',response.status);
  let account;try{account=await response.json();}catch{throw tregConnectionFailure('TREG_INVALID_RESPONSE',response.status);}
  if(!account||typeof account!=='object'||Array.isArray(account))throw tregConnectionFailure('TREG_INVALID_RESPONSE',response.status);
  if(typeof account.team!=='string'||!account.team.trim())throw tregConnectionFailure('TREG_TEAM_REQUIRED',response.status);
  if(!Number.isSafeInteger(account.balance_micro))throw tregConnectionFailure('TREG_BALANCE_RESPONSE_INVALID',response.status);
  return {team:clean(account.team,100),balance_usd:account.balance_micro/1_000_000,authentication_surface:'rest'};
}
// Perplexity has no account or balance endpoint. An empty query is refused with 400 invalid_request once the key is
// accepted, and with 401 invalid_api_key when it is not; invalid requests are not billed (Perplexity pricing and probe,
// 26 Nov 2026). The check therefore costs nothing.
export async function verifyPerplexity(apiKey,{fetchImpl=fetch,signal}={}){
  const response=await fetchImpl('https://api.perplexity.ai/search',{method:'POST',signal,headers:{Accept:'application/json','Content-Type':'application/json',Authorization:`Bearer ${apiKey}`},body:JSON.stringify({query:[]})});
  const failure=message=>Object.assign(new Error(message),{httpStatus:response.status});
  if(response.status===400||response.ok){
    const payload=await response.json().catch(()=>null);
    if(response.status===400?payload?.error?.type!=='invalid_request':!Array.isArray(payload?.results))throw invalidCheckResponse();
    return {search_api:'available',check:'no_credit_validation',checked_at:new Date().toISOString()};
  }
  if(response.status===401||response.status===403)throw failure('Perplexity rejected this API key');
  if(response.status===402)throw failure('Perplexity credits exhausted or payment required');
  if(response.status===429)throw failure('Perplexity rate limit reached; check the connection again shortly');
  throw failure(`Perplexity connection check failed (${response.status})`);
}
async function verifyCredential(provider,apiKey,requestSignal){
  // Bound both transport and body consumption, even if a reader ignores abort.
  const controller=new AbortController(),signal=controller.signal;
  const cancel=()=>controller.abort();
  const interrupted=()=>Object.assign(new Error('Connection check interrupted'),{code:'CHECK_CANCELLED'});
  if(requestSignal?.aborted)throw interrupted();
  requestSignal?.addEventListener('abort',cancel,{once:true});
  const timer=setTimeout(()=>controller.abort(),15000);
  try{
    const stopped=new Promise((_,reject)=>signal.addEventListener('abort',()=>{
      if(requestSignal?.aborted)return reject(interrupted());
      reject(provider==='treg'?tregConnectionFailure('TREG_TIMEOUT'):Object.assign(new Error('Connection check timed out'),{code:'CHECK_TIMEOUT'}));
    },{once:true}));
    const check=provider==='perplexity'?verifyPerplexity(apiKey,{signal})
      :provider==='treg'?verifyTreg(apiKey,signal)
      :provider==='apollo'?verifyApollo(apiKey,signal)
      :provider==='firecrawl'?verifyFirecrawl(apiKey,signal):verifyHunter(apiKey,signal);
    return await Promise.race([stopped,check]);
  }finally{
    clearTimeout(timer);
    requestSignal?.removeEventListener('abort',cancel);
  }
}


function privateIpv4(hostname){
  const parts=hostname.split('.');if(parts.length!==4||parts.some(part=>!/^\d+$/.test(part)||Number(part)>255))return false;
  const [a,b]=parts.map(Number);
  return a===0||a===10||a===127||(a===100&&b>=64&&b<=127)||(a===169&&b===254)||(a===172&&b>=16&&b<=31)||(a===192&&b===168)||(a===198&&(b===18||b===19))||a>=224;
}
function privateIpv6(hostname){
  const host=hostname.replace(/^\[|\]$/g,'').toLowerCase();
  if(!host.includes(':'))return false;
  if(host==='::'||host==='::1')return true;
  if(/^f[cd]/.test(host)||/^fe[89ab]/.test(host))return true;
  // URL canonicalizes dotted IPv4-mapped addresses to two hexadecimal groups.
  const mappedHex=host.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
  if(mappedHex){const high=parseInt(mappedHex[1],16),low=parseInt(mappedHex[2],16);return privateIpv4([high>>8,high&255,low>>8,low&255].join('.'));}
  const mapped=host.match(/::ffff:(\d+\.\d+\.\d+\.\d+)$/);return Boolean(mapped&&privateIpv4(mapped[1]));
}
export function publicResearchUrl(value,base){
  let url;try{url=base?new URL(String(value||''),base):new URL(String(value||''));}catch{return null;}
  if(!['http:','https:'].includes(url.protocol)||url.username||url.password)return null;
  if(url.port&&!['80','443'].includes(url.port))return null;
  const hostname=url.hostname.replace(/^\[|\]$/g,'').replace(/\.$/,'').toLowerCase();
  if(!hostname||hostname==='localhost'||hostname.endsWith('.localhost')||hostname.endsWith('.local')||hostname.endsWith('.internal')||hostname.endsWith('.lan')||privateIpv4(hostname)||privateIpv6(hostname))return null;
  return url;
}
// Named entities of the letters and marks that European company pages write that way ("St&aring;lkonstruktion",
// "caf&eacute;", "&ndash;"). Read on 1 Dec 2026: a page with 86 such entities reached the model as written, the model
// quoted the text with the real letters, and no quote was found on the page. A soft hyphen is no part of a word.
const NAMED_HTML_ENTITIES={nbsp:' ',amp:'&',quot:'"',apos:"'",lt:'<',gt:'>',shy:'',zwnj:'',zwj:'',ensp:' ',emsp:' ',thinsp:' ',
  aring:'å',Aring:'Å',oslash:'ø',Oslash:'Ø',aelig:'æ',AElig:'Æ',auml:'ä',Auml:'Ä',ouml:'ö',Ouml:'Ö',uuml:'ü',Uuml:'Ü',szlig:'ß',
  eacute:'é',Eacute:'É',egrave:'è',Egrave:'È',ecirc:'ê',Ecirc:'Ê',euml:'ë',Euml:'Ë',aacute:'á',Aacute:'Á',agrave:'à',Agrave:'À',acirc:'â',Acirc:'Â',atilde:'ã',Atilde:'Ã',
  iacute:'í',Iacute:'Í',igrave:'ì',Igrave:'Ì',icirc:'î',Icirc:'Î',iuml:'ï',Iuml:'Ï',oacute:'ó',Oacute:'Ó',ograve:'ò',Ograve:'Ò',ocirc:'ô',Ocirc:'Ô',otilde:'õ',Otilde:'Õ',
  uacute:'ú',Uacute:'Ú',ugrave:'ù',Ugrave:'Ù',ucirc:'û',Ucirc:'Û',yacute:'ý',Yacute:'Ý',yuml:'ÿ',ccedil:'ç',Ccedil:'Ç',ntilde:'ñ',Ntilde:'Ñ',eth:'ð',ETH:'Ð',thorn:'þ',THORN:'Þ',
  ndash:'–',mdash:'—',hellip:'…',lsquo:'‘',rsquo:'’',sbquo:'‚',ldquo:'“',rdquo:'”',bdquo:'„',laquo:'«',raquo:'»',bull:'•',middot:'·',
  copy:'©',reg:'®',trade:'™',euro:'€',pound:'£',deg:'°',sup2:'²',sup3:'³',frac12:'½',frac14:'¼',frac34:'¾',times:'×',sect:'§',para:'¶',micro:'µ',plusmn:'±'};
// One pass: an entity that is itself written out as text ("&amp;aring;") is decoded once and stays text.
function decodeHtmlEntities(value){
  return String(value||'').replace(/&(?:#(\d+)|#x([0-9a-f]+)|([a-z][a-z0-9]{1,7}));/gi,(whole,decimal,hex,name)=>{
    if(decimal)return String.fromCodePoint(Math.min(1114111,Number(decimal)||32));
    if(hex)return String.fromCodePoint(Math.min(1114111,parseInt(hex,16)||32));
    if(Object.hasOwn(NAMED_HTML_ENTITIES,name))return NAMED_HTML_ENTITIES[name];
    // The six markup entities were always read in any case ("&AMP;").
    return /^(?:nbsp|amp|quot|apos|lt|gt)$/i.test(name)?NAMED_HTML_ENTITIES[name.toLowerCase()]:whole;
  });
}
// Bump whenever htmlText or the page-read output format changes: saved reads from an older reader are
// never reused across jobs, so a reader fix is not hidden for 30 days by pages read before it (11 Dec 2026).
export const PAGE_READER_VERSION='20261211-page-reader-v1';
function htmlText(html,baseUrl,maxChars=MAX_DIRECT_PAGE_CHARS){
  const withoutNoise=exposePublishedEmailHtml(String(html||'').replace(/<!--[\s\S]*?-->/g,' ').replace(/<(script|style|noscript|svg|template)\b[^>]*>[\s\S]*?<\/\1>/gi,' '));
  const semantic=withoutNoise.replace(/<h([1-6])\b[^>]*>\s*/gi,(_,level)=>'\n'+'#'.repeat(Number(level))+' ').replace(/<(strong|b)\b[^>]*>([\s\S]*?)<\/\1>/gi,(_,tag,text)=>'**'+clean(text.replace(/<[^>]*>/g,' '))+'** ').replace(/<\/t[dh]>/gi,' | ').replace(/<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi,(_,href,label)=>{let target;try{target=new URL(decodeHtmlEntities(href),baseUrl);}catch{return label;}
    // A markdown link label must stay on one line, or every downstream reader sees a broken link. Staff cards
    // often wrap the person's name in a heading inside the anchor (WordPress contact grids, read live on
    // vesti-olsen.dk 10 Dec 2026), and the later block passes would turn the label's </h3> and </div> into
    // newlines inside the finished link. So the label is flattened here: its own block tags first, a heading
    // becomes the bold name the staff reader knows, and everything sits on one line.
    const inline=label.replace(/<(?:br|hr)\b[^>]*>/gi,'\n').replace(/<\/(?:p|div|section|article|main|header|footer|nav|li|h[1-6]|tr)>/gi,'\n').replace(/<[^>]+>/g,' ')
      .replace(/#{1,6} +([^\n]+)/g,(_,text)=>{const name=clean(text.replace(/\*+/g,''));return name?'**'+name+'** ':' ';})
      .replace(/\s+/g,' ').trim();
    // A link whose label held block structure stands on a line of its own, the card shape the readers know
    // from Firecrawl's markdown. A plain inline link stays beside its label ("Telefon: [40 13 00 01](tel:…)").
    const block=/<\/?(?:h[1-6]|p|div|section|article|li|tr|br)\b/i.test(label);
    // An image-only page link has no text once its tags are gone; writing "[](url)" would glue to the next
    // link ("[](url)[24 89 87 52](tel:…)") and hide the card from the line readers.
    if(!inline&&!['mailto:','tel:'].includes(target.protocol))return block?'\n':' ';
    const link=['http:','https:','mailto:','tel:'].includes(target.protocol)?'['+inline+']('+target.href+')':inline;
    return block?'\n'+link+'\n':link;});
  return decodeHtmlEntities(semantic.replace(/<(br|hr)\b[^>]*>/gi,'\n').replace(/<\/(p|div|section|article|main|header|footer|nav|li|h[1-6]|tr)>/gi,'\n').replace(/<[^>]+>/g,' ')).replace(/[ \t]+/g,' ').replace(/\s*\n\s*/g,'\n').replace(/\n{3,}/g,'\n\n').trim().slice(0,maxChars);
}
function htmlMeta(html,name){
  const source=String(html||'');
  if(name==='title'){const match=source.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);return clean(decodeHtmlEntities(match?.[1]||''),180);}
  const tags=source.match(/<meta\b[^>]*>/gi)||[];
  for(const tag of tags){
    if(!new RegExp(`(?:name|property)\\s*=\\s*["'](?:${name}|og:${name})["']`,'i').test(tag))continue;
    const content=tag.match(/content\s*=\s*["']([^"']*)["']/i);if(content)return clean(decodeHtmlEntities(content[1]),500);
  }
  return '';
}
async function boundedPageBytes(response,signal,limit=MAX_DIRECT_PAGE_BYTES){
  if(!response.body)return new Uint8Array();
  const reader=response.body.getReader(),chunks=[];let bytes=0;
  try{for(;;){signal?.throwIfAborted();const {done,value}=await reader.read();if(done)break;bytes+=value.byteLength;if(bytes>limit)throw new Error('Website page is too large to read safely');chunks.push(value);}signal?.throwIfAborted();const data=new Uint8Array(bytes);let offset=0;for(const chunk of chunks){data.set(chunk,offset);offset+=chunk.byteLength;}return data;}
  catch(cause){await reader.cancel().catch(()=>{});throw cause;}finally{reader.releaseLock();}
}
// A page's bytes become text in the encoding the page was written in. Every page used to be decoded as UTF-8, so a
// page in an older encoding lost each letter outside ASCII: https://vilstrup-smedje.dk/ (windows-1252, 24 Dec 2026)
// reached the readers as "h\uFFFDj kvalitet" for "høj kvalitet", and no name, title or quote with æ, ø, å, ä, ö, ü or ß
// from such a page could match the page word for word. Bytes that are valid UTF-8 stay UTF-8 whatever the page
// declares, so no page that read correctly before changes. Only bytes that are not valid UTF-8 are decoded in the
// encoding named by the Content-Type header, else by the page's own meta tag, else windows-1252.
export function decodePageBytes(bytes,contentType=''){
  try{return new TextDecoder('utf-8',{fatal:true}).decode(bytes);}catch{}
  const head=new TextDecoder('windows-1252').decode(bytes.subarray(0,2048));
  const declared=[String(contentType).match(/charset\s*=\s*["']?([\w.:-]+)/i)?.[1],head.match(/<meta\b[^>]*\bcharset\s*=\s*["']?\s*([\w.:-]+)/i)?.[1]];
  for(const label of declared){
    if(!label||/^utf-?8$/i.test(label))continue;
    try{return new TextDecoder(label).decode(bytes);}catch{}
  }
  return new TextDecoder('windows-1252').decode(bytes);
}
async function boundedPageText(response,signal){return decodePageBytes(await boundedPageBytes(response,signal),response.headers.get('content-type')||'');}
// `longDocument` (a budget or tender paper read for a question): the first pages up to the limits are returned with the
// number of pages read, where every other caller gets an error for a document it could only read in part.
const LONG_DOCUMENT={pages:150,chars:300_000};
async function publicPdfText(response,url,signal,contactDocument,longDocument=false){
  const limit=contactDocument||longDocument?12_000_000:MAX_DIRECT_PAGE_BYTES;
  const declared=Number(response.headers.get('content-length')||0);
  if(declared>limit){await response.body?.cancel().catch(()=>{});throw Error('Website page is too large to read safely');}
  const bytes=await boundedPageBytes(response,signal,limit);if(new TextDecoder().decode(bytes.subarray(0,5))!=='%PDF-')throw Error('Invalid PDF signature');signal?.throwIfAborted();
  const {getDocumentProxy}=await import('unpdf');
  const pdf=await getDocumentProxy(bytes,{isEvalSupported:false,useSystemFonts:true,disableFontFace:true});
  try{
    if(pdf.numPages>40&&!longDocument)throw Error('Public PDF exceeds the 40-page direct extraction limit');const sections=[],lastPage=longDocument?Math.min(pdf.numPages,LONG_DOCUMENT.pages):pdf.numPages;let characters=0,read=0;
    for(let n=1;n<=lastPage;n++){signal?.throwIfAborted();const page=await pdf.getPage(n);try{const content=await page.getTextContent(),text=content.items.map(item=>typeof item.str==='string'?item.str+(item.hasEOL?'\n':' '):'').join('').trim();characters+=text.length;read=n;
      if(longDocument&&characters>LONG_DOCUMENT.chars){read=n-1;break;}
      if(!longDocument&&characters>(contactDocument?1_000_000:MAX_DIRECT_PAGE_CHARS))throw Error('Public PDF exceeds the direct extraction text limit');
      if(text)sections.push('## Page '+n+'\n'+text);}finally{page.cleanup();}}
    signal?.throwIfAborted();if(!sections.length)throw Error('PDF has no readable text');return {success:true,data:{markdown:sections.join('\n\n'),links:[],metadata:{title:new URL(url).pathname.split('/').pop()+(read<pdf.numPages?` (pages 1 to ${read} of ${pdf.numPages} read)`:''),sourceURL:url,url,statusCode:response.status,source:'direct-pdf',totalPages:pdf.numPages,readablePages:sections.length}}};
  }finally{await pdf.loadingTask.destroy();}
}
export async function fetchDirectPublicPage(value,{signal=AbortSignal.timeout(10000),contactDocument=false,longDocument=false,allowRedirect,maxChars=MAX_DIRECT_PAGE_CHARS}={}){
  let current=publicResearchUrl(value);if(!current)throw new Error('A valid public research URL is required');
  for(let redirects=0;redirects<=MAX_DIRECT_REDIRECTS;redirects++){
    signal?.throwIfAborted();
    const response=await fetch(current.href,{method:'GET',headers:{Accept:'text/html,application/xhtml+xml,text/plain;q=0.8,*/*;q=0.1','User-Agent':'LeadIntel/1.0 (+https://leadintel.ccgroup.lv)'},redirect:'manual',signal});
    if(response.status>=300&&response.status<400){
      const location=response.headers.get('location');
      if(allowRedirect&&(!location||redirects===MAX_DIRECT_REDIRECTS))throw Object.assign(Error('Unresolved publisher redirect'),{status:403,publisher:true});
      if(!location)throw new Error(`Website redirect failed (${response.status})`);
      const next=publicResearchUrl(location,current.href);
      if(allowRedirect&&(!next||!allowRedirect(next.href)))throw Object.assign(Error('Publisher redirect outside the approved site'),{status:403,publisher:true});
      if(!next)throw new Error('Website redirected to a non-public URL');
      current=next;continue;
    }
    // The website's own HTTP status: a refusal here is the publisher's, never a research provider key failure.
    if(!response.ok)throw Object.assign(new Error(`Website returned ${response.status}`),{status:response.status,publisher:true});
    const contentType=(response.headers.get('content-type')||'').toLowerCase();
    if(contentType.includes('application/pdf')||/\.pdf$/i.test(current.pathname)&&contentType.includes('application/octet-stream')){
      try{return await publicPdfText(response,current.href,signal,contactDocument&&current.hostname===new URL(value).hostname,longDocument);}
      catch(error){
        signal?.throwIfAborted();
        const kind=/too large to read safely/.test(error.message)?'pdf_size':
          /exceeds .*limit/.test(error.message)?'pdf_limit':
          /Invalid PDF signature|PDF has no readable text/.test(error.message)||/^(InvalidPDF|Password)Exception$/.test(error.name)?'pdf_content':'';
        if(kind)throw Object.assign(error,{failureKind:kind});
        throw error;
      }
    }
    const sitemap=/\/(?:[^/]*sitemap[^/]*)\.xml$/i.test(current.pathname)&&/xml/i.test(contentType);
    if(!sitemap&&contentType&&!contentType.includes('text/html')&&!contentType.includes('application/xhtml+xml')&&!contentType.includes('text/plain'))throw new Error('Website did not return readable text');
    const declared=Number(response.headers.get('content-length')||0);if(declared>MAX_DIRECT_PAGE_BYTES)throw new Error('Website page is too large to read safely');
    const raw=await boundedPageText(response,signal);
    if(allowRedirect&&/<input\b[^>]*?\btype\s*=\s*['"]?password\b/i.test(raw)&&
       /<(?:title|h1)\b[^>]*>\s*(?:log\s*in|sign\s*in|anmelden|logg inn|log ind|logga in|inloggen|kirjaudu)/i.test(raw))
     throw Object.assign(Error('Publisher requires authentication'),{status:403,publisher:true});
    // A document's relative links resolve against its base address when it declares one (<base href>), as in a browser.
    const baseHref=sitemap?'':raw.match(/<base\b[^>]*\bhref\s*=\s*["']([^"']+)["']/i)?.[1]||'',base=baseHref&&publicResearchUrl(decodeHtmlEntities(baseHref),current.href)?.href||current.href;
    const links=[...raw.matchAll(sitemap?/<loc>\s*([^<]+)\s*<\/loc>/gi:/<a\b[^>]*href=["']([^"']+)["']/gi)].map(match=>publicResearchUrl(decodeHtmlEntities(match[1]),base)?.href).filter(Boolean).slice(0,500);
    const text=sitemap?'# Sitemap\n'+links.map(link=>'['+link+']('+link+')').join('\n'):contentType.includes('text/plain')?clean(raw,maxChars):htmlText(raw,base,maxChars);if(!text)throw new Error('No readable website content was returned');
    const title=contentType.includes('text/plain')?'':htmlMeta(raw,'title');const description=contentType.includes('text/plain')?'':htmlMeta(raw,'description');
    return {success:true,data:{markdown:text,links,metadata:{title:sitemap?'Sitemap':title||current.hostname,description,sourceURL:current.href,url:current.href,statusCode:response.status,source:'direct-fallback'}}};
  }
  throw new Error('Website redirected too many times');
}
// A page the browser reader rendered, in the same shape and text form as a page the direct reader fetched, so every
// reader after it (people, contacts, quotes checked word for word) sees one format.
export function renderedHtmlPage(raw,url){
  const current=publicResearchUrl(url);if(!current)throw new Error('A valid public research URL is required');
  if(/<input\b[^>]*?\btype\s*=\s*['"]?password\b/i.test(raw)&&
     /<(?:title|h1)\b[^>]*>\s*(?:log\s*in|sign\s*in|anmelden|logg inn|log ind|logga in|inloggen|kirjaudu)/i.test(raw))
   throw Object.assign(Error('Publisher requires authentication'),{status:403,publisher:true});
  const baseHref=raw.match(/<base\b[^>]*\bhref\s*=\s*["']([^"']+)["']/i)?.[1]||'',base=baseHref&&publicResearchUrl(decodeHtmlEntities(baseHref),current.href)?.href||current.href;
  const links=[...raw.matchAll(/<a\b[^>]*href=["']([^"']+)["']/gi)].map(match=>publicResearchUrl(decodeHtmlEntities(match[1]),base)?.href).filter(Boolean).slice(0,500);
  const text=htmlText(raw,base);if(!text)throw new Error('No readable website content was returned');
  return {success:true,data:{markdown:text,links,metadata:{title:htmlMeta(raw,'title')||current.hostname,description:htmlMeta(raw,'description'),sourceURL:current.href,url:current.href,source:'browser-reader'}}};
}
function retryableFirecrawlStatus(status){return status===402||status===408||status===429||status>=500;}

export function hunterVerificationEnabled(row){
  try{return JSON.parse(row?.metadata_json||'{}')?.additional_verification_enabled===true;}catch{return false;}
}
export async function hunterVerificationPolicy(env,workspaceId){
  const row=await integrationRow(env,workspaceId,'hunter');
  let tregPrimary=false;try{tregPrimary=(await env.DB.prepare('SELECT provider FROM additional_contact_policies WHERE workspace_id=?').bind(workspaceId).first())?.provider==='treg';}catch(error){if(!/no such table/i.test(String(error.message)))throw error;}
  return {enabled:!tregPrimary&&hunterVerificationEnabled(row),configured:Boolean(row)};
}

export async function resolveWorkspaceServiceCredential(env,workspaceId,provider){
  const normalized=normalizeProvider(provider);if(!normalized||!workspaceId)return {provider:normalized,apiKey:'',source:'none',configured:false,row:null};
  try{
    const row=await integrationRow(env,workspaceId,normalized);
    if(row){const apiKey=await decryptRow(env,row);if(apiKey)return {provider:normalized,apiKey,source:'customer',configured:true,row};}
  }catch{}
  return {provider:normalized,apiKey:'',source:'none',configured:false,row:null};
}

export async function apolloCapabilities(env,workspaceId){
  let row=null;try{row=await integrationRow(env,workspaceId,'apollo');}catch{}let metadata={};try{metadata=JSON.parse(row?.metadata_json||'{}');}catch{}
  return {discovery:metadata.discovery_enabled!==false,email:metadata.email_enrichment_enabled===true,phone:metadata.phone_enrichment_enabled===true};
}

export async function requireWorkspaceServiceCredential(env,workspaceId,provider){
  const credential=await resolveWorkspaceServiceCredential(env,workspaceId,provider);
  if(credential.source!=='customer'||!credential.configured||!credential.apiKey)throw Object.assign(new Error(`Connect your own ${PROVIDER_NAMES[provider]||provider} API key in Settings. Shared provider billing is disabled.`),{status:409,code:'CUSTOMER_SERVICE_KEY_REQUIRED'});
  return credential;
}

export async function withWorkspaceServiceCredentials(request,env){
  const runtime=Object.create(env);runtime.APOLLO_API_KEY='';runtime.APOLLO_CREDENTIAL_REVISION='';
  runtime.APOLLO_WEBHOOK_SECRET=apolloWebhookSigningSecret(env);
  runtime.APOLLO_WEBHOOK_SERVER_BOUND=true;
  try{
    const url=new URL(request.url);const workspaceId=clean(url.searchParams.get('workspace_id')||'',120);if(!workspaceId)return runtime;
    const access=await requireMember(request,env,workspaceId);if(access.error)return runtime;
    const apolloCredential=await resolveWorkspaceServiceCredential(env,workspaceId,'apollo');
    if(apolloCredential.source==='customer'&&apolloCredential.apiKey){runtime.APOLLO_API_KEY=apolloCredential.apiKey;runtime.APOLLO_CREDENTIAL_REVISION=apolloCredential.row?.encrypted_api_key||'';}
  }catch{}
  return runtime;
}

async function providerStatus(env,workspaceId,provider,{verify=false,operationId,userId,signal}={}){
  let row=null;try{row=await integrationRow(env,workspaceId,provider);}catch{}
  if(row){
    let metadata={};try{metadata=JSON.parse(row.metadata_json||'{}')||{};}catch{}
    let state='good',label='Connected';
    if(verify){
      const trace=(type,diagnostic={})=>audit(env,{workspaceId,userId,type,provider,metadata:{operation_id:operationId,...diagnostic}});
      await trace('service.provider_check_started');
      try{
        const apiKey=await decryptRow(env,row);metadata={...metadata,...await verifyCredential(provider,apiKey,signal)};
        // A check belongs to the exact encrypted credential it read. Replacing or
        // disconnecting that credential while the provider responds invalidates it.
        const saved=await env.DB.prepare(`UPDATE workspace_service_integrations SET metadata_json=CASE WHEN provider='hunter' THEN json_set(?, '$.additional_verification_enabled', json(CASE WHEN json_extract(metadata_json,'$.additional_verification_enabled')=1 THEN 'true' ELSE 'false' END)) ELSE json_patch(?,CASE WHEN provider='apollo' THEN json_object('discovery_enabled',json(CASE WHEN json_extract(metadata_json,'$.discovery_enabled')=0 THEN 'false' ELSE 'true' END),'email_enrichment_enabled',json(CASE WHEN json_extract(metadata_json,'$.email_enrichment_enabled')=1 THEN 'true' ELSE 'false' END),'phone_enrichment_enabled',json(CASE WHEN json_extract(metadata_json,'$.phone_enrichment_enabled')=1 THEN 'true' ELSE 'false' END)) ELSE json('{}') END) END,verified_at=CURRENT_TIMESTAMP,updated_at=CURRENT_TIMESTAMP
          WHERE workspace_id=? AND provider=? AND encrypted_api_key=?`).bind(JSON.stringify(metadata),JSON.stringify(metadata),workspaceId,provider,row.encrypted_api_key).run();
        if(!saved?.meta?.changes){await trace('service.provider_check_superseded');return providerStatus(env,workspaceId,provider);}
        const balance=verifiedCreditBalance(provider,metadata);if(balance)await recordProviderCredit(env,{workspaceId,provider,kind:balance,source:'customer'});
        await trace('service.provider_check_succeeded');return providerStatus(env,workspaceId,provider);
      }
      catch(cause){
        if((await integrationRow(env,workspaceId,provider))?.encrypted_api_key!==row.encrypted_api_key){await trace('service.provider_check_superseded');return providerStatus(env,workspaceId,provider);}
        await trace('service.provider_check_failed',verificationDiagnostic(provider,cause));
        if(creditFailure(cause?.httpStatus,cause?.message)||/\(402\)/.test(String(cause?.message)))await recordProviderCredit(env,{workspaceId,provider,kind:'failed',source:'customer'});
        state='bad';label='Connection error';metadata={...metadata,error:verificationMessage(provider,cause),...verificationDiagnostic(provider,cause)};
      }
    }
    return {provider,name:PROVIDER_NAMES[provider],configured:true,source:'customer',state,label,key_hint:row.key_hint||'',verified_at:row.verified_at||null,last_used_at:row.last_used_at||null,metadata};
  }
  return {provider,name:PROVIDER_NAMES[provider],configured:false,source:'none',state:'neutral',label:'Not connected',key_hint:'',verified_at:null,last_used_at:null,metadata:{billing:'customer_only'}};
}

function workspaceIdFrom(url){return clean(url.searchParams.get('workspace_id')||'',120);}
async function extractionFallback(env,url,access,workspaceId,credential,status,signal,operationId){
  const direct=await fetchDirectPublicPage(url,{signal:AbortSignal.any([signal,AbortSignal.timeout(10000)])});
  const researchTrace=[{provider:'firecrawl',operation:'extract',status:'failed',results:0,...(status?{httpStatus:status}:{})},{provider:'direct',operation:'extract',status:'succeeded',results:1}];
  await audit(env,{workspaceId,userId:access.user.id,type:'service.firecrawl_scrape',provider:'firecrawl',metadata:{operation_id:operationId,source:direct.data.metadata.source,upstream_source:'customer',upstream_status:status,researchTrace}});
  return {...direct,researchTrace};
}
// The other addresses of the same page: its host with or without "www.", and plain http. A company's site often answers
// at one of them only: the certificate names just the www host, the bare domain has no server, or https was never set
// up. Read on 25 Dec 2026: of 470 public contract winners that do not refuse us, 418 opened at https://<domain>/ and 26
// more at one of these addresses; the paid reader refuses a broken certificate as well.
function otherAddresses(value){
  const url=publicResearchUrl(value);if(!url||url.port)return [];
  const host=url.hostname,www=/^www\./i.test(host)?host.slice(4):host.split('.').length===2?'www.'+host:'',at=(protocol,name)=>{const next=new URL(url.href);next.protocol=protocol;next.hostname=name;return next.href;};
  return [...(www?[at('https:',www)]:[]),...(url.protocol==='https:'?[at('http:',host),...(www?[at('http:',www)]:[])]:[at('https:',host)])];
}
// Whether the page may stand at another address: the server or its certificate failed (Cloudflare 520 to 530), or the
// site's front page was not found, not reached or not answered in time. A page the site showed or refused is final.
function addressFault(url,cause,attempt){
  const status=Number(cause?.status||cause?.httpStatus)||0;
  if(status>=520&&status<=530)return true;
  return new URL(url).pathname==='/'&&(status===404||!status&&!cause?.failureKind&&(attempt.aborted?attempt.reason?.name==='TimeoutError':cause?.name==='TypeError'));
}
const OTHER_ADDRESS_MS=3000,REFUSED=[401,403,429,451];
// Our own reader first, for the pages of the company itself. Measured 25 Dec 2026 on 19 pages of six Danish companies read by
// both: the same people, telephone numbers and email addresses as Firecrawl. On the staff or contact page of 27 sites where
// nobody was found, Firecrawl found people our reader missed at two, both built by script, and missed 66 people it had at two.
// So a page on which `enough` finds too little is opened once more by a reader that runs scripts: our own browser, then
// Firecrawl. When that finds no more, or fails, the first reading stands.
export async function readCompanyPage(env,workspaceId,url,{enough=()=>true,free=false,...options}={}){
  // `free` (the fast management scan of Step 2): one direct reading, and for the second look only our own browser, never a
  // paid reader and never a site that refused the first reading (that one throws here and is not asked again).
  const started=Date.now(),first=free?{researchTrace:[],...await fetchDirectPublicPage(url,{signal:options.signal})}:await readPublicBuyerPage(env,workspaceId,url,options);
  if(free&&!browserReaderConfigured(env,options.purpose))return first;
  const readable=!free||String(first.data?.markdown||'').trim().length>=40;
  if(first.data?.metadata?.source!=='direct-fallback'||pdfAddress(url)||options.contactDocument||readable&&enough(first.data))return first;
  const totalTimeoutMs=(Number(options.totalTimeoutMs)||25000)-(Date.now()-started);if(totalTimeoutMs<MIN_SECOND_READ_MS)return first;
  let researchTrace=first.researchTrace.filter(entry=>entry.status!=='skipped');
  try{
    const second=await readPublicBuyerPage(env,workspaceId,url,{...options,...(free?{skipFirecrawl:true}:{}),totalTimeoutMs,scriptedOnly:true});
    researchTrace=[...researchTrace,...second.researchTrace];
    return {...(enough(second.data)?second:first),researchTrace};
  }catch(error){
    if(options.signal?.aborted)throw error;
    return {...first,researchTrace:[...researchTrace,...(error.researchTrace||[])]};
  }
}
const MIN_SECOND_READ_MS=4000;
// LinkedIn is known only from what a search provider prints about a profile. Our own readers never open it.
const searchOnlySite=value=>{try{return /(?:^|\.)linkedin\.com$/i.test(new URL(value).hostname);}catch{return false;}};
export async function readPublicBuyerPage(env,workspaceId,url,{signal=new AbortController().signal,totalTimeoutMs=25000,directTimeoutMs=10000,firecrawlTimeoutMs=20000,slowSite=false,purpose='buyer_research',preferFirecrawl=false,contactDocument=false,longDocument=false,scriptedOnly=false,meter,respectPublisherRefusal=false,stopOnRefusal=respectPublisherRefusal,directPublisher,skipFirecrawl=false,traceUsage=respectPublisherRefusal}={}){
  if(!publicResearchUrl(url))throw Object.assign(new Error('A valid public research URL is required'),{status:400});
  const totalBudget=Math.max(100,Math.min(55000,Math.floor(Number(totalTimeoutMs)||25000))),deadline=Date.now()+totalBudget;
  const pageSignal=AbortSignal.any([signal,AbortSignal.timeout(totalBudget)]),remaining=()=>Math.max(0,deadline-Date.now());
  // Time held back from Firecrawl for the Scrapling fallback after it: a third of the page's time (it was 60 %, which
  // left Firecrawl 4-7 of 18 seconds; it was cut off and still charged, while the fallback answers in a few seconds).
  // The fallback returns a PDF's bytes, not its text, so for an address that names a PDF it is not asked and nothing is held back.
  const searchOnly=searchOnlySite(url),hasScrapling=scraplingConfigured(env)&&!scriptedOnly&&!searchOnly,fallback=hasScrapling&&!pdfAddress(url),reserve=fallback?Math.min(6000,Math.floor(totalBudget/3)):0;
  // The first page read of a piece of research starts the sleeping fallback service; nothing waits for it.
  wakeScrapling(env);
  const researchTrace=[],unused=provider=>researchTrace.push({provider,operation:'extract',status:'skipped',results:0,reason:'Earlier extractor succeeded'});
  const check=()=>{if(pageSignal.aborted||remaining()<=0){const timedOut=pageSignal.reason?.name==='TimeoutError'||remaining()<=0;throw Object.assign(new Error(timedOut?'Public extraction deadline exceeded':'Public extraction canceled'),{status:timedOut?504:499,researchTrace});}};
  const challenged=page=>scoutRestrictedText(page?.markdown||page?.content)||scoutRestrictedText(page?.metadata?.title);
  const valid=page=>{const text=String(page?.markdown||page?.content||'').trim();return text.length>=40&&!((respectPublisherRefusal?challenged(page):/just a moment|access denied|verify you are human|cloudflare ray id/i.test(text)&&text.length<1600));};
  const blocked=()=>Object.assign(new Error('Blocked or empty page'),{failureKind:'blocked_content',code:'PUBLIC_EXTRACTION_BLOCKED_CONTENT'});
  const attemptSignal=ms=>AbortSignal.any([pageSignal,AbortSignal.timeout(Math.max(1,Math.floor(ms)))]);
  const failed=(provider,cause,started,timeoutMs,attempt)=>{
    const kind=attempt.aborted?(attempt.reason?.name==='TimeoutError'?'timeout':'cancelled'):cause.failureKind||((cause.httpStatus||cause.status)?'http':'network');
    const httpStatus=Number(cause.httpStatus||cause.status)||0;
    researchTrace.push({provider,operation:'extract',status:'failed',results:0,failureKind:kind,code:cause.code||`PUBLIC_EXTRACTION_${kind.toUpperCase()}`,reason:kind==='timeout'?'Extraction deadline exceeded':kind==='cancelled'?'Extraction canceled':kind==='authentication'?`${provider==='scrapling'?'Scrapling':'Firecrawl'} service authentication failed`:kind==='blocked_content'?'Blocked or unreadable page':httpStatus?`Extractor returned HTTP ${httpStatus}`:'Extractor request failed',...(httpStatus?{httpStatus}:{}),elapsedMs:Math.max(0,Date.now()-started),timeoutMs});
  };
  check();
  let budget,attempt,started;
  const direct=async()=>{
    budget=Math.max(1,Math.min(Number(directTimeoutMs)||10000,10000,remaining(),hasScrapling&&!contactDocument&&!longDocument?totalBudget*.2:totalBudget));attempt=attemptSignal(budget);started=Date.now();
    try{
      const result=await fetchDirectPublicPage(url,{signal:attempt,contactDocument,longDocument,allowRedirect:directPublisher});check();
      if(respectPublisherRefusal&&challenged(result.data))throw Object.assign(blocked(),{status:403,publisher:true});
      if(!valid(result.data))throw blocked();
      researchTrace.push({provider:'direct',operation:'extract',status:'succeeded',results:1});
      if(!preferFirecrawl)unused('firecrawl');unused('scrapling');return {...result,researchTrace};
    }catch(cause){failed('direct',cause,started,budget,attempt);
     // `stopOnRefusal` alone keeps the ordinary reading order and only ends the read when the site itself said no.
     const refusal=status=>Object.assign(new Error('Publisher refused direct access'),{code:'SCOUT_SOURCE_REFUSED',status,researchTrace});
     if(stopOnRefusal&&REFUSED.includes(cause?.status))throw refusal(cause.status);
     check();
     const others=addressFault(url,cause,attempt)?otherAddresses(url):[];if(!others.length)return;
     // Asked together, and the first page that opens ends the wait: at the others the server may never answer. A refusal
     // at any of them is the site's answer, also for the rest.
     const other=attemptSignal(Math.min(OTHER_ADDRESS_MS,budget,remaining())),answers=[];
     const good=answer=>answer.result&&valid(answer.result.data);
     await new Promise(done=>{let open=others.length;for(const address of others)fetchDirectPublicPage(address,{signal:other,contactDocument,allowRedirect:directPublisher}).then(result=>({address,result}),error=>({address,error})).then(answer=>{answers.push(answer);if(!--open||good(answer))done();});});
     check();
     const refused=answers.map(answer=>respectPublisherRefusal&&answer.result&&challenged(answer.result.data)?403:Number(answer.error?.status)||0).find(status=>REFUSED.includes(status));
     if(refused&&stopOnRefusal){researchTrace.push({provider:'direct',operation:'extract',status:'failed',results:0,failureKind:'http',code:'PUBLIC_EXTRACTION_HTTP',reason:'Refused at the other address of the page',httpStatus:refused});throw refusal(refused);}
     const found=refused?null:answers.find(good);if(!found)return;
     researchTrace.push({provider:'direct',operation:'extract',status:'succeeded',results:1,address:found.address});
     if(!preferFirecrawl)unused('firecrawl');unused('scrapling');return {...found.result,researchTrace};}
  };
  // LeadIntel's own browser, for a page no other reader has opened so far (typically one built by script). It is not
  // asked after any reader got a 4xx from the site: a site that refuses us is never sent to another reader. Its time
  // is capped per day inside the plan's included browser time (browser-reader.js); when that is used, it is skipped.
  const browser=async()=>{
    if(browserReaderConfigured(env,purpose)&&!searchOnly&&!pdfAddress(url)&&!contactDocument&&
       !researchTrace.some(e=>e.provider!=='firecrawl'&&e.httpStatus>=400&&e.httpStatus<500)){
      budget=Math.max(1,Math.min(15000,scriptedOnly?remaining()/2:remaining()-reserve));attempt=attemptSignal(budget);started=Date.now();
      try{
        const rendered=await fetchWithBrowser(env,url,{signal:attempt,timeoutMs:budget});check();attempt.throwIfAborted();
        const result=renderedHtmlPage(rendered.html,rendered.url);
        if(challenged(result.data)||!valid(result.data)||directPublisher&&!directPublisher(rendered.url))throw blocked();
        researchTrace.push({provider:'browser',operation:'extract',status:'succeeded',results:1,browserMs:rendered.browserMs});
        return {...result,researchTrace};
      }catch(cause){
        if(cause?.failureKind==='allowance'||cause?.code==='BROWSER_READER_NO_TIME')researchTrace.push({provider:'browser',operation:'extract',status:'skipped',results:0,reason:cause.message});
        else{failed('browser',cause,started,budget,attempt);if(cause?.detail&&!attempt.aborted)researchTrace.at(-1).reason=`Browser service answered ${cause.detail}`;}
        check();
      }
    }
  };
  if(!preferFirecrawl&&!scriptedOnly&&!searchOnly){const result=await direct();if(result)return result;}
  // The cheap reader gets one bounded opportunity after a direct miss.
  // Never send a declined publisher to another reader or revisit it after Firecrawl.
  const early=env.SCOUT_DISCOVERY_V2==='on'&&respectPublisherRefusal&&fallback&&!directPublisher&&!preferFirecrawl;
  if(early&&!researchTrace.some(e=>e.httpStatus>=400&&e.httpStatus<500)){
    check();budget=Math.max(1,Math.min(reserve,remaining()));attempt=attemptSignal(budget);started=Date.now();
    try{
      const result=await fetchWithScrapling(env,url,{signal:attempt,timeoutMs:budget});
      check();attempt.throwIfAborted();
      if(challenged(result.data)||!scoutPublicCapture(result.data,url,{recovery:true}))
        throw Object.assign(blocked(),{status:403,publisher:true});
      researchTrace.push({provider:'scrapling',operation:'extract',status:'succeeded',results:1});
      unused('firecrawl');return {...result,researchTrace};
    }catch(cause){
      failed('scrapling',cause,started,budget,attempt);check();
      if(cause.status===403||cause.failureKind==='blocked_content')
        throw Object.assign(Error('Publisher content refused'),{code:'SCOUT_SOURCE_REFUSED',status:403,publisher:true,researchTrace});
    }
  }
  // A company's own page in a Scout buyer search: our browser may open it for a second look, no other reader.
  if(scriptedOnly){const result=await browser();if(result)return result;}
  if(directPublisher)throw Object.assign(Error('No readable first-party evidence'),{code:'SCOUT_NO_PAGE',researchTrace});
  let credential;
  if(skipFirecrawl)researchTrace.push({provider:'firecrawl',operation:'extract',status:'skipped',results:0,reason:'Firecrawl could not be used for this check'});
  else try{credential=await requireWorkspaceServiceCredential(env,workspaceId,'firecrawl');}catch{researchTrace.push({provider:'firecrawl',operation:'extract',status:'skipped',results:0,reason:'Workspace Firecrawl credential unavailable'});}
  if(credential){
    let sent=false,reportedCredits=null;
    check();budget=Math.max(1,Math.min(Number(firecrawlTimeoutMs)||20000,slowSite?30000:20000,remaining()-(early?0:reserve)));attempt=attemptSignal(budget);started=Date.now();
    try{
      const response=await requestFirecrawl(env,workspaceId,'scrape',{credential,payload:{url,formats:['markdown','links'],onlyMainContent:false,waitFor:2000,maxAge:0},signal:attempt,purpose,meter,beforeDispatch:()=>{sent=true;}});
      const payload=await response.json(),data=payload.data||payload;reportedCredits=reportedFirecrawlCredits(payload);check();attempt.throwIfAborted();if(!response.ok)throw Object.assign(new Error('Extractor HTTP failure'),{httpStatus:response.status,failureKind:[401,403].includes(response.status)?'authentication':'http'});if(payload.success===false||!valid(data))throw blocked();
      researchTrace.push({provider:'firecrawl',operation:'extract',status:'succeeded',results:1,...(traceUsage?{sent,reportedCredits}:{})});if(preferFirecrawl)unused('direct');if(!early)unused('scrapling');
      if(credential.source==='customer')await env.DB.prepare("UPDATE workspace_service_integrations SET last_used_at=CURRENT_TIMESTAMP WHERE workspace_id=? AND provider='firecrawl'").bind(workspaceId).run();
      return {success:true,data:{...data,metadata:{...data.metadata,source:'firecrawl'}},researchTrace};
    }catch(cause){if(cause?.code==='CREDIT_LIMIT')throw cause;failed('firecrawl',cause,started,budget,attempt);if(traceUsage)Object.assign(researchTrace.at(-1),{sent,reportedCredits});check();}
  }
  check();
  if(!scriptedOnly){const result=await browser();if(result)return result;}
  if(preferFirecrawl&&!scriptedOnly&&!searchOnly){const result=await direct();if(result)return result;}
  if(fallback&&!early){budget=Math.max(1,Math.min(35000,remaining()));attempt=attemptSignal(budget);started=Date.now();try{const result=await fetchWithScrapling(env,url,{signal:attempt,timeoutMs:budget});check();if(!valid(result.data))throw blocked();researchTrace.push({provider:'scrapling',operation:'extract',status:'succeeded',results:1});return {...result,researchTrace};}catch(cause){failed('scrapling',cause,started,budget,attempt);check();}}
  else if(!early)researchTrace.push({provider:'scrapling',operation:'extract',status:'skipped',results:0,reason:hasScrapling?'Fallback does not read PDF documents':'Fallback not configured'});
  throw Object.assign(new Error('Public source extraction unavailable'),{status:502,researchTrace});
}
async function forwardFirecrawl(request,env,cors,workspaceId,kind,operationId){
  const access=await requireMember(request,env,workspaceId,['owner','researcher','sales']);if(access.error)return error(access.error,access.status,cors);
  const body=await request.json().catch(()=>null);if(!body||typeof body!=='object')return error('Firecrawl request payload is required',400,cors);
  let payload={},researchUrl=null;
  if(kind==='scrape'){
    researchUrl=publicResearchUrl(body.url);if(!researchUrl)return error('A valid public research URL is required',400,cors);
    payload={url:researchUrl.href,formats:Array.isArray(body.formats)&&body.formats.includes('links')?['markdown','links']:['markdown'],onlyMainContent:body.onlyMainContent!==false,timeout:Math.max(5000,Math.min(60000,Number(body.timeout)||30000))};
  }else{
    const rawQuery=String(body.query||'').trim();if(!rawQuery||rawQuery.length>600)return error('Firecrawl search query is invalid',400,cors);const query=clean(rawQuery,600);
    const limit=Math.max(1,Math.min(10,Math.floor(Number(body.limit)||4)));
    const wantsMarkdown=Array.isArray(body.scrapeOptions?.formats)&&body.scrapeOptions.formats.includes('markdown');
    const location=typeof body.location==='string'?clean(body.location,100):'';
    const country=typeof body.country==='string'&&/^[a-z]{2}$/i.test(body.country)?body.country.toUpperCase():'';
    payload={query,limit,...(location?{location}:{}),...(country?{country}:{}),...(wantsMarkdown?{scrapeOptions:{formats:['markdown']}}:{})};
  }
  if(body.websiteScan===true){
    try{await allowFullResearch(env,workspaceId);}
    catch(cause){
      if(cause.code!=='FULL_RESEARCH_DISABLED')throw cause;
      if(kind!=='scrape')return error(cause.message,403,cors,cause.code);
      try{return json(await fetchDirectPublicPage(researchUrl.href,{signal:providerSignal(request,10000)}),200,cors);}
      catch{return error('Direct reading failed. Metered extraction is disabled in Search strategy.',422,cors);}
    }
  }
  // A trade show's exhibitor list, read directly and free. The caller asks the ordinary route when this finds no list.
  if(kind==='scrape'&&body.exhibitorList===true){
    const signal=providerSignal(request,15000);
    try{const page=await fetchDirectPublicPage(researchUrl.href,{signal,maxChars:MAX_EXHIBITOR_LIST_CHARS});await audit(env,{workspaceId,userId:access.user.id,type:'service.public_page',provider:'public_web',metadata:{operation_id:operationId,source:'exhibitor-list'}});return json(page,200,cors);}
    catch(cause){if(request.signal.aborted)return cancelledResponse(request.signal,cors);return json({error:'The exhibitor list could not be read directly',code:'EXHIBITOR_LIST_UNREADABLE',publisher_status:Number(cause?.status)||0},422,cors);}
  }
  if(kind==='scrape'&&body.publicFirst===true){
    if(request.signal.aborted)return cancelledResponse(request.signal,cors);
    try{const extracted=await readPublicBuyerPage(env,workspaceId,researchUrl.href,{signal:providerSignal(request,55000),purpose:body.websiteScan===true?'website_scan':'interactive_research',stopOnRefusal:body.websiteScan===true});await audit(env,{workspaceId,userId:access.user.id,type:'service.public_page',provider:'public_web',metadata:{operation_id:operationId,source:extracted.data.metadata?.source,researchTrace:extracted.researchTrace}});return json(extracted,200,cors);}
    catch(cause){await audit(env,{workspaceId,userId:access.user.id,type:'service.public_page',provider:'public_web',metadata:{operation_id:operationId,status:'failed',researchTrace:cause.researchTrace||[]}});return json({error:cause.message,code:'PUBLIC_EXTRACTION_UNAVAILABLE',researchTrace:cause.researchTrace||[]},cause.status||502,cors);}
  }
  // Step 2 looks up the website of a company named in a directory. Without Firecrawl (no plan, no credits, a refused key)
  // the workspace's Perplexity connection answers that search; the caller checks every address against the company.
  const backupSearch=async()=>{
    if(kind!=='search'||body.websiteScan!==true||request.signal.aborted)return null;
    try{
      const perplexity=await requireWorkspaceServiceCredential(env,workspaceId,'perplexity');
      const answer=await requestPerplexitySearch(env,workspaceId,{credential:perplexity,query:payload.query,maxResults:payload.limit,country:payload.country,signal:providerSignal(request,12000),purpose:'website_contacts'});
      const found=await answer.json();if(!answer.ok||!Array.isArray(found?.results))return null;
      const current=await requireMember(request,env,workspaceId,['owner','researcher','sales']);if(current.error)return error(current.error,current.status,cors);
      const data=found.results.map(row=>({url:row.url,title:row.title||'',description:String(row.snippet||'').slice(0,300)}));
      return json({success:true,data,researchTrace:[{provider:'perplexity',operation:'search',status:'succeeded',results:data.length}]},200,cors);
    }catch{return null;}
  };
  let credential;try{credential=await requireWorkspaceServiceCredential(env,workspaceId,'firecrawl');}catch(cause){return await backupSearch()||error(cause.message,cause.status,cors,cause.code);}
  const signal=providerSignal(request,kind==='scrape'?Math.min(65000,payload.timeout+5000):30000);
  if(signal.aborted)return cancelledResponse(signal,cors);
  const protectedResult=async value=>{
    if(signal.aborted)return cancelledResponse(signal,cors);
    const current=await requireMember(request,env,workspaceId,['owner','researcher','sales']);
    return current.error?error(current.error,current.status,cors):json(value,200,cors);
  };
  // Workspace gate (firecrawl-rate-gate.js): Firecrawl limits are per team per minute, the browser fans out from many
  // places and tabs, so the Worker paces every customer-key request and WAITS for the next slot while the request's
  // own deadline allows. Only when the slot is further away than the deadline does the caller get a 429 that names
  // the plan limit — a 429 from this gate never reached Firecrawl and never cost a credit.
  const waitBudgetMs=kind==='scrape'?Math.max(0,Math.min(65000,payload.timeout+5000)-15000):20000;
  let response;try{response=await requestFirecrawl(env,workspaceId,kind,{credential,payload,signal,waitBudgetMs,purpose:'interactive_research'});}catch(cause){
    if(signal.aborted)return cancelledResponse(signal,cors);
    if(kind==='scrape'&&researchUrl){
      try{const direct=await extractionFallback(env,researchUrl.href,access,workspaceId,credential,0,signal,operationId);return protectedResult(direct);}catch{if(signal.aborted)return cancelledResponse(signal,cors);}
    }
    return await backupSearch()||error(`Firecrawl ${kind} is temporarily unavailable`,502,cors);
  }
  const upstream=await response.json().catch(()=>({}));
  if(signal.aborted)return cancelledResponse(signal,cors);
  const current=await requireMember(request,env,workspaceId,['owner','researcher','sales']);if(current.error)return error(current.error,current.status,cors);
  if(response.status===429&&upstream.code==='FIRECRAWL_RATE_LIMIT')return json(upstream,429,{...cors,'Retry-After':String(upstream.retry_after||1)});
  if(!response.ok||upstream?.success===false){
    const status=response.ok?502:response.status;
    if(creditFailure(status,upstream?.error||upstream?.message))await recordProviderCredit(env,{workspaceId,userId:access.user.id,provider:'firecrawl',kind:'failed',source:credential.source});
    let upstreamRetryAfterMs=0;if(response.status===429){upstreamRetryAfterMs=parseRetryAfterMs(response,upstream);await recordFirecrawlRateLimit(env,workspaceId,kind,upstreamRetryAfterMs);}
    const canFallback=kind==='scrape'&&researchUrl&&retryableFirecrawlStatus(status);
    if(canFallback){
      try{const direct=await extractionFallback(env,researchUrl.href,access,workspaceId,credential,status,signal,operationId);return protectedResult(direct);}catch{if(signal.aborted)return cancelledResponse(signal,cors);}
    }
    const backup=response.status===429?null:await backupSearch();if(backup)return backup;
    if(response.status===429){const seconds=Math.max(1,Math.ceil(upstreamRetryAfterMs/1000));return json({error:`Firecrawl rate limit reached on your plan (429). The next ${kind} can start in ${seconds} s.`,code:'FIRECRAWL_UPSTREAM_RATE_LIMIT',retry_after:seconds,kind},429,{...cors,'Retry-After':String(seconds)});}
    return error(`Firecrawl ${kind} failed (${status})`,status>=400&&status<600?status:502,cors);
  }
  await recordProviderCredit(env,{workspaceId,userId:access.user.id,provider:'firecrawl',kind:'recovered',source:credential.source});
  if(credential.source==='customer')await env.DB.prepare(`UPDATE workspace_service_integrations SET last_used_at=CURRENT_TIMESTAMP,updated_at=CURRENT_TIMESTAMP WHERE workspace_id=? AND provider='firecrawl'`).bind(workspaceId).run();
  const rows=Array.isArray(upstream?.data?.web)?upstream.data.web:Array.isArray(upstream?.data)?upstream.data:[];
  const researchTrace=[{provider:'firecrawl',operation:kind==='search'?'search':'extract',status:'succeeded',results:kind==='search'?rows.length:String(upstream?.data?.markdown||upstream?.data?.content||'').trim()?1:0}];
  await audit(env,{workspaceId,userId:access.user.id,type:`service.firecrawl_${kind}`,provider:'firecrawl',metadata:{operation_id:operationId,source:credential.source,researchTrace}});
  if(kind==='search'&&credential.source==='customer'&&Array.isArray(upstream?.data?.web))return protectedResult({...upstream,data:upstream.data.web,researchTrace});
  if(kind==='scrape'&&upstream.data&&typeof upstream.data==='object')return protectedResult({...upstream,data:{...upstream.data,metadata:{...upstream.data.metadata,source:'firecrawl'}},researchTrace});
  return protectedResult({...upstream,researchTrace});
}

function normalizeApolloPeopleSearch(body){
  const domains=Array.isArray(body?.q_organization_domains_list)?body.q_organization_domains_list:(body?.domain?[body.domain]:[]);
  if(domains.length!==1||typeof domains[0]!=='string')return {error:'Buyer search requires one verified company domain'};
  const domain=normalizeApolloDomain(domains[0]);
  if(!domain||!DNS_DOMAIN.test(domain)||/^\d+(?:\.\d+){3}$/.test(domain))return {error:'Buyer search requires one verified company domain'};
  const rawTitles=body?.person_titles??(body?.role?[body.role]:[]);
  if(!Array.isArray(rawTitles)||rawTitles.some(value=>typeof value!=='string'))return {error:'Buyer roles must be a list of text values'};
  const seen=new Set();const titles=[];
  for(const raw of rawTitles){const title=clean(raw,120);const key=title.toLowerCase();if(!title||seen.has(key))continue;seen.add(key);titles.push(title);if(titles.length===10)break;}
  const broad=body.discovery_scope==='company',keywords=clean(body.q_keywords,180),fallback=broad&&body.companyNameFallback===true&&keywords&&keywords===clean(body.company_name,180);
  const purchasing=broad&&body.purchasingOnly===true&&titles.length>0;
  const page=broad&&Number.isInteger(body.page)&&body.page>=1&&body.page<=4?body.page:1;
  return {payload:{...(fallback?{q_keywords:keywords}:{q_organization_domains_list:[domain]}),person_titles:broad&&!purchasing?[]:titles,include_similar_titles:true,person_seniorities:broad?[]:[...APOLLO_PEOPLE_SENIORITIES],page,per_page:broad?25:10},domain,roleCount:broad&&!purchasing?0:titles.length};
}

function publicApolloBuyer(person={}){
  const name=clean(person.name||[person.first_name,person.last_name].filter(Boolean).join(' '),180);
  return {
    id:clean(person.id||person.person_id,180),name,...(person.last_name_obfuscated?{last_name_obfuscated:clean(person.last_name_obfuscated,60)}:{}),title:clean(person.title,180),seniority:clean(person.seniority,80),
    organization_name:clean(person.organization?.name||person.organization_name,180),
    city:clean(person.city,120),country:clean(person.country,120),
    linkedin_url:clean(person.linkedin_url||person.linkedin_profile_url||person.linkedin,1000)
  };
}

function apolloFailure(message,status,code,executed=false,httpStatus=null){return Object.assign(Error(message),{status,code,executed,httpStatus});}
// Shared identity-only adapter. HTTP and background callers supply their live
// authenticated authority guard; paid match/reveal endpoints are never called.
export async function searchWorkspaceApolloPeople(env,workspaceId,body,{userId,signal,guard,beforeDispatch=async()=>{}}={}){
  if(!userId||typeof guard!=='function')throw apolloFailure('Apollo workspace authorization is required',403,'SERVICE_APOLLO_AUTHORIZATION_REQUIRED');
  await guard();
  const normalized=normalizeApolloPeopleSearch(body);if(normalized.error)throw apolloFailure(normalized.error,400,'SERVICE_APOLLO_DOMAIN_INVALID');
  if(!(await apolloCapabilities(env,workspaceId)).discovery)throw apolloFailure('Apollo people discovery is disabled in Settings',409,'SERVICE_APOLLO_DISCOVERY_DISABLED');
  const credential=await resolveWorkspaceServiceCredential(env,workspaceId,'apollo');
  if(!credential.configured||!credential.apiKey)throw apolloFailure('Apollo is not connected for this workspace. Connect it in Settings.',409,'SERVICE_APOLLO_NOT_CONFIGURED');
  await beforeDispatch();await guard();let response;
  try{response=await fetch(APOLLO_PEOPLE_SEARCH_URL,{method:'POST',headers:{'Content-Type':'application/json','Cache-Control':'no-cache','Accept':'application/json','X-Api-Key':credential.apiKey},body:JSON.stringify(normalized.payload),signal:signal?AbortSignal.any([signal,AbortSignal.timeout(12000)]):AbortSignal.timeout(12000)});}
  catch{throw apolloFailure('Apollo buyer search is temporarily unavailable. Try again.',502,'SERVICE_APOLLO_UNAVAILABLE',true);}
  const upstream=await response.json().catch(()=>({}));await guard();
  if(!response.ok){
    if(creditFailure(response.status,JSON.stringify(upstream).slice(0,800)))await recordProviderCredit(env,{workspaceId,userId,provider:'apollo',kind:'failed',source:credential.source});
    if(response.status===401||response.status===403)throw apolloFailure('Apollo rejected this key or API access. Verify the Apollo connection in Settings.',502,'SERVICE_APOLLO_AUTH_FAILED',true,response.status);
    if(response.status===429)throw apolloFailure('Apollo request limit reached. Check the Apollo account and try again later.',429,'SERVICE_APOLLO_RATE_LIMIT',true,response.status);
    throw apolloFailure(`Apollo buyer search failed (${response.status})`,502,'SERVICE_APOLLO_UPSTREAM_FAILED',true,response.status);
  }
  await recordProviderCredit(env,{workspaceId,userId,provider:'apollo',kind:'recovered',source:credential.source});
  const rawPeople=Array.isArray(upstream?.people)?upstream.people:Array.isArray(upstream?.contacts)?upstream.contacts:Array.isArray(upstream?.data?.people)?upstream.data.people:[];
  const people=rawPeople.slice(0,normalized.payload.per_page).map(publicApolloBuyer).filter(person=>person.name||person.title);
  if(credential.source==='customer')await env.DB.prepare(`UPDATE workspace_service_integrations SET last_used_at=CURRENT_TIMESTAMP,updated_at=CURRENT_TIMESTAMP WHERE workspace_id=? AND provider='apollo'`).bind(workspaceId).run();
  await audit(env,{workspaceId,userId,type:'service.apollo_people_search',provider:'apollo',metadata:{source:credential.source,domain:normalized.domain,role_count:normalized.roleCount,result_count:people.length}});
  return {people};
}

async function forwardApolloPeopleSearch(request,env,cors,workspaceId){
  const access=await requireMember(request,env,workspaceId,['owner','researcher','sales']);if(access.error)return error(access.error,access.status,cors);
  const body=await request.json().catch(()=>null);if(!body||typeof body!=='object'||Array.isArray(body))return error('Apollo buyer-search payload is required',400,cors,'SERVICE_APOLLO_PAYLOAD_REQUIRED');
  const guard=async()=>{const current=await requireMember(request,env,workspaceId,['owner','researcher','sales']);if(current.error)throw apolloFailure(current.error,current.status,'SERVICE_APOLLO_AUTHORIZATION_CHANGED');};
  try{return json(await searchWorkspaceApolloPeople(env,workspaceId,body,{userId:access.user.id,signal:request.signal,guard}),200,cors);}
  catch(cause){return error(cause.message,cause.status||502,cors,cause.code||'SERVICE_APOLLO_UNAVAILABLE');}
}

export async function handleServiceIntegrationRoute(request,env,cors={}){
  const url=new URL(request.url);const path=url.pathname;
  const known=path.startsWith('/api/integrations/services/');if(!known)return null;
  const requestedOperation=request.headers.get('X-LeadIntel-Operation-Id')||'';
  const operationId=/^[A-Za-z0-9._:-]{8,80}$/.test(requestedOperation)?requestedOperation:uuid();
  cors={...cors,'X-LeadIntel-Operation-Id':operationId};
  const workspaceId=workspaceIdFrom(url);if(!workspaceId)return error('workspace_id is required',400,cors);

  if(path==='/api/integrations/services/contact-policy'&&request.method==='GET'){
    const access=await requireMember(request,env,workspaceId);if(access.error)return error(access.error,access.status,cors);
    return json({confirmationLevel:await loadConfirmationLevel(env,workspaceId),apollo:await apolloCapabilities(env,workspaceId)},200,cors);
  }

  if(path==='/api/integrations/services/status'&&request.method==='GET'){
    const access=await requireMember(request,env,workspaceId);if(access.error)return error(access.error,access.status,cors);
    const verify=url.searchParams.get('verify')==='1';
    const providers=await Promise.all(PROVIDERS.map(async provider=>{
      const state=await providerStatus(env,workspaceId,provider,{verify,operationId,userId:access.user.id,signal:request.signal});
      state.credit_issue=state.source==='customer'?await providerCreditIssue(env,workspaceId,provider):null;
      if(state.source==='customer'&&verifiedCreditBalance(provider,state.metadata)==='failed')state.credit_issue={code:'credits_exhausted',source:'customer'};
      if(state.credit_issue?.source===state.source){state.state='bad';state.label='Credits exhausted';}
      return state;
    }));
    return json({role:access.member.role,providers,checked_at:new Date().toISOString()},200,cors);
  }

  if(path==='/api/integrations/services/apollo/settings'&&request.method==='PUT'){
    const access=await requireMember(request,env,workspaceId,['owner']);if(access.error)return error(access.error,access.status,cors);
    const body=await request.json().catch(()=>null);
    if(!body||['discovery','email','phone'].some(key=>typeof body[key]!=='boolean')||!Number.isInteger(body.daily_limit)||body.daily_limit<0||body.daily_limit>1000||!Number.isInteger(body.monthly_limit)||body.monthly_limit<0||body.monthly_limit>10000)return error('Choose Apollo capabilities and valid daily/monthly credit limits',400,cors);
    const row=await integrationRow(env,workspaceId,'apollo');if(!row)return error('Connect your Apollo account before enabling credit-consuming enrichment',409,cors);
    await env.DB.batch([env.DB.prepare("UPDATE workspace_service_integrations SET metadata_json=json_set(metadata_json,'$.discovery_enabled',json(?),'$.email_enrichment_enabled',json(?),'$.phone_enrichment_enabled',json(?)),updated_at=CURRENT_TIMESTAMP WHERE workspace_id=? AND provider='apollo'").bind(JSON.stringify(body.discovery),JSON.stringify(body.email),JSON.stringify(body.phone),workspaceId),
      env.DB.prepare('INSERT INTO enrichment_policies(workspace_id,daily_credit_limit,monthly_credit_limit) VALUES(?,?,?) ON CONFLICT(workspace_id) DO UPDATE SET daily_credit_limit=excluded.daily_credit_limit,monthly_credit_limit=excluded.monthly_credit_limit').bind(workspaceId,body.daily_limit,body.monthly_limit)]);
    await audit(env,{workspaceId,userId:access.user.id,type:'service.apollo_policy_changed',provider:'apollo',metadata:{discovery:body.discovery,email:body.email,phone:body.phone,daily_limit:body.daily_limit,monthly_limit:body.monthly_limit}});
    return json({saved:true,capabilities:body},200,cors);
  }

  if(path==='/api/integrations/services/hunter/settings' &&request.method==='PUT'){
    const access=await requireMember(request,env,workspaceId,['owner']);if(access.error)return error(access.error,access.status,cors);
    const body=await request.json().catch(()=>null);if(typeof body?.enabled!=='boolean')return error('An enabled boolean is required',400,cors);
    const row=await integrationRow(env,workspaceId,'hunter');if(!row)return error('Connect your Hunter key before enabling additional verification',409,cors);
    let metadata={};try{metadata=JSON.parse(row.metadata_json||'{}');}catch{}
    metadata.additional_verification_enabled=body.enabled;
    await env.DB.prepare("UPDATE workspace_service_integrations SET metadata_json=json_set(metadata_json, '$.additional_verification_enabled', json(?)),updated_at=CURRENT_TIMESTAMP WHERE workspace_id=? AND provider='hunter'").bind(JSON.stringify(body.enabled),workspaceId).run();
    await audit(env,{workspaceId,userId:access.user.id,type:'service.hunter_policy_changed',provider:'hunter',metadata:{enabled:body.enabled}});
    return json({saved:true,enabled:body.enabled},200,cors);
  }

  if(path==='/api/integrations/services/provider'&&request.method==='PUT'){
    const access=await requireMember(request,env,workspaceId,['owner']);if(access.error)return error(access.error,access.status,cors);
    if(!encryptionConfigured(env))return error('Credential encryption is not configured',503,cors);
    const body=await request.json().catch(()=>null);const provider=normalizeProvider(body?.provider);if(!provider)return error('Unsupported service provider',400,cors);
    let apiKey;try{apiKey=validateApiKey(body.api_key);}catch(cause){return error(cause.message,400,cors);}
    const previous=await integrationRow(env,workspaceId,provider);
    await audit(env,{workspaceId,userId:access.user.id,type:'service.provider_check_started',provider,metadata:{operation_id:operationId}});
    let metadata;try{metadata=await verifyCredential(provider,apiKey,request.signal);if(provider==='apollo'){let prior={};try{prior=JSON.parse((await integrationRow(env,workspaceId,provider))?.metadata_json||'{}');}catch{}for(const key of ['discovery_enabled','email_enrichment_enabled','phone_enrichment_enabled'])metadata[key]=prior[key]??(key==='discovery_enabled');}if(provider==='hunter')metadata.additional_verification_enabled=hunterVerificationEnabled(await integrationRow(env,workspaceId,provider));}catch(cause){await audit(env,{workspaceId,userId:access.user.id,type:'service.provider_check_failed',provider,metadata:{operation_id:operationId,...verificationDiagnostic(provider,cause)}});return error(verificationMessage(provider,cause),422,cors,verificationDiagnostic(provider,cause).code);}
    try{
      const key=await importAesKey(env.OAUTH_TOKEN_ENCRYPTION_KEY);const encrypted=await encryptSecret(apiKey,key);
      const saved=await env.DB.prepare(`INSERT INTO workspace_service_integrations(workspace_id,provider,encrypted_api_key,key_hint,metadata_json,verified_at,created_at,updated_at)
        SELECT ?,?,?,?,?,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP
        WHERE COALESCE((SELECT encrypted_api_key FROM workspace_service_integrations WHERE workspace_id=? AND provider=?),'')=?
          AND ${OWNER_SESSION_GUARD}
        ON CONFLICT(workspace_id,provider) DO UPDATE SET encrypted_api_key=excluded.encrypted_api_key,key_hint=excluded.key_hint,metadata_json=CASE WHEN provider='hunter' THEN json_set(excluded.metadata_json, '$.additional_verification_enabled', json(CASE WHEN json_extract(workspace_service_integrations.metadata_json,'$.additional_verification_enabled')=1 THEN 'true' ELSE 'false' END)) WHEN provider='apollo' THEN json_patch(excluded.metadata_json,json_object('discovery_enabled',json(CASE WHEN json_extract(workspace_service_integrations.metadata_json,'$.discovery_enabled')=0 THEN 'false' ELSE 'true' END),'email_enrichment_enabled',json(CASE WHEN json_extract(workspace_service_integrations.metadata_json,'$.email_enrichment_enabled')=1 THEN 'true' ELSE 'false' END),'phone_enrichment_enabled',json(CASE WHEN json_extract(workspace_service_integrations.metadata_json,'$.phone_enrichment_enabled')=1 THEN 'true' ELSE 'false' END))) ELSE excluded.metadata_json END,verified_at=CURRENT_TIMESTAMP,updated_at=CURRENT_TIMESTAMP`).bind(workspaceId,provider,encrypted,keyHint(apiKey),JSON.stringify(metadata),workspaceId,provider,
        previous?.encrypted_api_key||'',access.user.sessionTokenHash,access.user.id,workspaceId).run();
      if(!saved?.meta?.changes){const denied=await deniedOwnerCommit(env,{workspaceId,user:access.user,provider,operationId,cors});if(denied)return denied;await audit(env,{workspaceId,userId:access.user.id,type:'service.provider_check_superseded',provider,metadata:{operation_id:operationId}});return error('Service connection changed while checking the key. Reload Settings before retrying.',409,cors,'SERVICE_CONNECTION_CONFLICT');}
      const balance=verifiedCreditBalance(provider,metadata);if(balance)await recordProviderCredit(env,{workspaceId,userId:access.user.id,provider,kind:balance,source:'customer'});
      await audit(env,{workspaceId,userId:access.user.id,type:'service.provider_saved',provider,metadata:{source:'customer',operation_id:operationId}});
      return json({saved:true,provider,name:PROVIDER_NAMES[provider],configured:true,source:'customer',key_hint:keyHint(apiKey),verified_at:new Date().toISOString(),metadata},200,cors);
    }catch{await audit(env,{workspaceId,userId:access.user.id,type:'service.provider_save_failed',provider,metadata:{operation_id:operationId}});return error('Unable to save service provider configuration',500,cors);}
  }

  if(path==='/api/integrations/services/provider'&&request.method==='DELETE'){
    const access=await requireMember(request,env,workspaceId,['owner']);if(access.error)return error(access.error,access.status,cors);
    const body=await request.json().catch(()=>null);const provider=normalizeProvider(body?.provider);if(!provider)return error('Unsupported service provider',400,cors);
    const result=await env.DB.prepare(`DELETE FROM workspace_service_integrations WHERE workspace_id=? AND provider=?`).bind(workspaceId,provider).run();
    // Disconnecting Perplexity frees any researcher role assigned to it (back to Automatic).
    if(provider==='perplexity')await env.DB.prepare(`UPDATE workspace_research_settings SET primary_provider=CASE WHEN primary_provider='perplexity' THEN NULL ELSE primary_provider END,secondary_provider=CASE WHEN secondary_provider='perplexity' THEN NULL ELSE secondary_provider END,updated_at=CURRENT_TIMESTAMP WHERE workspace_id=? AND (primary_provider='perplexity' OR secondary_provider='perplexity')`).bind(workspaceId).run().catch(()=>{});
    await audit(env,{workspaceId,userId:access.user.id,type:'service.provider_disconnected',provider,metadata:{operation_id:operationId}});
    return json({disconnected:Number(result?.meta?.changes||0)>0,provider,fallback:false},200,cors);
  }

  if(path==='/api/integrations/services/hunter/verify-email'&&request.method==='POST'){
    const access=await requireMember(request,env,workspaceId,['owner','researcher','sales']);if(access.error)return error(access.error,access.status,cors);
    const body=await request.json().catch(()=>null);const email=clean(body?.email,320).toLowerCase();
    if(!/^[a-z0-9][a-z0-9._%+-]{0,63}@[a-z0-9](?:[a-z0-9.-]{0,251}[a-z0-9])?\.[a-z]{2,}$/i.test(email)||email.includes('..'))return error('A valid email address is required',400,cors);
    if(!(await hunterVerificationPolicy(env,workspaceId)).enabled)return error('Hunter is optional and disabled. Enable additional verification in Settings to use credits.',409,cors,'SERVICE_HUNTER_DISABLED');
    const credential=await resolveWorkspaceServiceCredential(env,workspaceId,'hunter');
    if(credential.source!=='customer'||!credential.apiKey)return error('Connect Hunter in Settings before checking an email',409,cors,'SERVICE_HUNTER_NOT_CONFIGURED');
    let response;try{response=await fetch(`https://api.hunter.io/v2/email-verifier?email=${encodeURIComponent(email)}`,{method:'GET',headers:{Accept:'application/json','X-API-KEY':credential.apiKey}});}catch{return error('Hunter is temporarily unavailable',502,cors);}
    if(response.status===451)return error('Hunter cannot process this address',451,cors,'SERVICE_HUNTER_CLAIMED_EMAIL');
    if(response.status===202||response.status===222)return json({email,status:'unknown',deliverability:'inconclusive',identity_confirmed:false,provider:'Hunter',pending:response.status===202},200,cors);
    const payload=await response.json().catch(()=>({}));
    if(!response.ok){const payment=creditFailure(response.status,JSON.stringify(payload));if(payment)await recordProviderCredit(env,{workspaceId,userId:access.user.id,provider:'hunter',kind:'failed',source:'customer'});return error(payment?'Hunter credits exhausted or payment required':response.status===401?'Hunter key was rejected':response.status===403||response.status===429?'Hunter request limit reached':`Hunter verification failed (${response.status})`,response.status>=400&&response.status<500?response.status:502,cors);}
    await recordProviderCredit(env,{workspaceId,userId:access.user.id,provider:'hunter',kind:'recovered',source:'customer'});
    const data=payload.data||{};
    if(String(data.email||'').toLowerCase()!==email)return error('Hunter returned an unexpected email address',502,cors);
    const status=['valid','invalid','accept_all','webmail','disposable','unknown'].includes(data.status)?data.status:'unknown';
    const deliverability=status==='valid'&&!data.accept_all&&!data.block?'deliverable':status==='invalid'?'undeliverable':'inconclusive';
    await env.DB.prepare(`UPDATE workspace_service_integrations SET last_used_at=CURRENT_TIMESTAMP,updated_at=CURRENT_TIMESTAMP WHERE workspace_id=? AND provider='hunter'`).bind(workspaceId).run();
    await audit(env,{workspaceId,userId:access.user.id,type:'service.hunter_verify_email',provider:'hunter',metadata:{status,domain:email.split('@')[1]}});
    return json({email,status,deliverability,identity_confirmed:false,provider:'Hunter',checked_at:new Date().toISOString()},200,cors);
  }

  if(path==='/api/integrations/services/hunter/find-email'&&request.method==='POST'){
    const access=await requireMember(request,env,workspaceId,['owner','researcher','sales']);if(access.error)return error(access.error,access.status,cors);
    const body=await request.json().catch(()=>null),domain=clean(body?.domain,253).toLowerCase(),first=clean(body?.first_name,80),last=clean(body?.last_name,80);
    if(!DNS_DOMAIN.test(domain)||!first||!last||!/^[-\p{L}'’ ]{2,80}$/u.test(first)||!/^[-\p{L}'’ ]{2,80}$/u.test(last))return error('Company domain and full name are required',400,cors);
    if(!(await hunterVerificationPolicy(env,workspaceId)).enabled)return error('Hunter is optional and disabled. Enable additional verification in Settings to use credits.',409,cors,'SERVICE_HUNTER_DISABLED');
    const credential=await resolveWorkspaceServiceCredential(env,workspaceId,'hunter');
    if(credential.source!=='customer'||!credential.apiKey)return error('Connect Hunter in Settings before confirming email',409,cors,'SERVICE_HUNTER_NOT_CONFIGURED');
    const params=new URLSearchParams({domain,first_name:first,last_name:last});
    let response;try{response=await fetch(`https://api.hunter.io/v2/email-finder?${params}`,{method:'GET',headers:{Accept:'application/json','X-API-KEY':credential.apiKey}});}catch{return error('Hunter is temporarily unavailable',502,cors);}
    if(response.status===451)return error('Hunter cannot process this person',451,cors,'SERVICE_HUNTER_CLAIMED_EMAIL');
    const payload=await response.json().catch(()=>({}));
    if(!response.ok){const payment=creditFailure(response.status,JSON.stringify(payload));if(payment)await recordProviderCredit(env,{workspaceId,userId:access.user.id,provider:'hunter',kind:'failed',source:'customer'});return error(payment?'Hunter credits exhausted or payment required':response.status===401?'Hunter key was rejected':response.status===403||response.status===429?'Hunter request limit reached':`Hunter email search failed (${response.status})`,response.status>=400&&response.status<500?response.status:502,cors);}
    await recordProviderCredit(env,{workspaceId,userId:access.user.id,provider:'hunter',kind:'recovered',source:'customer'});
    const data=payload.data||{};
    const email=clean(data.email,320).toLowerCase();
    if(email&&!email.endsWith(`@${domain}`))return error('Hunter returned an unexpected company domain',502,cors);
    const source=Array.isArray(data.sources)?data.sources.find(item=>{try{const url=new URL(item.uri);return ['http:','https:'].includes(url.protocol)&&!url.username&&!url.password;}catch{return false;}})?.uri||'':'';
    await env.DB.prepare(`UPDATE workspace_service_integrations SET last_used_at=CURRENT_TIMESTAMP,updated_at=CURRENT_TIMESTAMP WHERE workspace_id=? AND provider='hunter'`).bind(workspaceId).run();
    await audit(env,{workspaceId,userId:access.user.id,type:'service.hunter_find_email',provider:'hunter',metadata:{found:Boolean(email),domain}});
    return json({email,source:clean(source,1000),source_type:clean(data.source_type,30),status:clean(data.verification?.status,30),provider:'Hunter',identity_confirmed:false},200,cors);
  }

  if(path==='/api/integrations/services/firecrawl/scrape'&&request.method==='POST')return forwardFirecrawl(request,env,cors,workspaceId,'scrape',operationId);
  if(path==='/api/integrations/services/firecrawl/search'&&request.method==='POST')return forwardFirecrawl(request,env,cors,workspaceId,'search',operationId);
  if(path==='/api/integrations/services/apollo/people-search'&&request.method==='POST')return forwardApolloPeopleSearch(request,env,cors,workspaceId);
  return error('Method not allowed',405,cors);
}
