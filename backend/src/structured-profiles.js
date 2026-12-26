// Offline only. Caller supplies the permitted visible text and metadata from
// the SAME saved response. Never resolve a URL or load a remote JSON-LD context.
import '../../customer/discovery-engine.js';
const D = globalThis.LeadIntelDiscovery;
const many = v => Array.isArray(v) ? v : v == null ? [] : [v];
const string = v => typeof v === 'string' ? v.trim() : '';
const key = v => string(v).normalize('NFC').replace(/\s+/gu,' ').toLowerCase();
const schema = /^https?:\/\/schema\.org\//i;
const is = (node,type) => many(node?.['@type']).some(t=>string(t).replace(schema,'')===type);
const grammar = {
  da: ['P er T hos C','P arbejder som T hos C','P er hos C T','Hos C er P T','P, T hos C'],
  de: ['P ist T bei C','P arbeitet als T bei C','P ist bei C T','Bei C ist P T','P, T bei C'],
  en: ['P is T at C','P is the T at C','P works as T at C','P, T at C']
};
const excluded = /skrevet af|written by|verfasst von|frühere|tidligere|fratrådt|forladt|kunde(?:r|historie)?\b|leverandør|udtalels|rådgiv|forfatter|prisvinder|ehemalig|ausgeschieden|kund(?:e|en|in)\b|lieferant|berater|autor\b|preisträger|testimonial|former|customer|supplier|advis[eo]r|author|award winner|no longer|retired/iu;

function blocks(jsonLd,html) {
  const values = many(jsonLd).slice();
  if (typeof html==='string') {
    if (html.length>2000000) return [];
    const scripts = /<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi;
    for (const [,attributes,body] of html.replace(/<!--[\s\S]*?-->/g,'').matchAll(scripts)) {
      if (/\stype\s*=\s*(?:"application\/ld\+json"|'application\/ld\+json'|application\/ld\+json(?=\s|$))/i.test(attributes))
        values.push(body);
      if (values.length>64) return [];
    }
  }
  if (values.length>64) return [];
  const result = [];
  let size = 0;
  for (const value of values) {
    const raw = typeof value==='string' ? value : JSON.stringify(value);
    if (!raw) continue;
    size += raw.length;
    if (size>256000) return [];
    try { result.push(...many(JSON.parse(raw))); } catch { return []; }
  }
  return result;
}

function candidates(roots) {
  const nodes = [], ids = new Map(), employees = new Map(), profiles = new Set(), excludedIds = new Set();
  function visit(node,depth) {
    if (!node || typeof node!=='object') return;
    if (depth>16 || nodes.length>=1000) throw RangeError('Metadata exceeds local graph limits');
    const context = node['@context'];
    if (context!==undefined && !/^https?:\/\/schema\.org\/?$/i.test(string(context)))
      throw Error('Unsupported JSON-LD context');
    nodes.push(node);
    const id = string(node['@id']);
    if (id && Object.keys(node).length>1) {
      if (ids.has(id)) throw Error('Ambiguous JSON-LD identifier');
      ids.set(id,node);
    }
    for (const value of Object.values(node)) for (const child of many(value)) visit(child,depth+1);
  }
  for (const root of roots) visit(root,0);
  const resolve = v => ids.get(string(v?.['@id'])) || v;
  const top = roots.flatMap(n=>[n,...many(n?.['@graph'])]).map(resolve);
  for (const node of nodes) {
    for (const field of ['author','reviewedBy','creator','contributor','supplier','customer'])
      for (const ref of many(node[field])) excludedIds.add(resolve(ref));
    if (is(node,'ProfilePage')) {
      const main = many(node.mainEntity);
      if (main.length===1 && is(resolve(main[0]),'Person')) profiles.add(resolve(main[0]));
    }
    if (is(node,'Organization')) {
      for (const ref of many(node.employee)) {
        const employee = resolve(ref);
        if (!is(employee,'Person')) continue;
        if (!employees.has(employee)) employees.set(employee,[]);
        employees.get(employee).push(node);
      }
    }
  }
  // With a ProfilePage, unrelated top-level people (authors, links) are not its subject.
  const subjects = nodes.some(n=>is(n,'ProfilePage')) ? profiles :
    new Set([...top.filter(n=>is(n,'Person')),...employees.keys()]);
  const rows = [];
  for (const subject of subjects) {
    if (excludedIds.has(subject) || subject.endDate || subject.deathDate || subject.award) continue;
    const person = string(subject.name) || [string(subject.givenName),string(subject.familyName)].join(' ').trim();
    const title = string(subject.jobTitle);
    const firms = [...many(subject.worksFor).map(resolve),...(employees.get(subject) || [])];
    if (!firms.length || !firms.every(f=>is(f,'Organization') && string(f.name))) continue;
    if (!person || person.length>100 || !D.scoutCommitteeName(person) || !title || title.length>90 ||
        !D.managementTitle(title) || excluded.test(title) || !/^[\p{L}][\p{L} &'’/–-]*$/u.test(title) ||
        /\b(?:at|hos|bei|from|formerly|nicht|ikke|not|advisor|consultant|konsulent|berater)\b/iu.test(title)) continue;
    rows.push({person,title,firms});
  }
  return rows;
}

export function structuredProfiles({text,sourceUrl,company,language,jsonLd,html}={}) {
  const lang = key(language).split(/[-_]/)[0];
  if (!Object.hasOwn(grammar,lang) || !string(company) || company.length>180 || !string(text) ||
      text.length>200000 || !string(sourceUrl) || /[\r\n|<>]/.test(company) || excluded.test(text)) return [];
  let rows;
  try {
    const url = new URL(sourceUrl);
    if (!/^https?:$/.test(url.protocol) || url.username || url.password) return [];
    rows = candidates(blocks(jsonLd,html));
  } catch { return []; } // Malformed or ambiguous saved metadata supplies no proof.
  if (!rows.length) return [];
  const evidence = new Map();
  for (const line of text.split(/\r?\n|(?<=[.!?])\s+/u)) {
    const sentence = line.trim();
    if (sentence.length>500 || /[?"“”„«»<>]/.test(sentence)) continue;
    evidence.set(key(sentence.replace(/[.!]$/,'')),sentence);
  }
  const result = new Map(), conflicts = new Set();
  for (const {person,title,firms} of rows) {
    const id = key(person);
    if (firms.some(f=>key(f.name)!==key(company)) || id===key(company)) { conflicts.add(id); continue; }
    const fields = {P:person,T:title,C:company};
    for (const format of [...grammar[lang],'P | T | C','P – T – C','P, T, C']) {
      const sentence = evidence.get(key(format.replace(/[PTC]/g,token=>fields[token])));
      if (!sentence) continue;
      // Keep the exact published spelling. Do not repair a partial name or title.
      if (!sentence.includes(person) || !sentence.includes(title)) continue;
      if (result.has(id) && result.get(id).title!==title) conflicts.add(id);
      result.set(id,{person,title,sentence,sourceUrl,status:'current',confidence:'high'});
      break;
    }
  }
  return [...result].filter(([id])=>!conflicts.has(id)).map(([,row])=>row);
}
