// Step 2 Find buyers (owner decision, 2 Dec 2026): staff known only by first name, or whose e-mail no lookup
// found, get the address the company's own verified e-mails show (scott@, andrew@, claudia@exaco.com -> first@).
// The address is used only after a mailbox check says it exists and a made-up address at the same domain is
// rejected (a domain that accepts every address proves nothing).
import {resolveWorkspaceServiceCredential} from './service-integrations.js';
import {requestFirecrawl} from './firecrawl-request.js';
import '../../customer/discovery-engine.js';
const D=globalThis.LeadIntelDiscovery;

export const PATTERN_CHECK_LIMIT=5;
const fold=value=>String(value||'').normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase().replace(/[^a-z]/g,'');
const nameParts=person=>String(person.publicName||person.name||'').trim().split(/\s+/).filter(Boolean);
const SHAPES={
 first:(f)=>f,
 'first.last':(f,l)=>l&&f+'.'+l,
 firstlast:(f,l)=>l&&f+l,
 flast:(f,l)=>l&&f[0]+l,
 'f.last':(f,l)=>l&&f[0]+'.'+l,
 'first.l':(f,l)=>l&&f+'.'+l[0],
 initials:(f,l)=>l&&f[0]+l[0]
};

function knownAddress(candidate,person,domain){
 const found=person.waterfallEmail;
 if(found?.status==='found'&&typeof found.email==='string'&&found.email.toLowerCase().endsWith('@'+domain))return found.email.toLowerCase();
 const official=D.acceptedOfficialBuyerEmail?.(candidate,person);
 return official&&official.toLowerCase().endsWith('@'+domain)?official.toLowerCase():'';
}

// The shape most of the company's known personal addresses share; needs two examples and a two-thirds majority.
export function companyEmailPattern(candidate={}){
 const domain=D.canonicalDomain(candidate.domain),counts=new Map(),examples=new Map();let total=0;
 if(!domain)return null;
 for(const person of candidate.people||[]){
  const parts=nameParts(person);if(parts.length<2)continue;
  const email=knownAddress(candidate,person,domain);if(!email)continue;
  const local=email.split('@')[0],f=fold(parts[0]),l=fold(parts.at(-1));
  const shape=Object.keys(SHAPES).find(key=>SHAPES[key](f,l)===local.replace(/[^a-z.]/g,''));
  total++;if(!shape)continue;
  counts.set(shape,(counts.get(shape)||0)+1);
  if(!examples.has(shape))examples.set(shape,[]);examples.get(shape).push(email);
 }
 const [shape,count]=[...counts.entries()].sort((a,b)=>b[1]-a[1])[0]||[];
 if(!shape||count<2||count*3<total*2)return null;
 return {shape,domain,examples:examples.get(shape).slice(0,3),count,total};
}

export function patternAddress(person,pattern){
 if(!pattern)return '';
 const parts=nameParts(person),f=fold(parts[0]),l=parts.length>1?fold(parts.at(-1)):'';
 if(!f)return '';
 const local=SHAPES[pattern.shape]?.(f,l);
 return local?local+'@'+pattern.domain:'';
}

async function verifyMailboxes(env,workspaceId,emails,{signal,guard,fetchImpl=fetch,requestId}={}){
 const credential=await resolveWorkspaceServiceCredential(env,workspaceId,'firecrawl');
 if(!credential.configured)return emails.map(()=>({status:'unchecked',reason:'Connect Firecrawl to check mailboxes.'}));
 const calls=emails.map(email=>({provider:'enrow',capability:'people/email-verify',options:{email}}));
 const response=await requestFirecrawl(env,workspaceId,'enrich',{credential,fetchImpl,beforeDispatch:guard,requestId,purpose:'buyer_research',
  payload:{alexandria:calls,timeout:40000},signal:signal?AbortSignal.any([signal,AbortSignal.timeout(45000)]):AbortSignal.timeout(45000)});
 if(!response.ok)throw Error('Firecrawl mailbox check returned HTTP '+response.status);
 const payload=await response.json(),results=Array.isArray(payload?.data?.alexandria)?payload.data.alexandria:[];
 return emails.map((email,i)=>{
  const row=results[i],data=Array.isArray(row?.data)?row.data[0]:row?.data;
  if(row?.error||!data)return {status:'unchecked',reason:'The mailbox check did not answer.'};
  if(String(data.email||email).toLowerCase()!==email)return {status:'unchecked',reason:'The mailbox check answered for another address.'};
  const q=String(data.qualification||data.status||'').toLowerCase();
  return {status:q==='valid'?'deliverable':q==='invalid'?'invalid':'unknown',qualification:q.slice(0,40)};
 });
}

// Adds person.patternEmail for listed people without an e-mail. Returns a short summary for diagnostics.
export async function checkPatternEmails(env,context,candidate,people,{signal,guard=async()=>{},verify=verifyMailboxes,random=()=>crypto.randomUUID().slice(0,8)}={}){
 const pattern=companyEmailPattern(candidate);
 if(!pattern)return {status:'no_pattern',checked:0};
 const due=[];
 for(const person of people){
  if(due.length>=PATTERN_CHECK_LIMIT)break;
  if(knownAddress(candidate,person,pattern.domain)||person.patternEmail?.email)continue;
  const email=patternAddress(person,pattern);
  if(email&&!due.some(row=>row.email===email))due.push({person,email});
 }
 if(!due.length)return {status:'nothing_due',checked:0,pattern:pattern.shape};
 const probe='zz-'+random()+'-check@'+pattern.domain;
 await guard();
 let answers;
 try{answers=await verify(env,context.workspaceId,[probe,...due.map(row=>row.email)],{signal,guard});}
 catch(error){if(signal?.aborted)throw error;return {status:'unavailable',checked:0,pattern:pattern.shape};}
 await guard();
 const catchAll=answers[0]?.status!=='invalid';
 const checkedAt=new Date().toISOString();
 for(const [i,row] of due.entries()){
  const answer=answers[i+1]||{status:'unchecked'};
  row.person.patternEmail={email:row.email,shape:pattern.shape,examples:pattern.examples,domain:pattern.domain,
   identityName:row.person.publicName||row.person.name,identityRole:row.person.title,
   mailbox:catchAll?'catch_all':answer.status,checkedAt};
 }
 return {status:catchAll?'catch_all':'checked',checked:due.length,pattern:pattern.shape,deliverable:due.filter(row=>row.person.patternEmail.mailbox==='deliverable').length};
}
