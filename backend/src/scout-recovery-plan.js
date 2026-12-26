import '../../customer/discovery-engine.js';
import {retainScoutBuyers} from './scout-buyer-evidence.js';
import {buyerStop} from './buyer-stop.js';

const D=globalThis.LeadIntelDiscovery;

// Only the optional directory recovery slot. The mandatory contact plan,
// independent review, LinkedIn and the ordinary pass have separate obligations.
export async function scoutRecoveryPlan(row,input,candidate,reads,now){
 const verified={...candidate,buyerDiscovery:null};
 retainScoutBuyers(verified,reads);
 const dates=new Map(reads.filter(r=>r.sourceRead&&r.scoutFirstParty).map(r=>[r.url,r.extractedAt]));
 verified.people=verified.people.map(p=>({...p,identityEvidenceDate:dates.get(p.publicNameUrl)}));
 // buyerSelectionRoles prepends an executive fallback and a purchasing
 // default. Keep the purchasing function and require every specific title.
 const roles=(input.roles||[]).filter(r=>r!=='Executive leadership')
  .map(r=>r==='Procurement Director'?'procurement':r);
 if(!roles.length||!verified.people.length||!row.context_key)return {};
 // An ambiguous or legacy roster cannot justify skipping a check.
 const ids=verified.people.map(p=>p.id);
 if(ids.some(id=>typeof id!=='string'||!id.trim())||new Set(ids).size!==ids.length)return {};
 const plan=await buyerStop({workspaceId:row.workspace_id,jobId:row.id,candidate:verified,now,
  policyVersion:'directory-v1',evidenceVersion:row.context_key,
  objectives:roles.map(role=>({role,contacts:['email','phone']}))});
 if(plan.complete)return {skip:true};
 if(plan.objectives.some(o=>o.missingPeople)||plan.next?.kind!=='check_contact')return {};
 const person=verified.people.find(p=>p.id===plan.next.personId);
 const queries=D.buyerResearchQueryPlan(verified,person);
 // Directory recovery accepts HTML links only. Keep its link-only receipt
 // distinct from the ordinary contact search that also examines documents.
 const query=plan.next.channel==='phone'?queries.phone[0]:queries.direct_email[0];
 return query?{query:query+' -filetype:pdf'}:{};
}
