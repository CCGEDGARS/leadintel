import {crc32} from './workspace-skill-export.js';
import {skillFail} from './workspace-skill-store.js';

export const MAX_BYTES=512*1024;
const invalid=(message='Choose a valid, unencrypted ZIP containing SKILL.md.')=>skillFail(message,400);
const decode=bytes=>new TextDecoder('utf-8',{fatal:true}).decode(bytes);

export async function boundedBytes(stream,limit){
 if(!stream)invalid('Skill data is missing.');
 const reader=stream.getReader(),chunks=[];
 let length=0;
 for(;;){
  const {done,value}=await reader.read();
  if(done)break;
  length+=value.byteLength;
  if(length>limit){
   await reader.cancel().catch(()=>{});
   skillFail('Skill data exceeds its size limit. Use up to 512 KiB of Markdown.',413);
  }
  chunks.push(value);
 }
 const result=new Uint8Array(length);
 let offset=0;
 for(const chunk of chunks){result.set(chunk,offset);offset+=chunk.length;}
 return result;
}

// Decode only inert UTF-8 documents in memory. Never extract paths or run package code.
export async function readSkillZip(encoded){
 try{
  const bytes=Uint8Array.from(atob(encoded),c=>c.charCodeAt(0));
  if(bytes.length>MAX_BYTES)skillFail('ZIP exceeds 512 KiB.',413);
  const view=new DataView(bytes.buffer);
  const u16=i=>view.getUint16(i,true),u32=i=>view.getUint32(i,true);
  let end=bytes.length-22;
  while(end>=0&&bytes.length-end<=65557&&u32(end)!==0x06054b50)end--;
  if(end<0||u32(end)!==0x06054b50||end+22+u16(end+20)!==bytes.length||u32(end+4))invalid();
  const count=u16(end+10),directory=u32(end+16);
  if(!count||count>64||u16(end+8)!==count||directory+u32(end+12)!==end)invalid('Use one SKILL.md and at most 64 ZIP entries.');
  const entries=new Map(),names=new Set();
  let pos=directory,total=0;
  for(let i=0;i<count;i++){
   if(u32(pos)!==0x02014b50||u16(pos+34)!==0)invalid();
   const flags=u16(pos+8),method=u16(pos+10),size=u32(pos+24),packed=u32(pos+20);
   const nameLength=u16(pos+28),name=decode(bytes.subarray(pos+46,pos+46+nameLength));
   const local=u32(pos+42),kind=(u32(pos+38)>>>16)&0xf000;
   if(flags&~0x080e||![0,8].includes(method)||![0,0x4000,0x8000].includes(kind))invalid();
   if(!name||name.length>240||/[\\:\x00-\x1f\x7f]/.test(name)||name.replace(/\/$/,'').split('/').some(s=>!s||s.startsWith('.')||s.trim()!==s)||names.has(name.toLowerCase()))invalid('Remove unsafe or duplicate ZIP paths.');
   names.add(name.toLowerCase());
   if(u32(local)!==0x04034b50||u16(local+6)!==flags||u16(local+8)!==method||
      decode(bytes.subarray(local+30,local+30+u16(local+26)))!==name)invalid();
   const start=local+30+u16(local+26)+u16(local+28);
   if(start+packed>directory)invalid();
   total+=size;
   if(total>MAX_BYTES)skillFail('Expanded Markdown exceeds 512 KiB.',413);
   const chunk=bytes.subarray(start,start+packed);
   const data=method===0?chunk:await boundedBytes(new Blob([chunk]).stream().pipeThrough(new DecompressionStream('deflate-raw')),size);
   if(data.length!==size||crc32(data)!==u32(pos+16))invalid();
   if(name.endsWith('/')){if(size)invalid();}
   else entries.set(name,decode(data));
   pos+=46+nameLength+u16(pos+30)+u16(pos+32);
  }
  const roots=[...entries.keys()].filter(name=>/^(?:[^/]+\/)?SKILL\.md$/i.test(name));
  if(pos!==end||roots.length!==1)invalid('Include exactly one SKILL.md at the root or inside one folder.');
  const prefix=roots[0].slice(0,-8),files={};
  for(const [path,value] of entries){
   if(!path.startsWith(prefix))invalid();
   const relative=path.slice(prefix.length);
   if(relative==='manifest.json'){JSON.parse(value);continue;} // Ignore exported metadata, including any permissions.
   if(path===roots[0])files['SKILL.md']=value;
   else if(/^references\/.+\.md$/i.test(relative))files[relative]=value;
   else invalid('Only SKILL.md and Markdown files under references/ are supported.');
  }
  return files;
 }catch(error){if(error.status)throw error;invalid();}
}
