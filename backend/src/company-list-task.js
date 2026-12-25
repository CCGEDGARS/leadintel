// A list started from Ask LeadIntel (criteria.taskId) researches like a list started in Companies: Scout, contract
// winners, second tries and the $5 reasoning checkpoint (owner decision, 25 Dec 2026). Two kinds stay on the older,
// bounded route (no Scout, three AI web searches, a 45-minute window): lists saved before that decision, which keep
// the way they started, and lists of a workspace that allows free research only.
export const FULL_TASK_RESEARCH='full';
export const boundedTaskList=criteria=>Boolean(criteria?.taskId)&&criteria.taskResearch!==FULL_TASK_RESEARCH;
