import stateBudget from '../../customer/state-budget.js';

export const WORKSPACE_RECORD_CODEC='workspace-records-v1';
export const MAX_WORKSPACE_TRANSFER_BYTES=8*1024*1024;
const FORMAT='leadintel-workspace-records-v1',INLINE_BYTES=384*1024,CHUNK_CHARS=128*1024;
const bytes=value=>new TextEncoder().encode(value).byteLength;
const hash=async value=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value))),n=>n.toString(16).padStart(2,'0')).join('');

// ── Piece storage (leadintel-workspace-pieces-v1) ─────────────────────────────
// The workspace is stored as a small skeleton plus content-addressed pieces.
// Every section field of 2 KB or more is one piece; big lists of records
// (companies, people) are one piece per record. A save writes only pieces whose
// content is new, so unchanged companies cost nothing. Pieces are immutable rows
// in workspace_payload_records with snapshot_id 'p'+sha256 of the piece JSON.
export const PIECES_FORMAT='leadintel-workspace-pieces-v1';
const PIECE_MIN_CHARS=2048,LIST_SPLIT_CHARS=64*1024,PIECE_PART_CHARS=900*1024,REF='__leadintelPiece',LIST='__leadintelPieceList';
const isObject=value=>Boolean(value&&typeof value==='object'&&!Array.isArray(value));
async function gzipBase64(text){
 const stream=new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'));
 const buffer=new Uint8Array(await new Response(stream).arrayBuffer());let raw='';
 for(let i=0;i<buffer.length;i+=0x8000)raw+=String.fromCharCode(...buffer.subarray(i,i+0x8000));
 return 'g:'+btoa(raw);
}
async function gunzipBase64(content){
 if(!content.startsWith('g:'))throw Error('Invalid stored workspace piece');
 const raw=atob(content.slice(2)),buffer=new Uint8Array(raw.length);for(let i=0;i<raw.length;i++)buffer[i]=raw.charCodeAt(i);
 return new Response(new Blob([buffer]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
}
async function splitPieces(payload){
 const pieces=new Map();
 const piece=async value=>{const text=JSON.stringify(value),id='p'+await hash(text);if(!pieces.has(id))pieces.set(id,text);return {[REF]:id};};
 const skeleton={};
 for(const [section,body] of Object.entries(payload||{})){
  if(!isObject(body)){skeleton[section]=body;continue;}
  const out={};
  for(const [key,value] of Object.entries(body)){
   if(value===undefined)continue;
   const text=JSON.stringify(value);
   if(Array.isArray(value)&&text.length>LIST_SPLIT_CHARS&&value.every(isObject))out[key]={[LIST]:await Promise.all(value.map(item=>JSON.stringify(item).length>=1024?piece(item):item))};
   else if(text.length>=PIECE_MIN_CHARS)out[key]=await piece(value);
   else out[key]=value;
  }
  skeleton[section]=out;
 }
 return {skeleton,pieces};
}
function assemblePieces(skeleton,texts){
 const value=ref=>{if(!texts.has(ref))throw Error('Stored workspace research is incomplete');return JSON.parse(texts.get(ref));};
 const expand=item=>isObject(item)&&typeof item[REF]==='string'&&Object.keys(item).length===1?value(item[REF]):item;
 const payload={};
 for(const [section,body] of Object.entries(skeleton||{})){
  if(!isObject(body)){payload[section]=body;continue;}
  const out={};
  for(const [key,item] of Object.entries(body))out[key]=isObject(item)&&Array.isArray(item[LIST])&&Object.keys(item).length===1?item[LIST].map(expand):expand(item);
  payload[section]=out;
 }
 return payload;
}
// Builds the manifest and the rows for pieces the current manifest lacks.
export async function preparePieceRecord(env,workspaceId,payload,{restored:isRestored=false,currentVersion=null}={}){
 const restored=isRestored?payload:stateBudget.restoreFromSync(typeof payload==='string'?JSON.parse(payload):payload);
 const rawBytes=bytes(JSON.stringify(restored));if(rawBytes>4*MAX_WORKSPACE_TRANSFER_BYTES)throw Error('Workspace exceeds the piece storage limit');
 const {skeleton,pieces}=await splitPieces(restored),refs=[...pieces.keys()];
 // Reuse only pieces the CURRENT manifest references. The manifest write is a
 // version CAS in the same batch, so if it commits those pieces still exist;
 // cleanup never removes a referenced piece. Anything else is written again.
 const current=currentVersion===null?null:await env.DB.prepare('SELECT payload_json FROM customer_workspace_state WHERE workspace_id=? AND version=?').bind(workspaceId,currentVersion).first();
 let previous={};try{previous=JSON.parse(current?.payload_json||'{}');}catch{previous={};}
 const known=new Set(previous?.format===PIECES_FORMAT&&Array.isArray(previous.refs)?previous.refs:[]);
 const rows=[],parts={};let newBytes=0,newPieces=0;
 for(const ref of refs){
  if(known.has(ref)){const n=Number(previous.parts?.[ref])||1;if(n>1)parts[ref]=n;continue;}
  const content=await gzipBase64(pieces.get(ref));newBytes+=content.length;newPieces++;
  let part=0;for(let start=0;start<content.length;start+=PIECE_PART_CHARS)rows.push({ref,part:part++,content:content.slice(start,start+PIECE_PART_CHARS)});
  if(part>1)parts[ref]=part;
 }
 const manifest={format:PIECES_FORMAT,commit:crypto.randomUUID(),bytes:rawBytes,refs,skeleton};
 if(Object.keys(parts).length)manifest.parts=parts;
 return {format:PIECES_FORMAT,encoded:JSON.stringify(manifest),restored,rows,refs,stats:{pieces:refs.length,newPieces,newBytes,rawBytes}};
}
// Piece rows are written after the manifest, only while that manifest is the
// committed one (same guard as records-v1 chunks). Rows travel as one JSON
// parameter per ~1.5 MB group, so a first save of thousands of pieces stays a
// handful of statements (D1 caps queries per invocation and values at 2 MB).
const PIECE_GROUP_CHARS=1500*1024;
export function pieceRowWrites(env,workspaceId,record,guardSql,guardArgs=[]){
 const groups=[];let group=[],size=0;
 for(const row of record.rows){if(group.length&&size+row.content.length>PIECE_GROUP_CHARS){groups.push(group);group=[];size=0;}group.push([row.ref,row.part,row.content]);size+=row.content.length+80;}
 if(group.length)groups.push(group);
 return groups.map(rows=>env.DB.prepare(`INSERT OR IGNORE INTO workspace_payload_records(workspace_id,snapshot_id,part_index,content) SELECT ?,json_extract(j.value,'$[0]'),json_extract(j.value,'$[1]'),json_extract(j.value,'$[2]') FROM json_each(?) j WHERE ${guardSql}`).bind(workspaceId,JSON.stringify(rows),...guardArgs));
}
async function hydratePieces(manifest,rows){
 if(manifest?.format!==PIECES_FORMAT||!Array.isArray(manifest.refs)||!isObject(manifest.skeleton))throw Error('Invalid stored workspace manifest');
 const grouped=new Map();for(const row of rows){if(!grouped.has(row.snapshot_id))grouped.set(row.snapshot_id,[]);grouped.get(row.snapshot_id).push(row);}
 const texts=new Map();
 for(const ref of manifest.refs){
  const parts=(grouped.get(ref)||[]).sort((a,b)=>a.part_index-b.part_index),expected=Number(manifest.parts?.[ref])||1;
  if(parts.length!==expected||parts.some((row,index)=>row.part_index!==index))throw Error('Stored workspace research is incomplete');
  const text=await gunzipBase64(parts.map(row=>row.content).join(''));
  if('p'+await hash(text)!==ref)throw Error('Stored workspace research integrity check failed');
  texts.set(ref,text);
 }
 const payload=assemblePieces(manifest.skeleton,texts);
 if(Number.isSafeInteger(manifest.bytes)&&bytes(JSON.stringify(payload))!==manifest.bytes)throw Error('Stored workspace research integrity check failed');
 return payload;
}
async function readPieces(env,workspaceId,manifest){
 const {results=[]}=manifest.refs.length?await env.DB.prepare('SELECT snapshot_id,part_index,content FROM workspace_payload_records WHERE workspace_id=? AND snapshot_id IN (SELECT value FROM json_each(?))').bind(workspaceId,JSON.stringify(manifest.refs)).all():{results:[]};
 return hydratePieces(manifest,results);
}

// Large evidence travels as a complete payload, but occupies independent durable
// rows. Workspace and saved-flow rows only hold this content-addressed manifest.
export async function preparePayloadRecord(payload,{forceRecords=false}={}){
 const encoded=typeof payload==='string'?payload:JSON.stringify(payload);
 const size=bytes(encoded);if(size>MAX_WORKSPACE_TRANSFER_BYTES)throw Error('Workspace exceeds the 8 MB transfer limit');
 if(!forceRecords&&size<=INLINE_BYTES)return {encoded,chunks:[]};
 const chunks=[];for(let start=0;start<encoded.length;){let end=Math.min(start+CHUNK_CHARS,encoded.length);if(end<encoded.length&&/[\uD800-\uDBFF]/.test(encoded[end-1]))end--;chunks.push(encoded.slice(start,end));start=end;}
 const snapshot=await hash(encoded);
 return {encoded:JSON.stringify({format:FORMAT,snapshot,commit:crypto.randomUUID(),parts:chunks.length,bytes:size}),snapshot,chunks};
}
export function payloadRecordWrites(env,workspaceId,record,guardSql,guardArgs=[]){
 return record.chunks.map((content,index)=>env.DB.prepare(`INSERT OR IGNORE INTO workspace_payload_records(workspace_id,snapshot_id,part_index,content) SELECT ?,?,?,? WHERE ${guardSql}`).bind(workspaceId,record.snapshot,index,content,...guardArgs));
}
export function readStoredPayload(env,workspaceId,encoded){
 let payload=JSON.parse(encoded||'{}');
 if(payload?.format===PIECES_FORMAT)return readPieces(env,workspaceId,payload);
 if(payload?.format!==FORMAT)return stateBudget.restoreFromSync(payload);
 return hydratePayloadRecords(env,workspaceId,payload);
}
async function hydratePayloadRecords(env,workspaceId,payload,parts){
  if(!/^[a-f0-9]{64}$/.test(payload.snapshot)||!Number.isSafeInteger(payload.parts)||payload.parts<1||payload.parts>64||!Number.isSafeInteger(payload.bytes)||payload.bytes>MAX_WORKSPACE_TRANSFER_BYTES)throw Error('Invalid stored workspace manifest');
  const results=parts||(await env.DB.prepare('SELECT part_index,content FROM workspace_payload_records WHERE workspace_id=? AND snapshot_id=? ORDER BY part_index').bind(workspaceId,payload.snapshot).all()).results||[];
  if(results.length!==payload.parts||results.some((row,index)=>row.part_index!==index))throw Error('Stored workspace research is incomplete');
  const text=results.map(row=>row.content).join('');
  if(bytes(text)!==payload.bytes||await hash(text)!==payload.snapshot)throw Error('Stored workspace research integrity check failed');
  payload=JSON.parse(text);
  if(payload?.format===FORMAT)throw Error('Invalid nested workspace manifest');
 return stateBudget.restoreFromSync(payload);
}
export function payloadRecordCleanup(env,workspaceId,snapshotId=null){
 // A saved flow, a saved-flow version or a conversion backup may still own an
 // older snapshot or piece. Never collect referenced data.
 // D1 allows at most five SELECT terms per compound SELECT (local SQLite
 // allows 500), so the owner lists stay in two separate four-term subqueries.
 const owners=['customer_workspace_state','saved_flows','saved_flow_versions','workspace_record_backups'];
 const v1=owners.map(table=>`SELECT json_extract(payload_json,'$.snapshot') FROM ${table} WHERE workspace_id=? AND json_extract(payload_json,'$.format')='${FORMAT}'`);
 const v2=owners.map(table=>`SELECT j.value FROM ${table} o, json_each(o.payload_json,'$.refs') j WHERE o.workspace_id=? AND json_extract(o.payload_json,'$.format')='${PIECES_FORMAT}'`);
 return env.DB.prepare(`DELETE FROM workspace_payload_records WHERE workspace_id=? AND snapshot_id NOT IN (${v1.join(' UNION ')}) AND snapshot_id NOT IN (${v2.join(' UNION ')})${snapshotId===null?'':' AND snapshot_id=?'}`).bind(workspaceId,...Array(owners.length*2).fill(workspaceId),...(snapshotId===null?[]:[snapshotId]));
}

// A single SELECT gives both the owner revision and its immutable chunks the
// same database snapshot. A concurrent save/GC cannot tear this read in half.
export async function readOwnedPayload(env,workspaceId,row,{flowId}={}){
 const parsed=JSON.parse(row?.payload_json||'{}');
 const table=flowId?'saved_flows':'customer_workspace_state';
 const where=flowId?' AND s.id=?':'';
 if(parsed?.format===PIECES_FORMAT){
  // One SELECT reads the owner row and the pieces its manifest names from the
  // same database snapshot, like the records-v1 path below.
  // The owner row (with its manifest) comes back once; piece rows carry NULL
  // owner columns (a LEFT JOIN to an empty copy of the table), so the result
  // grows with the pieces, not pieces x manifest. Still one statement.
  const {results=[]}=await env.DB.prepare(`SELECT s.*,NULL AS piece_id,NULL AS piece_part,NULL AS piece_content FROM ${table} s WHERE s.workspace_id=?${where} UNION ALL SELECT e.*,r.snapshot_id,r.part_index,r.content FROM ${table} s JOIN workspace_payload_records r ON r.workspace_id=s.workspace_id AND r.snapshot_id IN (SELECT value FROM json_each(s.payload_json,'$.refs')) LEFT JOIN (SELECT * FROM ${table} WHERE 0) e ON 1 WHERE s.workspace_id=?${where}`).bind(workspaceId,...(flowId?[flowId]:[]),workspaceId,...(flowId?[flowId]:[])).all();
  const ownerRow=results.find(r=>r.piece_id===null&&r.payload_json!==null);
  if(!ownerRow)throw Error('Stored workspace owner is unavailable');
  const {piece_id,piece_part,piece_content,...owner}=ownerRow;
  const manifest=JSON.parse(owner.payload_json||'{}');
  if(manifest?.format!==PIECES_FORMAT)return readOwnedPayload(env,workspaceId,owner,{flowId});
  return {row:owner,payload:await hydratePieces(manifest,results.filter(r=>r.piece_id!==null).map(r=>({snapshot_id:r.piece_id,part_index:r.piece_part,content:r.piece_content})))};
 }
 if(parsed?.format!==FORMAT)return {row,payload:stateBudget.restoreFromSync(parsed)};
 const {results=[]}=await env.DB.prepare(`SELECT s.*,r.part_index AS record_part_index,r.content AS record_content FROM ${table} s LEFT JOIN workspace_payload_records r ON r.workspace_id=s.workspace_id AND r.snapshot_id=json_extract(s.payload_json,'$.snapshot') WHERE s.workspace_id=?${where} ORDER BY r.part_index`).bind(workspaceId,...(flowId?[flowId]:[])).all();
 if(!results.length)throw Error('Stored workspace owner is unavailable');
 const {record_part_index,record_content,...owner}=results[0];
 const manifest=JSON.parse(owner.payload_json||'{}');
 if(manifest?.format===PIECES_FORMAT)return readOwnedPayload(env,workspaceId,owner,{flowId});
 const payload=manifest?.format===FORMAT?await hydratePayloadRecords(env,workspaceId,manifest,results.filter(r=>r.record_part_index!==null).map(r=>({part_index:r.record_part_index,content:r.record_content}))):stateBudget.restoreFromSync(manifest);
 return {row:owner,payload};
}

export async function readWorkspaceWrite(request){
 const limit=MAX_WORKSPACE_TRANSFER_BYTES+16384;
 const tooLarge=()=>Object.assign(Error('Workspace request exceeds the 8 MB transfer limit'),{status:413});
 if(Number(request.headers.get('Content-Length')||0)>limit)throw tooLarge();
 const reader=request.body?.getReader();if(!reader)throw Error('Customer state payload is required');
 const decoder=new TextDecoder();let size=0,text='';
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>limit){await reader.cancel();throw tooLarge();}text+=decoder.decode(value,{stream:true});}text+=decoder.decode();}
 finally{reader.releaseLock();}
 return JSON.parse(text);
}
