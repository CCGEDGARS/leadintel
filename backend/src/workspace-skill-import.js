import {sha256} from './security.js';
import {cleanupWorkspaceSkill,skillFail,skillStmt} from './workspace-skill-store.js';
import {finishSkillWrite} from './workspace-skill-objects.js';
import {boundedBytes,MAX_BYTES,readSkillZip} from './workspace-skill-archive.js';

const invalid=message=>skillFail(message,400);
const unsafe=/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\u202a-\u202e\u2066-\u2069]|%PDF-|<\s*(?:script|iframe|object|embed)\b|(?:ignore|override|disregard)\s+(?:all\s+)?(?:previous|prior|system|developer)\s+(?:instructions|prompts|rules)/i;
function preparePackage(files){
 const main=files['SKILL.md'].replace(/\r\n?/g,'\n').trim();
 const header=main.match(/^---\n([\s\S]*?)\n---(?:\n|$)/);
 if(main.startsWith('---\n')&&!header)invalid('Close the Markdown header with a second --- line.');
 const metadata=header?.[1]||'',instructions=main.slice(header?.[0].length||0).trim();
 const unquote=value=>value?.trim().replace(/^["']|["']$/g,'').trim();
 const title=(instructions.match(/^#\s+([^\n]+)/m)?.[1]?.trim()||unquote(metadata.match(/^name:[ \t]*(.+)$/mi)?.[1])||instructions.split('\n')[0]).slice(0,120);
 const description=(unquote(metadata.match(/^description:[ \t]*(.+)$/mi)?.[1])||
  instructions.replace(/^# .+$/gm,'').trim().split('\n')[0]).slice(0,500);
 if(!title||!/\p{L}/u.test(instructions.replace(/^#+[^\n]*/gm,'')))invalid('Add writing instructions below the title.');
 const modules=[];
 for(const [path,markdown] of Object.entries(files).sort(([a],[b])=>a<b?-1:a>b?1:0)){
  if(!markdown.trim()||unsafe.test(markdown))invalid('Use plain writing guidance without embedded commands, binary content or empty files.');
  const core=path==='SKILL.md';
  const label=core?title:markdown.match(/^#\s+([^\n]+)/m)?.[1]?.trim().slice(0,120)||path.slice(11,-3);
  modules.push({id:core?'instructions':'reference-'+modules.length,title:label,purpose:core?description:markdown.slice(0,180),markdown:core?instructions:markdown,triggers:[]});
 }
 for(const [,path] of instructions.matchAll(/\]\((?:\.\/)?(references\/[^)#]+\.md)(?:#[^)]*)?\)/gi)){
  if(!Object.hasOwn(files,path))invalid('A referenced Markdown file is missing. Import the complete ZIP package.');
 }
 return {title,description,format:'writing-method',modules,files};
}
async function parseImport(request){
 const raw=await boundedBytes(request.body,MAX_BYTES*2+4096);
 let body;
 try{body=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(raw));}catch{invalid('A valid skill import is required.');}
 if(!body||typeof body!=='object'||Array.isArray(body)||Object.keys(body).some(k=>!['text','filename','zipBase64'].includes(k)))invalid('Choose Markdown, a ZIP, or paste instructions.');
 const {filename='SKILL.md',text,zipBase64}=body;
 if(typeof filename!=='string'||filename.length>240||/[\\/\x00-\x1f]/.test(filename))invalid('Invalid skill filename.');
 let files;
 if(/\.zip$/i.test(filename)&&typeof zipBase64==='string'&&text===undefined)files=await readSkillZip(zipBase64);
 else if(/\.md$/i.test(filename)&&typeof text==='string'&&zipBase64===undefined){
  if(new TextEncoder().encode(text).length>MAX_BYTES)skillFail('Markdown exceeds 512 KiB.',413);
  files={'SKILL.md':text};
 }else invalid('Choose a Markdown (.md) file or a ZIP containing SKILL.md.');
 return {filename,pkg:preparePackage(files)};
}

const authorized=`EXISTS (SELECT 1 FROM sessions s JOIN workspace_members m ON m.user_id=s.user_id
 JOIN users u ON u.id=s.user_id WHERE m.workspace_id=? AND m.user_id=? AND m.role='owner'
 AND s.token_hash=? AND s.expires_at>datetime('now'))`;
export async function importWorkspaceSkill(env,scope,request){
 const {workspaceId,userId,tokenHash}=scope,guard=[workspaceId,userId,tokenHash];
 const {filename,pkg}=await parseImport(request);
 const canonical=Object.keys(pkg.files).sort().map(path=>[path,pkg.files[path].replace(/\r\n?/g,'\n').trim()]);
 const hash=await sha256('external-skill-v1:'+JSON.stringify(canonical));
 const id=crypto.randomUUID(),key='skills/'+workspaceId+'/'+id+'/package-import.json';
 const routing=pkg.modules.map(({id,title,purpose,triggers})=>({id,title,purpose,triggers}));
 const duplicate=async()=>{
  const existing=await skillStmt(env,`SELECT id,status FROM workspace_skills WHERE workspace_id=? AND source_hash=?
    AND status NOT IN ('Deleted','Deleting') AND `+authorized,workspaceId,hash,...guard).first();
  if(!existing)return null;
  if(existing.status!=='Ready')skillFail('This skill has an unfinished import. Refresh the library to check its status.');
  return {id:existing.id,duplicate:true};
 };
 const prior=await duplicate();
 if(prior)return prior;
 let inserted;
 try{
  inserted=await skillStmt(env,`INSERT INTO workspace_skills
    (id,workspace_id,title,source_hash,source_filename,description,routing_json,total)
    SELECT ?,?,?,?,?,?,?,? WHERE `+authorized+' ON CONFLICT DO NOTHING',
   id,workspaceId,pkg.title,hash,filename,pkg.description,JSON.stringify(routing),routing.length,...guard).run();
 }catch(error){
  if(!/limit is 30/i.test(error.message))throw error;
  return await duplicate()||skillFail('My Skills is full. Download and remove a skill to make room.');
 }
 if(!inserted.meta.changes)return await duplicate()||skillFail('Workspace access changed. Refresh and try again.',403);
 try{
  const reserved=await skillStmt(env,`INSERT INTO workspace_skill_objects(skill_id,object_key,pending_until)
   SELECT ?,?,? WHERE EXISTS(SELECT 1 FROM workspace_skills WHERE id=? AND status='Preparing')`,id,key,Date.now()+900000,id).run();
  if(!reserved.meta.changes)skillFail('Import cancelled.');
  await env.WRITING_REFERENCES_BUCKET.put(key,JSON.stringify(pkg));
  await finishSkillWrite(env,id,key);
  const published=await skillStmt(env,`UPDATE workspace_skills SET status='Ready',package_key=?,completed=total,
   prepared_count=total,updated_at=CURRENT_TIMESTAMP WHERE id=? AND workspace_id=? AND status='Preparing' AND `+authorized,
   key,id,workspaceId,...guard).run();
  if(!published.meta.changes)skillFail('Import cancelled or workspace access changed.');
  return {id,duplicate:false};
 }catch(error){
  // Never clean up a published row, including when a successful UPDATE response was lost.
  await finishSkillWrite(env,id,key).catch(()=>{});
  await skillStmt(env,"UPDATE workspace_skills SET status='Deleting',enabled=0 WHERE id=? AND workspace_id=? AND status='Preparing'",id,workspaceId).run();
  await cleanupWorkspaceSkill(env,id).catch(()=>{}); // Existing deletion worker resumes failed cleanup.
  throw error;
 }
}
