import Outreach from '../../customer/outreach-engine.js';
import Studio from '../../customer/message-studio.js';
import MessageEditor from '../../customer/message-editor.js';
import MessageFacts from '../../customer/message-facts.js';
import '../../customer/company-brain.js';
import '../../customer/targeting-policy.js';
import '../../customer/reference-customers.js';
import '../../customer/reference-customer-library.js';
import '../../customer/reference-customer-portfolio.js';
import '../../customer/strategy-integrity.js';
import {sha256} from './security.js';
export const WORKFLOW_STAGES=['profile','strategy','companies','buyers','triggers','messages','crm','delivery'];
const text=(v,max=4000)=>String(v??'').trim().slice(0,max);
const list=v=>(Array.isArray(v)?v:String(v||'').split(/[,;\n]/)).map(x=>text(x,180)).filter(Boolean).slice(0,20);
function canonical(value){if(Array.isArray(value))return value.map(canonical);if(value&&typeof value==='object')return Object.fromEntries(Object.keys(value).sort().map(k=>[k,canonical(value[k])]));return value;}
export const fingerprint=value=>sha256(JSON.stringify(canonical(value)));
export function approvedContext(main={}){
  const strategy=globalThis.LeadIntelStrategyIntegrity.status(main);
  const market=globalThis.LeadIntelStrategyIntegrity.executionMarketForState(main,strategy),confirmed=globalThis.LeadIntelTargeting?.profileFields?.(main)||{};
  const lookalike=market.icps?.find(item=>item.type==='lookalike'||item.type==='lookalike-led'||item.id==='icp-lookalike'||item.id==='icp-reference-lookalike');
  const hasPortfolio=Array.isArray(main.referenceCustomerPortfolio?.lists);
  const referenceSimilarityModel=lookalike?.active===false?null:globalThis.LeadIntelReferenceCustomerPortfolio?.getCombinedActiveModel?.(main)||(!hasPortfolio?globalThis.LeadIntelReferenceCustomers?.getActiveReferenceModel?.(main.referenceCustomers||{}):null)||null;
  const referenceDomains=[...(main.referenceCustomers?.rows||[]),...(referenceSimilarityModel?.activeRows||[]),...(referenceSimilarityModel?.models||[]).flatMap(model=>model.activeRows||[])].map(item=>globalThis.LeadIntelReferenceCustomers.domain(item.website||item.domain)).filter(Boolean);
  const profile={...(main.profile||{}),...(market.priorityBuyerRole?{priorityBuyerRole:market.priorityBuyerRole}:{}),...(market.campaignRequirements?{campaignRequirements:market.campaignRequirements}:{}),...Object.fromEntries(Object.entries(confirmed).filter(([,value])=>value)),referenceSimilarityModel,referenceDomains};
  if(main.targetMarkets?.length)profile.targetMarkets=main.targetMarkets.join('; ');
  const referenceTraits=(referenceSimilarityModel?.dna?.referenceProfiles||[]).flatMap(ref=>ref.dimensions||[]).filter(d=>['industry','broadIndustry','productionModel','capabilities'].includes(d.key)).flatMap(d=>d.values||[]);

  const outreachDefault=Studio.defaultTemplate(main.messageStudio||{});
  const outreachLanguage=Studio.normalize(main.messageStudio||{}).languageSettings?.defaultLanguage||'en';
  return {messageSourceAuthority:Outreach.messageSourceAuthority(main,main.messageStudio||{}),...(outreachLanguage!=='en'?{outreachLanguage}:{}),...(outreachDefault?{outreachDefault,messageEssentials:Studio.normalize(main.messageStudio).essentials,senderLinkedInUrl:main.brandIdentity?.linkedinUrl||''}:{}),website:main.website||'',answers:main.answers||{},profile,profileApproved:main.approved===true,strategyApproved:strategy.current,strategySignature:strategy.signature,
    icps:market.icps||[],signals:market.signals||[],researchSourceTypes:market.researchSourceTypes||[],researchCustomSources:market.researchCustomSources||[],researchInstructions:market.researchInstructions||'',knownEvidence:(market.researchResults||[]).slice(0,20).map(item=>({url:item.url||item.link||'',title:item.title||'',description:item.description||'',text:String(item.text||item.markdown||'').slice(0,4000),date:item.date||item.publishedDate||'',market:item.market||''}))};
}
export function normalizeWorkflowConfig(input={},context=null){
  const integer=(v,d,min,max)=>{const n=v===undefined?d:Number(v);if(!Number.isInteger(n)||n<min||n>max)throw new Error(`Choose a whole number from ${min} to ${max}`);return n;};
  const priority=input.companies?.researchPriority||'balanced';if(!['lookalike','signals','balanced'].includes(priority))throw new Error('Choose Lookalike, Signals or Balanced');
  const minimum=Number(input.qualificationVersion)>=2?Number(input.triggers?.minimumScore??80):[70,80,90].includes(Number(input.triggers?.minimumScore))?Number(input.triggers.minimumScore):80;if(![70,80,90].includes(minimum))throw new Error('Choose a minimum qualification score of 70, 80 or 90');
  if(input.buyers?.confirmationLevel&&!['public_confirmed','provider_verified'].includes(input.buyers.confirmationLevel))throw new Error('Choose a valid email confirmation level');
  const messageInput=context?.outreachDefault||input.messages;
  const config={qualificationVersion:4,companies:{researchPriority:priority,limit:integer(input.companies?.limit,3,1,10),queries:integer(input.companies?.queries,4,1,8)},
    buyers:{roles:list(input.buyers?.roles),confirmationLevel:input.buyers?.confirmationLevel==='provider_verified'?'provider_verified':'public_confirmed',confirmContacts:input.buyers?.confirmContacts===true,confirmPhone:input.buyers?.confirmPhone===true,enrich:input.buyers?.confirmContacts===true},triggers:{minimumScore:minimum,maxEvidenceAgeDays:integer(input.triggers?.maxEvidenceAgeDays,90,1,365)},
    messages:{subject:text(messageInput?.subject,500),body:text(messageInput?.body,12000),followup:text(input.messages?.followup,6000)},
    crm:{saveQualified:true},delivery:{verifyEmails:true,dailyLimit:integer(input.delivery?.dailyLimit,5,1,50),frequency:input.delivery?.frequency==='weekly'?'weekly':'daily',timezone:text(input.delivery?.timezone||'UTC',80),sendWindowStart:text(input.delivery?.sendWindowStart||'09:00',5),sendWindowEnd:text(input.delivery?.sendWindowEnd||'17:00',5),workingDays:[1,2,3,4,5],maxFollowups:input.messages?.followup?1:0}};
  try{new Intl.DateTimeFormat('en',{timeZone:config.delivery.timezone});}catch{throw new Error('Choose a valid timezone');}
  if(!/^([01]\d|2[0-3]):[0-5]\d$/.test(config.delivery.sendWindowStart)||!/^([01]\d|2[0-3]):[0-5]\d$/.test(config.delivery.sendWindowEnd)||config.delivery.sendWindowStart>=config.delivery.sendWindowEnd)throw new Error('Choose a sending window with end after start');
  const allowed=new Set(['firstName','company','sender','offer','evidenceUrl',...(context?.outreachDefault?defaultMessageFields:[])]);
  for(const value of Object.values(config.messages))for(const match of value.matchAll(/\{\{([^}]+)\}\}/g))if(!allowed.has(match[1]))throw new Error(`Unknown message placeholder: ${match[1]}`);
  return config;
}
export function stageSnapshot(stage,context,config){
  const index=WORKFLOW_STAGES.indexOf(stage);if(index<0)throw new Error('Unknown workflow stage');
  return {stage,context,...(index>=2?{qualification:{version:config.qualificationVersion,priority:config.companies.researchPriority,...config.triggers}}:{}),settings:Object.fromEntries(WORKFLOW_STAGES.slice(0,index+1).filter(k=>config[k]).map(k=>[k,config[k]]))};
}
export async function approvalStatus(context,config,approvals={}){
  const stages=[];for(const stage of WORKFLOW_STAGES){const hash=await fingerprint(stageSnapshot(stage,context,config));stages.push({stage,approved:approvals[stage]?.hash===hash,hash,approvedAt:approvals[stage]?.at||null});}return stages;
}
export function setupBlockers(context,config){
  const gaps=[];if(context.outreachLanguage&&context.outreachLanguage!=='en')gaps.push('Automatic template generation currently uses English. Use reviewed translated messages in a manual flow, or choose English before approving automatic generation.');if(!context.profileApproved)gaps.push('Approve the company profile');if(!context.strategyApproved)gaps.push('Approve the market strategy');
  if(!text(context.profile?.companyName)||!text(context.profile?.priorityOffers)||!text(context.profile?.targetMarkets))gaps.push('Complete company name, priority offer and target markets');
  if(config.companies.researchPriority!=='lookalike'&&!context.signals.some(x=>x.active===true))gaps.push('Activate at least one buying signal');
  if(config.companies.researchPriority==='lookalike'&&!context.profile?.referenceSimilarityModel)gaps.push('Activate an evidence-backed reference customer model for Lookalike');
  if(!config.buyers.roles.length)gaps.push('Choose buyer roles');
  const brain=globalThis.LeadIntelCompanyBrain;
  const conflicts=brain?.strategyConflicts?.(context.profile,context.signals)||[];
  if(conflicts.length)gaps.push('Resolve conflicting strategy exclusions and signals');
  if((brain?.unrelatedSignals?.(context.profile,context.signals)||[]).length)gaps.push('Review signals that do not match the approved offer');
  if((brain?.unrelatedBuyerRoles?.(context.profile,context.icps)||[]).length)gaps.push('Review buyer roles that do not match the approved customer profile');
  if(!config.messages.subject||!config.messages.body)gaps.push('Write and review the email template');
  return gaps;
}
export function renderWorkflowMessage(template,values){
  return template.replace(/\{\{(firstName|company|sender|offer|evidenceUrl)\}\}/g,(_,key)=>{const value=text(values[key],2000);if(!value)throw new Error(`Missing message value: ${key}`);return value;});
}
const defaultMessageFields=['buyerName','buyerCompany','buyerRole','sellerWebsite','senderLinkedInUrl','senderFullName','senderFirstName','senderName','senderCompany','recipientCompany','verifiedProjectOrExpansion','supportedBenefit','fitScore','calendly','development','verifiedProject','verifiedMilestone','projectMilestone','subjectProject','difference','approach','proof','meetingValue','nextAction','target','problem','value','developmentContext','roleQuestion','milestoneContext','deliveryChallenge','experienceAndApproach','serviceOutcome','referenceInvitation','friendlyOpening','friendlyExperience','friendlyBenefit','friendlyReferences','meetingFormat','referral','honestResearchOpening','honestBenefit','honestExperience','honestReferences','partnerType','serviceFocus','deliveryAngle','referenceUrl','planType','meetingData','outcomeSummary','senderRole'];
export function renderDefaultWorkflowMessage(context,candidate){
 if(context.outreachLanguage&&context.outreachLanguage!=='en')throw Error('Translate and review this message before manual delivery; automatic generation requires English.');
 const template=context.outreachDefault;if(!template)throw Error('No saved default template');
 const known=new Set([...defaultMessageFields,'firstName','company','sender','offer']);
 for(const pattern of [template.subject,template.body])for(const match of pattern.matchAll(/\{\{([^}]+)\}\}/g))if(!known.has(match[1]))throw Error('Unknown default template field: '+match[1]);
 const events=freshEvidence(candidate,365).map(e=>({e,event:MessageFacts.event(e.text||e.description||e.title)})).filter(row=>row.event);
 const event=events[0],trigger=event?{url:event.e.url,verification:'source_verified',title:event.e.title||'',summary:event.event,excerpt:event.event}:null;
 if(!trigger&&/\{\{(?:verifiedProject|verifiedMilestone|verifiedProjectOrExpansion|development|projectMilestone|milestoneContext|subjectProject)\}\}/.test(template.subject+' '+template.body))throw Error('Default template requires a verified event for this contact.');
 const studio=Studio.normalize({mode:template.id,myTemplates:{[template.id]:template},essentials:context.messageEssentials});
 const draft=MessageEditor.tailor(studio,{channel:'email',requireTemplateValues:true,buyerCompany:candidate.company,buyerName:candidate.contact.name,firstName:candidate.contact.first_name||String(candidate.contact.name||'').split(' ')[0],buyerRole:candidate.contact.title||'',fitScore:candidate.fitScore??candidate.score?.total,sellerWebsite:context.website,senderLinkedInUrl:context.senderLinkedInUrl,trigger});
 if(/\{\{|\[(?:Add |link|reference)/i.test(draft.subject+' '+draft.message))throw Error('Complete default template fields before delivery.');
 if(!Studio.validSubject(draft.subject))throw Error('Default subject must be at most 60 characters.');
 return {subject:draft.subject,body:draft.message,templateId:template.id,templateSavedAt:template.savedAt};
}
export function freshEvidence(candidate,days,now=new Date()){
  return (candidate.evidence||[]).filter(item=>{const date=new Date(item.date);const age=now-date;return Number.isFinite(date.getTime())&&age>=0&&age<=days*86400000&&/^https?:\/\//.test(item.url||'');});
}
