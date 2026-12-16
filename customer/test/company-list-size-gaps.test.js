const test=require('node:test'),assert=require('node:assert/strict'),M=require('../company-lists.js');
const url='https://company.example/',match={url,score:82,signalId:'signal',profileId:'profile'};
const cfg={profileMode:'any',signalMode:'off',mode:'any',signals:[{id:'signal'}],weights:{signal:1}};
const company={score:82,identity:{url},commercialFit:{url},locationEvidence:{url},profileMatches:[match],signalMatches:[],matches:[match]};
const pass={decision:'pass',reason:'Controlled review',identityConfirmed:true,marketConfirmed:true,commercialFitConfirmed:true,exclusionsChecked:true,supportedSignalIds:['signal'],supportedProfileIds:['profile']};

for(const qualityVersion of [M.QUALITY_VERSION,M.PROFILE_VERSION]){
 const grade=(gaps,extra={},candidate=company)=>M.reviewResult(candidate,{...pass,gaps,...extra},{...cfg,qualityVersion});
 test(qualityVersion+' keeps only explicit size-only reasons advisory, with their original wording',()=>{
  const existing='Headcount unverified · reference only';
  const candidate={...company,sizeReference:[existing]};
  for(const [gap,field,reason='unverified'] of [
   ['Headcount unknown','employees'],['Employee count not published on the official website','employees'],
   ['Missing employee count','employees'],['Turnover unverified','revenue'],['Annual revenue is not available.','revenue'],
   ['Antal ansatte er ukendt','employees'],['Omsætning ikke offentliggjort','revenue'],
   ['Antal anställda är okänt','employees'],['Omsättning saknas','revenue'],
   ['Headcount below the preferred minimum','employees','outside_preference'],
   ['Omsætning er uden for det ønskede interval','revenue','outside_preference']
  ]){
   const result=grade([gap],{},candidate);
   assert.equal(result?.score,82,gap);
   assert.deepEqual(result.sizeReference,[existing,gap]);
   assert.deepEqual(result.quality.sizeReasons,[{fields:[field],reason}]);
  }
  assert.deepEqual(candidate.sizeReference,[existing]);
  const gaps=['Headcount and turnover unknown','Antal ansatte og omsætning mangler'];
  const result=grade(gaps);
  assert.deepEqual(result.sizeReference,gaps);
  assert.deepEqual(result.quality.sizeReasons.map(r=>r.fields),[['employees','revenue'],['employees','revenue']]);
  for(const note of ['Headcount unknown and revenue not disclosed','Antal ansatte mangler; omsætning er ukendt']){
   assert.deepEqual(grade([note]).sizeReference,[note]);
   assert.deepEqual(grade([note]).quality.sizeReasons.map(r=>r.fields),[['employees'],['revenue']]);
  }
  assert.equal(grade([]).sizeReference,undefined);
 });
 test(qualityVersion+' holds required gaps alone, separately or in either half of a compound gap',()=>{
  for(const [size,and,required] of [
   ['Headcount unknown',' and ',['Market evidence missing','Ownership unknown','Identity unconfirmed']],
   ['Omsætning er ukendt',' og ',['Markedsdokumentation mangler','Ejerforhold ukendt','Identitet ikke bekræftet']]
  ])for(const gap of required){
   for(const gaps of [[gap],[size,gap],[gap,size],[size+and+gap],[gap+and+size],[size+'; '+gap]]){
    const original=[...gaps];
    assert.equal(grade(gaps),null,JSON.stringify(gaps));
    assert.deepEqual(gaps,original);
   }
  }
 });
 test(qualityVersion+' holds ambiguous or malformed evidence and never overrides a failed review',()=>{
  for(const gap of ['Employee ownership unknown','Revenue source unclear','Headcount and ownership unknown',
   'Antal ansatte og identitet ikke bekræftet','Employee count unknown?','No employee evidence','Headcount unknown, turnover missing; ownership unverified',
   'Unknown headcount for the local subsidiary','Headcount unknown'+' '.repeat(400)+'identity unresolved',
   '',null,{type:'size',detail:'Revenue and market unverified'}])assert.equal(grade([gap]),null,JSON.stringify(gap));
  assert.equal(grade({}),null);
  for(const extra of [{decision:'reject'},{decision:'needs_evidence'},{marketConfirmed:false},{identityConfirmed:false},
   {commercialFitConfirmed:false},{exclusionsChecked:false},{supportedSignalIds:[],supportedProfileIds:[]}]){
   assert.equal(grade(['Headcount unknown'],extra),null);
  }
 });
}
