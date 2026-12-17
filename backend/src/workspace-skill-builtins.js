// Stable identifiers are part of saved attribution. Bump revisions if guidance changes.
const methods = [
 ['Storytelling', 'Build a short story around a real customer problem.',
  'Start with the recipient’s situation and goal. Show the obstacle, a decision and the next step. Use only supplied events and results. If there is no documented story, pose a clearly hypothetical scenario.'],
 ['Ethical persuasion', 'Connect an audience need to a credible benefit.',
  'Lead with the recipient’s stated priority. Link one benefit to supplied evidence. Address a likely hesitation as a question, without inventing urgency, proof or testimonials. Preserve the reader’s freedom to decline.'],
 ['Negotiation questions', 'Turn pressure into a practical conversation.',
  'Acknowledge the other person’s constraints. Replace a demand with a short, open question about priorities or trade-offs. Never promise concessions, discounts or terms.'],
 ['Clear next step', 'Make the requested action easy to understand.',
  'Remove competing requests. End with one concrete, low-effort next step that fits the approved goal. Preserve required wording, dates, links, sign-off and contact information.']
];
export const builtInSkills = methods.map(([title,description,markdown],i)=>({
 id:'05eefaae-7f57-4212-aad4-00000000000'+(i+1),title,description,markdown,
 revision:1,enabled:true,status:'Ready',builtIn:true,coverage:{},total:1,completed:1
}));
export function builtInPackage(row){
 const {title,description,markdown}=row;
 return {title,format:'writing-method',files:{'SKILL.md':'# '+title+'\n\n'+markdown+'\n'},
  modules:[{id:'instructions',title,purpose:description,markdown,triggers:[]}]};
}
