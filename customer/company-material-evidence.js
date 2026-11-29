(function(root,factory){
 const api=factory();
 if(typeof module==='object'&&module.exports)module.exports=api;
 else root.LeadIntelMaterialEvidence=api;
})(globalThis,function(){
 const managed=id=>typeof id==='string'&&id.startsWith('material:');
 function sourceIds(main){
  return new Set([...(main?.documents||[]).map(doc=>doc.id),
   ...(main?.profile?.evidenceSources||[]).map(source=>source.id),
   ...Object.values(main?.profile?.canonical?.fields||{}).flatMap(field=>field?.sourceIds||[]),
   ...Object.values(main?.researchMeta?.fields||{}).flatMap(field=>field?.sourceIds||[])
  ].filter(managed));
 }
 function removeSources(main,removed){
  if(!main||!removed.size)return false;
  const used=[...sourceIds(main)].some(id=>removed.has(id));
  if(!used)return false;
  main.documents=(main.documents||[]).filter(doc=>!removed.has(doc.id));
  const meta=main.researchMeta;
  let profileAffected=main.profile?.evidenceSources?.some(source=>removed.has(source.id))||
   Object.values(main.profile?.canonical?.fields||{}).some(field=>field?.sourceIds?.some(id=>removed.has(id)));

  for(const [key,field] of Object.entries(meta?.fields||{})){
   const cited=field?.sourceIds||[];
   const derived=cited.some(id=>removed.has(id))||(!cited.length&&field?.origin==='hypothesis_draft');
   if(!derived)continue;
   if(main.answerStatus?.[key]!=='user'&&field.origin!=='user'&&(!field.draftValue||main.answers?.[key]===field.draftValue)){
    if(main.answers)delete main.answers[key];
    if(main.answerStatus)delete main.answerStatus[key];
   }
   profileAffected=true;
   delete meta.fields[key];
  }
  if(meta)delete meta.inputFingerprint;
  if(main.profile&&profileAffected){
   main.profile=null;
   if(main.market){
    main.market.icps=[];main.market.opportunities=[];
    main.market.signals=(main.market.signals||[]).filter(signal=>String(signal.id||'').startsWith('custom-'));
   }
  }
  main.approved=false;main.targetingConfirmation=null;
  if(main.market){main.market.strategyApproved=false;main.market.strategyApprovedAt='';main.market.researchContextStale=true;}
  return true;
 }
 return {sourceIds,removeSources};
});
