import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';

const frozen=new Set([['norway-retest','N'],['norway-holdout','P'],['sweden','S']]
 .flatMap(([group,p])=>Array.from({length:10},(_,i)=>group+'/'+p+(p==='S'?i+1:String(i+1).padStart(2,'0')))));
const count=value=>Number.isSafeInteger(value)&&value>=0;
const digest=value=>typeof value==='string'&&/^[0-9a-f]{64}$/.test(value);
function grade(x){
 if(!x||typeof x.pass!=='boolean'||![x.expected,x.verified,x.unsupported].every(count)||x.expected>1||
    x.verified>x.expected||x.readAttempts!==1||!['stop','fallback'].includes(x.decision))return null;
 const ok=x.verified===x.expected&&x.unsupported===0&&x.decision===(x.expected===1?'stop':'fallback');
 return x.pass===ok?ok:null;
}
// Feed independently scored paired results from the reviewed legacy plans.
// This is a known-company evidence gate, never a discovery- or release-wide proof.
export function releaseGate(rows,{requireImprovement=false}={}){
 const errors=[],seen=new Set();
 let oldPasses=0,candidatePasses=0,improved=0;
 for(const row of Array.isArray(rows)?rows:[]){
  const key=row?.group+'/'+row?.id;
  if(!frozen.has(key)||seen.has(key)){errors.push('Unexpected or duplicate case: '+key);continue;}
  seen.add(key);
  if(row.status!=='paired'||!digest(row.pageHash)){errors.push('Missing matched source capture: '+key);continue;}
  const old=grade(row.old),candidate=grade(row.current);
  if(old===null||candidate===null||row.old.expected!==row.current.expected){errors.push('Invalid score or changed allowance: '+key);continue;}
  if(old)oldPasses++;
  if(candidate)candidatePasses++;
  if(row.current.unsupported)errors.push('Unsupported approval: '+key);
  if(old&&!candidate)errors.push('Regression: '+key);
  if(!old&&candidate)improved++;
 }
 for(const key of frozen)if(!seen.has(key))errors.push('Missing required case: '+key);
 if(requireImprovement&&!improved)errors.push('Parity alone does not demonstrate improvement.');
 return {pass:errors.length===0,expectedCases:frozen.size,oldPasses,candidatePasses,improved,errors};
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 const [file,...flags]=process.argv.slice(2);
 if(!file){console.error('Usage: node scripts/scout-shadow/legacy-parity-gate.mjs paired-results.json [--require-improvement]');process.exitCode=2;}
 else try{
  const result=releaseGate(JSON.parse(readFileSync(file,'utf8')),{requireImprovement:flags.includes('--require-improvement')});
  console.log(JSON.stringify(result,null,2));if(!result.pass)process.exitCode=1;
 }catch(error){console.error(error.message);process.exitCode=2;}
}
