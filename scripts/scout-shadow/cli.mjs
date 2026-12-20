import {open} from 'node:fs/promises';
import {runShadow,reviewedRegressions,evaluateReviewedRegressions} from './run.mjs';

const [flag,filename,option,approvals]=process.argv.slice(2);
async function read(path,max){
 const handle=await open(path,'r');
 try{
  const stat=await handle.stat();
  if(!stat.isFile()||stat.size>max)throw Error('Use a regular JSON capture file within the size limit.');
  const bytes=Buffer.alloc(stat.size+1);
  const {bytesRead}=await handle.read(bytes,0,bytes.length,0);
  if(bytesRead!==stat.size)throw Error('The local capture changed while it was read.');
  return JSON.parse(bytes.subarray(0,bytesRead).toString('utf8'));
 }finally{await handle.close();}
}
try{
 if(flag!=='--offline')console.log(JSON.stringify(await runShadow()));
 else {
  if(!filename||(option&&!['--approved-corrections','--regression-set'].includes(option))||(option&&!approvals))throw Error('Use --offline CAPTURE.json [--approved-corrections FILE | --regression-set FILE].');
  const capture=await read(filename,16*1024*1024),report=await runShadow(capture,{enabled:true});
  const review=option?await read(approvals,128*1024):null;
  const result=option==='--approved-corrections'?{...report,reviewFixtures:reviewedRegressions(capture.scope,report,review)}:
   option==='--regression-set'?{...report,regressions:evaluateReviewedRegressions(capture.scope,report,review)}:report;
  if(result.regressions&&(result.regressions.failed||result.regressions.unmatched))process.exitCode=2;
  console.log(JSON.stringify(result,null,2));
 }
}catch(error){
 console.error(error instanceof SyntaxError?'Invalid capture JSON.':error.message==='Use --offline CAPTURE.json [--approved-corrections FILE | --regression-set FILE].'?error.message:
   'Replay refused: check the capture file, scope and required fields.');
 process.exitCode=1;
}
