// One authorized batch of saved project pages. No global entity resolution,
// provider calls, writes or automatic prospect qualification.
import {caution} from '../../scripts/scout-shadow/scout-v011/evidence-text.mjs';

const roles = {
  owner: ['bygherre','bauherr','project owner','client'],
  main_contractor: ['hovedentreprenør','totalentreprenør','generalunternehmer','generalübernehmer','main contractor','general contractor'],
  engineer: ['rådgivende ingeniør','ingeniør','ingenieurbüro','fachplaner','engineering consultant','engineering company'],
  steel_supplier: ['stålleverandør','stålkonstruktionsleverandør','stahllieferant','stahlbauer','steel supplier','steel package supplier'],
  installer: ['montageentreprenør','montagefirma','montageunternehmen','installation contractor','installer'],
  project_management: ['projektledelse','projektleitung','project management'],
  procurement: ['indkøbsansvarlig','beschaffung','procurement responsibility'],
  specification: ['teknisk specifikation','technische spezifikation','technical specification']
};
const normal = value => value.normalize('NFC').trim().replace(/\s+/gu,' ').toLowerCase();
const labels = new Map(Object.entries(roles).flatMap(([role,words])=>words.map(word=>[word,role])));
const questions = {
  main_contractor: ['steelManufacturing','Who awards the fabricated steel package, and is it still open?'],
  steel_supplier: ['steelManufacturing','Does this supplier outsource fabrication when capacity is tight?'],
  installer: ['workforceRental','Does the installation team use external crews during peak work?'],
  procurement: ['steelManufacturing','Does this procurement remit cover external steel fabrication?']
};

// Keep legal forms in the identity. Reject compound lists and unknown names.
// Unverified name matches must never merge customers or separate projects.
const legal = /\s(?:A\/S|ApS|P\/S|GmbH|AG|KG|UG|Ltd|Limited|LLC|Inc|PLC|AB|AS|SIA|BV|Oy)(?=\s|$)/gu;
function company(value) {
  const name = value.trim().replace(/\.$/,'');
  if (name.length > 100 || !/^[\p{Lu}\d][\p{L}\p{M}\d&'’ .\-/]+$/u.test(name)) return;
  const forms = [...name.matchAll(legal)];
  if (forms.length !== 1 || !name.endsWith(forms[0][0])) return;
  if (/\b(?:ikke|tidligere|mulig|søges|forventet|eller|og|nicht|ehemalig|oder|und|former|possible|potential|pending|or|and|not|proposed|maybe|no|tbc)\b/iu.test(name)) return;
  return name;
}

function claim(quote) {
  if (caution(quote)) return;
  const line = quote.replace(/\.$/,'');
  const label = line.match(/^([^:]+):\s*(.+)$/u);
  if (label) return {role:labels.get(normal(label[1])), name:company(label[2])};
  const appointment = line.match(/^(.+?)\s+(?:har valgt|har udpeget|beauftragte|appointed|hired)\s+(.+?)\s+(?:som|als|as)\s+(.+)$/iu);
  if (appointment) {
    const from = company(appointment[1]), name = company(appointment[2]);
    if (from && name && normal(from)!==normal(name))
      return {from,name,role:labels.get(normal(appointment[3]))};
    return;
  }
  const assignment = line.match(/^(.+?)\s+(?:er|ist|is)\s+(?:(?:the|der|die)\s+)?(.+)$/iu);
  if (assignment) return {name:company(assignment[1]),role:labels.get(normal(assignment[2]))};
}

function source(value) {
  try {
    const url = new URL(value);
    if (['http:','https:'].includes(url.protocol) && !url.username && !url.password) return url.href;
  } catch { /* malformed saved URL */ }
}

export function projectGraph(pages) {
  if (!Array.isArray(pages) || pages.length > 100) throw new RangeError('Supply up to 100 saved pages.');
  const projects = new Map(), companies = new Map(), participations = new Map(), contracts = new Map();
  const skipped = [], leads = [];
  function participant(project,name) {
    const key = JSON.stringify([project,normal(name)]);
    if (!companies.has(key)) companies.set(key,{id:'c'+companies.size,name});
    return companies.get(key).id;
  }
  function record(collection,edge,evidence) {
    const key = JSON.stringify(edge);
    if (!collection.has(key)) collection.set(key,{...edge,evidence:[]});
    const quotes = collection.get(key).evidence;
    if (!quotes.some(e=>e.quote===evidence.quote && e.url===evidence.url)) quotes.push(evidence);
  }

  for (const [index,page] of pages.entries()) {
    const url = source(page?.url);
    const text = page?.text || page?.body;
    if (!url || typeof text !== 'string' || !text.trim() || text.length > 64000) {
      skipped.push({index,reason:!url?'invalid_source':'missing_or_oversize_text'});
      continue;
    }
    let project, scoped = false, found = false;
    const headingPattern = /^(?:projekt|project|bauvorhaben)\s*:(.*)$/iu;
    const title = typeof page.title === 'string' ? page.title.trim() : '';
    const content = title.length <= 160 && !/[\r\n]/.test(title) && headingPattern.test(title) &&
      !text.split(/\r\n?|\n/u).some(line=>headingPattern.test(line.trim()))
      ? title+'\n'+text : text;
    // Preserve verbatim evidence including internal whitespace.
    for (const raw of content.split(/\r\n?|\n|(?<=[.!?])\s+(?=[\p{Lu}\d])/u)) {
      const quote = raw.trim();
      const heading = quote.match(headingPattern);
      if (heading) {
        project = undefined;
        const name = heading[1].trim();
        if (!name || name.length>140) continue;
        const key = JSON.stringify([url,normal(name)]);
        if (!projects.has(key)) projects.set(key,{id:'p'+projects.size,name,url});
        project = projects.get(key).id;
        scoped = true;
        continue;
      }
      if (!project || !quote || quote.length>320) continue;
      const match = claim(quote);
      if (!match?.role || !match.name) continue;
      const role = match.role, evidence = {quote,url};
      const from = match.from && participant(project,match.from);
      const to = participant(project,match.name);
      record(participations,{project,company:to,role},evidence);
      if (from) record(contracts,{project,from,to,role},evidence);
      found = true;
    }
    if (!found) skipped.push({index,reason:scoped?'no_explicit_role':'no_project_heading'});
  }
  for (const {project,company,role} of participations.values()) {
    if (!questions[role]) continue;
    const [topic,question] = questions[role];
    leads.push({project,company,role,topic,question});
  }
  return {projects:[...projects.values()], companies:[...companies.values()],
    participations:[...participations.values()], contracts:[...contracts.values()], questions:leads, skipped};
}
