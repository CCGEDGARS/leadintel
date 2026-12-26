const {test}=require('node:test'),assert=require('node:assert/strict'),D=require('../discovery-engine.js');
// 26 Dec live run: a people directory's page title stood in front of the job on a buyer card:
// "the ... Group - ContactOut # First Last Head of Operations".
test('a directory page heading before the job is no part of the job title',()=>{
 const row={url:'https://directory.example/Mona-Prove-1',title:'Mona Prove Email & Phone Number | the Eksempel Group',
  description:'Mona Prove Email & Phone Number | the Eksempel Group - PeopleBook\n# Mona Prove\nHead of Operations, Eksempel Play at\nthe Eksempel Group | Aarhus, Denmark\nProfile last verified June 2026'};
 const trace=D.tracePublicBuyers([row],'the Eksempel Group',{companyDomain:'eksempel.example',decisionMakers:'Operations Director; Head of Operations'});
 assert.deepEqual(trace.people.map(p=>[p.name,p.title]),[['Mona Prove','Head of Operations, Eksempel Play']],JSON.stringify(trace.diagnostics));
});
