import {isPlatformAdmin,normalizeInviteEmail,validInviteEmail} from './access-invitations.js';

const SIGNALS=Object.freeze({
  research_deadline_missed:{title:'Research has stalled',impact:'A research run passed its deadline without finishing.',next:'Review the existing run before starting a replacement.'},
  scheduled_handler_failed:{title:'A scheduled research check failed',impact:'A scheduled task did not complete; some background work may be delayed.',next:'Keep existing results and check this card for an update.'}
});
const STATUS=['investigating','fix_in_progress','needs_your_input','awaiting_verification','fixed'];
const SHA=/^[a-f0-9]{40}$/;
const RUN=/^[1-9][0-9]{0,19}$/;
const invalid=(error,status=400)=>({error,status});
function config(env){
  const workspace=String(env.SUGGESTIONS_PILOT_WORKSPACE_ID||'').trim();
  const email=normalizeInviteEmail(env.SUGGESTIONS_PILOT_EMAIL);
  return workspace&&workspace.length<=180&&validInviteEmail(email)&&isPlatformAdmin(env,{email})?{workspace,email}:null;
}
export function suggestionsEnabled(env,workspace,access){
  const pilot=config(env);
  return Boolean(pilot&&workspace===pilot.workspace&&normalizeInviteEmail(access?.user?.email)===pilot.email&&access?.member?.role==='owner');
}
export async function suggestionsUnread(env,workspace){
  const row=await env.DB.prepare('SELECT COUNT(*) AS n FROM copilot_suggestions WHERE workspace_id=? AND read_revision<revision').bind(workspace).first();
  return Number(row?.n)||0;
}
export async function listSuggestions(env,workspace){
  const {results=[]}=await env.DB.prepare('SELECT code,status,revision,read_revision,signal_active,updated_at,verified_sha,proof_run,verification_note,owner_note FROM copilot_suggestions WHERE workspace_id=? ORDER BY read_revision<revision DESC,updated_at DESC,code').bind(workspace).all();
  const cards=results.filter(row=>Object.hasOwn(SIGNALS,row.code)).map(row=>({code:row.code,...SIGNALS[row.code],status:row.status,revision:row.revision,unread:row.read_revision<row.revision,signalActive:row.signal_active===1,updatedAt:row.updated_at,...(row.status==='fixed'?{sha:row.verified_sha,proofRun:row.proof_run,note:row.verification_note}:row.owner_note?{note:row.owner_note}:{})}));
  return {cards,unread:cards.filter(card=>card.unread).length};
}

export async function publishSuggestionSignals(env,workspace,signals,observedMs=Date.now()){
  if(config(env)?.workspace!==workspace)return;
  for(const [code,active] of Object.entries(signals)){
    if(!Object.hasOwn(SIGNALS,code)||typeof active!=='boolean')continue;
    if(!active){
      await env.DB.prepare('UPDATE copilot_suggestions SET signal_active=0,observed_ms=? WHERE workspace_id=? AND code=? AND observed_ms<=?').bind(observedMs,workspace,code,observedMs).run();
      continue;
    }
    await env.DB.prepare(`INSERT INTO copilot_suggestions(workspace_id,code,status,signal_active,observed_ms) VALUES(?,?,'investigating',1,?)
      ON CONFLICT(workspace_id,code) DO UPDATE SET
      signal_active=1,observed_ms=excluded.observed_ms,
      status=CASE WHEN copilot_suggestions.status='fixed' AND copilot_suggestions.signal_active=0 THEN 'investigating' ELSE copilot_suggestions.status END,
      revision=CASE WHEN copilot_suggestions.status='fixed' AND copilot_suggestions.signal_active=0 THEN copilot_suggestions.revision+1 ELSE copilot_suggestions.revision END,
      updated_at=CASE WHEN copilot_suggestions.status='fixed' AND copilot_suggestions.signal_active=0 THEN CURRENT_TIMESTAMP ELSE copilot_suggestions.updated_at END,
      verified_sha=NULL,proof_run=NULL,verification_note=NULL,
      owner_note=CASE WHEN copilot_suggestions.status='fixed' THEN NULL ELSE copilot_suggestions.owner_note END
      WHERE copilot_suggestions.observed_ms<=excluded.observed_ms AND (copilot_suggestions.status!='fixed' OR copilot_suggestions.signal_active=0)`).bind(workspace,code,observedMs).run();
  }
}

export async function collectPilotSuggestions(env,now=new Date()){
  const pilot=config(env);
  if(!pilot)return;
  const {workspace,email}=pilot;
  const owner=await env.DB.prepare("SELECT 1 FROM workspace_members m JOIN users u ON u.id=m.user_id WHERE m.workspace_id=? AND m.role='owner' AND u.email=? COLLATE NOCASE LIMIT 1").bind(workspace,email).first();
  if(!owner)return;
  // Only booleans are persisted, never a customer's run IDs, content, or result.
  const signals={};
  const [research,scheduled]=await Promise.allSettled([
    env.DB.prepare("SELECT EXISTS(SELECT 1 FROM research_runs WHERE workspace_id=? AND test=0 AND status IN ('dispatching','accepted','running') AND datetime(deadline_at)<=datetime(?)) AS active").bind(workspace,now.toISOString()).first(),
    env.DB.prepare(`SELECT json_extract(metadata_json,'$.outcome') AS outcome
      FROM audit_events WHERE workspace_id IS NULL AND event_type='operations.scheduler' AND entity_type='copilot_tasks'
      AND datetime(created_at)>=datetime(?) AND datetime(created_at)<=datetime(?)
      AND CASE WHEN json_valid(metadata_json) THEN json_extract(metadata_json,'$.outcome') IN ('completed','failed') ELSE 0 END
      ORDER BY datetime(created_at) DESC, rowid DESC LIMIT 1`).bind(new Date(now.getTime()-2*3600000).toISOString(),now.toISOString()).first()
  ]);
  if(research.status==='fulfilled'&&research.value)signals.research_deadline_missed=research.value.active===1;
  if(scheduled.status==='fulfilled'&&scheduled.value)signals.scheduled_handler_failed=scheduled.value.outcome==='failed';
  if(research.status==='rejected'&&scheduled.status==='rejected')throw new Error('Suggestions signals unavailable');
  await publishSuggestionSignals(env,workspace,signals,now.getTime());
}

export async function updateSuggestion(env,workspace,body){
  const {action,code,revision,status,sha,proofRun,note}=body||{};
  if(!Object.hasOwn(SIGNALS,code)||!Number.isSafeInteger(revision)||revision<1)return invalid('Invalid card or revision.');
  let result;
  if(action==='read'){
    result=await env.DB.prepare('UPDATE copilot_suggestions SET read_revision=revision WHERE workspace_id=? AND code=? AND revision=?').bind(workspace,code,revision).run();
  }else if(action==='progress'&&STATUS.includes(status)){
    if(status==='fixed'){
      const evidence=typeof note==='string'?note.trim():'';
      if(sha!==env.BACKEND_RELEASE_SHA||!SHA.test(typeof sha==='string'?sha:'')||!RUN.test(typeof proofRun==='string'?proofRun:'')||evidence.length<12||evidence.length>300)return invalid('Record the production SHA, exact release proof run, and the affected workflow recheck.');
      result=await env.DB.prepare(`UPDATE copilot_suggestions SET status='fixed',revision=revision+1,updated_at=CURRENT_TIMESTAMP,verified_sha=?,proof_run=?,verification_note=?
        WHERE workspace_id=? AND code=? AND revision=? AND status='awaiting_verification' AND signal_active=0`).bind(sha,proofRun,evidence,workspace,code,revision).run();
    }else{
      const ownerNote=status==='needs_your_input'&&typeof note==='string'?note.trim():null;
      if(status==='needs_your_input'&&(!ownerNote||ownerNote.length<12||ownerNote.length>300))return invalid('Describe exactly what the workspace owner needs to do.');
      result=await env.DB.prepare(`UPDATE copilot_suggestions SET status=?,owner_note=?,
        read_revision=CASE WHEN ? IS NULL AND read_revision=revision THEN revision+1 ELSE read_revision END,revision=revision+1,updated_at=CURRENT_TIMESTAMP
        WHERE workspace_id=? AND code=? AND revision=? AND status!='fixed' AND (status!=? OR owner_note IS NOT ?)`).bind(status,ownerNote,ownerNote,workspace,code,revision,status,ownerNote).run();
    }
  }else return invalid('Unsupported suggestion action.');
  if(!result?.meta?.changes)return invalid('This card changed or still has an active signal. Refresh before updating.',409);
  return listSuggestions(env,workspace);
}
