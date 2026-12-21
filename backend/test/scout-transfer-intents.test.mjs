import test from 'node:test';
import assert from 'node:assert/strict';
import {scoutPrimaryPlan} from '../src/scout-primary.js';

const brief=(market,description,offers='Production equipment')=>({profiles:[{description}],profile:{offers},markets:[market],count:10});
const cases=[
 ['Denmark','Find Danish industrial cold-store operators with own facilities that may use refrigeration upgrades.','coldStorageBuyer','dansk fryselager kølehus egne faciliteter frostlager operatør Danmark'],
 ['Denmark','Find Danish companies manufacturing custom conveyor modules or complete conveyor systems for food factories.','foodConveyorMaker','danske producenter specialbyggede transportører transportanlæg fødevareindustrien egen produktion Danmark'],
 ['Norway','Find Norwegian fish processors operating an onshore filleting or packaging site that could use end-of-line automation.','fishPlantBuyer','norsk fiskeforedling fabrikk filetering pakking landanlegg Norge'],
 ['Norway','Find Norwegian producers of industrial freshwater-treatment equipment or filtration skids.','waterEquipmentMaker','norske produsenter vannbehandlingsutstyr filtreringsanlegg egen produksjon industri Norge']
];
for(const [country,description,topic,query] of cases)test(topic+' uses a name-blind, local-language first query',()=>{
 assert.deepEqual(scoutPrimaryPlan(brief(country,description+' Example A/S site:invalid.example')),[{market:country,topic,query}]);
});
test('supplier, installer, operator and foreign lookalikes cannot become the opposite Scout role',()=>{
 for(const [market,description] of [
  ['Denmark','Refrigeration installers selling upgrades to cold-store operators with own facilities'],
  ['Denmark','Distributors of conveyor modules for food factories'],
  ['Norway','Machine builders supplying Norwegian fish processors'],
  ['Norway','Municipal water operators using industrial freshwater-treatment equipment or filtration skids'],
  ['Sweden','Producers of industrial freshwater-treatment equipment or filtration skids']
 ]){
  assert.ok(!scoutPrimaryPlan(brief(market,description)).some(r=>cases.some(([, ,topic])=>topic===r.topic)),description);
 }
});
test('new single-market vocabulary never silently drops another country',()=>{
 const mixed=brief('Norway',cases[3][1],'Water treatment consultancy');
 mixed.markets.push('Denmark');
 assert.deepEqual(scoutPrimaryPlan(mixed),[]);
});
