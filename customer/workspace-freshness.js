(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;if(root)root.LeadIntelWorkspaceFreshness=api;})(typeof globalThis!=='undefined'?globalThis:this,function(){
 'use strict';
 // Decides whether this session's workspace baseline is behind the server.
 // Dirty local changes and open sync conflicts are owned by the existing
 // conflict flow, so they report checked:false here instead of stale.
 function assess({serverVersion,localVersion,dirty,conflict}={}){
  if(conflict===true)return {checked:false,stale:false,reason:'conflict'};
  if(dirty===true)return {checked:false,stale:false,reason:'dirty'};
  const server=Number(serverVersion),local=Number(localVersion);
  if(!Number.isSafeInteger(server)||server<0||!Number.isSafeInteger(local)||local<0)return {checked:false,stale:false,reason:'unknown'};
  return {checked:true,stale:server>local,serverVersion:server,localVersion:local,reason:server>local?'newer-server':'current'};
 }
 return {assess};
});
