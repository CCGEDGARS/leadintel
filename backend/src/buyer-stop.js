import '../../customer/discovery-engine.js';
import '../../customer/contact-confirmation-policy.js';
import {sha256} from './security.js';

const D=globalThis.LeadIntelDiscovery;
const text=value=>typeof value==='string' && value.trim();
const normalized=value=>String(value||'').normalize('NFC').trim().replace(/\s+/g,' ').toLowerCase();
const statuses=new Set(['running','complete','refused','retryable','failed']);
const freshness=30*24*60*60*1000;

function roster(candidate,now,options){
 const research=candidate.publicResearch;
 const conflicts=new Set([...(research?.conflicts||[]),...(research?.aiReview?.conflicts||[])].map(row=>String(row.person_id)));
 const ids=new Set();
 const people=[];
 for(const p of candidate.people||[]){
  if(!text(p.id)||ids.has(p.id))throw new Error('Missing or duplicate person ID');
  ids.add(p.id);
  const age=now-Date.parse(p.identityEvidenceDate);
  if(p.linkedinProfileReview?.status==='review_required'||candidate.buyerRolesChanged||conflicts.has(p.id)||p.opportunityScope?.status==='review_required'
    ||!(age>=0&&age<freshness)||!/^https:\/\//i.test(p.publicNameUrl)
    ||D.canonicalDomain(p.publicNameUrl)!==candidate.domain||!D.sourcedBuyerIdentity(p,candidate))continue;
  const roles=D.scoutCommittee({...candidate,people:[p]}).people[0]?.functions||[];
  people.push({id:p.id,name:normalized(p.publicName||p.name),title:normalized(p.title),roles,
   identity:D.buyerResearchIdentityKey(candidate,p),contacts:D.confirmedBuyerContactData(candidate,p,{...options,now})});
 }
 return people;
}

function coverage({role,minimum=1,contacts=[],personId},people){
 if(!text(role)||!Number.isInteger(minimum)||minimum<1||minimum>10||
   (personId!==undefined&&(!text(personId)||minimum!==1)))throw new Error('Invalid buyer objective');
 if(!Array.isArray(contacts)||contacts.some(c=>!['phone','email','linkedin'].includes(c)))throw new Error('Invalid contact channel');
 role=normalized(role);
 const matches=people.filter(p=>(!personId||p.id===personId)&&(p.roles.includes(role)||p.title===role))
  .map(p=>({...p,channels:[...new Set(contacts)].filter(c=>!p.contacts[c])}))
  .sort((a,b)=>a.channels.length-b.channels.length||a.id.localeCompare(b.id));
 const distinct=new Set(),satisfiedBy=[],missing=[];
 for(const p of matches){
  if(distinct.has(p.name))continue;
  distinct.add(p.name);
  if(p.channels.length)missing.push({personId:p.id,channels:p.channels});
  else satisfiedBy.push(p.id);
  if(satisfiedBy.length===minimum)break;
 }
 return {role,minimum,personId,satisfiedBy,missing,missingPeople:Math.max(0,minimum-distinct.size)};
}

// Pure server-side planner. The caller owns evidence, atomic reservations,
// durable receipts and all provider permissions. No decision grants spend.
export async function buyerStop({workspaceId,jobId,policyVersion,evidenceVersion,candidate,
 objectives,now=Date.now(),contactOptions,history=[],canceled=false,deadlineAt,remaining,
 providerAvailable=true,publisherRefused=false}){
 if(![workspaceId,jobId,policyVersion,evidenceVersion,candidate?.domain,candidate?.company].every(text)
   ||!Number.isFinite(now))throw new Error('Missing research scope');
 for(const owner of [candidate.workspaceId,candidate.workspace_id]){
  if(owner!==undefined&&owner!==workspaceId)throw new Error('Candidate workspace mismatch');
 }
 if(contactOptions&&contactOptions.workspaceId!==workspaceId)throw new Error('Contact workspace mismatch');
 if(!Array.isArray(objectives)||!objectives.length)throw new Error('Missing objectives');
 const receipts=new Map();
 for(const row of history){
  if(!/^[a-f0-9]{64}$/.test(row?.key)||!statuses.has(row.status))throw new Error('Invalid research receipt');
  if(!receipts.has(row.key))receipts.set(row.key,[]);
  receipts.get(row.key).push(row.status);
 }
 const people=roster(candidate,now,contactOptions);
 const results=objectives.map(o=>coverage(o,people));
 const answer=(decision,reason,next=null)=>({decision,reason,complete:reason==='objectives_met',next,objectives:results});
 if(canceled)return answer('stop','canceled');
 if(results.every(o=>o.satisfiedBy.length===o.minimum))return answer('stop','objectives_met');
 if(publisherRefused)return answer('stop','publisher_refused');
 if(deadlineAt!==undefined&&(!Number.isFinite(deadlineAt)||deadlineAt<=now))return answer('pause','time_limit');
 if(remaining!==undefined&&!Number.isFinite(remaining))return answer('pause','budget_unknown');
 if(remaining<=0)return answer('pause','budget_limit');
 if(!providerAvailable)return answer('pause','provider_unavailable');

 const scope=[workspaceId,jobId,candidate.domain,candidate.company,policyVersion,evidenceVersion];
 const actions=[];
 let blocked=null;
 for(const {role,personId,missingPeople,missing} of results){
  if(missingPeople){
   if(personId)blocked=answer('pause','selected_identity_missing');
   else actions.push({kind:'find_role',role});
  }
  for(const gap of missing){
   for(const channel of gap.channels)actions.push({kind:'check_contact',role,personId:gap.personId,channel});
  }
 }
 let next=null;
 for(const action of actions){
  // A contact check may serve more than one role for the same person.
  const target=action.personId?[action.personId,people.find(p=>p.id===action.personId).identity,action.channel]:[action.role];
  const key=await sha256(JSON.stringify([...scope,action.kind,...target]));
  const past=receipts.get(key)||[];
  if(past.includes('running'))return answer('pause','in_flight');
  if(past.includes('refused'))blocked??=answer('stop','publisher_refused');
  else if(past.includes('complete'))blocked??=answer('stop','sources_exhausted');
  else if(past.includes('failed')||past.length>=2)blocked??=answer('stop','retry_limit');
  else next??={...action,key,attempt:past.length+1};
 }
 return next?answer('continue','missing_evidence',next):blocked;
}
