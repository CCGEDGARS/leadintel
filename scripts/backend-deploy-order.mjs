import {execFileSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';

// Backend CI runs for two main commits can finish out of order. On 23 Dec 2026 the run for an older
// commit finished two minutes after the run for a newer one, and its deploy put the older backend back
// into production. A verified commit is deployed unless production already serves a commit that
// contains it. When the live release cannot be read or compared, the deploy goes ahead.
const exactSha=value=>/^[a-f0-9]{40}$/.test(value||'');

export async function backendDeployOrder({url,verifiedSha,fetchImpl=fetch,isAncestor}){
 if(!exactSha(verifiedSha))throw Error('An exact verified SHA is required');
 let liveSha='';
 try{
  const response=await fetchImpl(url,{cache:'no-store',signal:AbortSignal.timeout(5000)});
  if(response.ok)liveSha=String((await response.json()).release_sha||'');
 }catch{}
 if(!exactSha(liveSha))return {deploy:true,reason:'live release unknown',liveSha:''};
 if(liveSha===verifiedSha)return {deploy:true,reason:'same release, deployed again',liveSha};
 let contained=false;
 try{contained=isAncestor(verifiedSha,liveSha)===true;}catch{}
 return contained?{deploy:false,reason:'production already serves a newer commit that contains this one',liveSha}:{deploy:true,reason:'newer than production',liveSha};
}

export const gitIsAncestor=(older,newer)=>{
 try{execFileSync('git',['merge-base','--is-ancestor',older,newer],{stdio:'ignore'});return true;}catch{return false;}
};

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 backendDeployOrder({url:process.argv[2],verifiedSha:process.argv[3],isAncestor:gitIsAncestor}).then(result=>{
  console.error('[backend-deploy-order] verified='+process.argv[3]+' live='+(result.liveSha||'unknown')+' deploy='+result.deploy+' · '+result.reason);
  console.log('deploy='+result.deploy);
 }).catch(error=>{console.error(error.message);process.exitCode=1;});
}
