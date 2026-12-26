// Offline comparison for ONE company, workspace and seller offer. The caller
// supplies the saved read records and reviewed predicate wording for that offer.
// A bare condition with no supported wording remains unclear.
import {fold} from '../../scripts/scout-shadow/scout-v011/evidence-text.mjs';

const referenceFields = new Set(['employees','headcount','turnover','revenue','annualrevenue','employeecount']);
const attributionRisk = /["“”„«»]|^\s*>|testimonial|customer (?:story|quote)|kundeudtalelse|kundenstimme|kundenzitat|case study|tidligere|ehemalig|formerly|previous projects|frühere projekte|historik|project archive/imu;
const normalized = text => fold(text).replace(/[.!]$/u,'');
const validText = (s,max) => typeof s==='string' && s.trim().length>0 && s.length<=max && !/[\r\n]/.test(s);
const fieldKey = v => fold(v).replace(/[ _-]/g,'');

function compile(conditions) {
  if (!Array.isArray(conditions) || conditions.length>100) throw TypeError('Expected up to 100 conditions');
  const ids = new Set();
  return conditions.map(c=>{
    if (!validText(c?.id,80) || ids.has(fold(c.id)) || !validText(c.label,300) ||
        (c.mandatory!==undefined && typeof c.mandatory!=='boolean') ||
        (c.referenceOnly!==undefined && typeof c.referenceOnly!=='boolean'))
      throw TypeError('Invalid or duplicate condition');
    ids.add(fold(c.id));
    const phrases = new Map();
    for (const [status,values] of [['met',c.met],['not_met',c.notMet]]) {
      if (values===undefined) continue;
      if (!Array.isArray(values) || values.length>80) throw TypeError('Invalid condition phrases');
      for (const phrase of values) {
        if (!validText(phrase,360) || !normalized(phrase) || phrases.has(normalized(phrase)))
          throw TypeError('Invalid or ambiguous condition phrase');
        phrases.set(normalized(phrase),status);
      }
    }
    const advisory = c.referenceOnly || [c.field,c.id,c.label].some(v=>referenceFields.has(fieldKey(v)));
    return {id:c.id,label:c.label,mandatory:!advisory && c.mandatory!==false,phrases};
  });
}

function host(url) {
  try {
    const u = new URL(url);
    if (!['https:','http:'].includes(u.protocol) || u.username || u.password || u.port) return '';
    return u.hostname.replace(/^www\./,'');
  } catch { return ''; }
}

// The list runner persists a completed page_read receipt, while normalized
// evidence records use sourceRead. An explicit refusal always wins.
function readConfirmed(p,company) {
  if (!p || p.blocked || p.stale || p.sourceRead===false || (p.company && fold(p.company)!==company)) return false;
  if (p.receipt && (p.receipt.operation!=='page_read' || p.receipt.status!=='complete')) return false;
  if (p.sourceRead!==true && !p.receipt) return false;
  for (const status of [p.status,p.metadata?.statusCode])
    if (status!=null && !(status>=200 && status<300)) return false;
  if (p.metadata?.sourceURL && p.metadata.sourceURL!==p.url) return false;
  return true;
}

// Index only complete first-party statements. Keep verbatim text separate from
// lookup keys. An explicit negative phrase is required for every negative result.
function indexStatements(pages,domain,company) {
  const index = new Map();
  let read = 0;
  for (const p of pages) {
    if (!validText(p?.url,2048) || host(p.url)!==domain || !readConfirmed(p,company) ||
        typeof p.text!=='string' || !p.text.trim() || p.text.length>100000 || attributionRisk.test(p.text)) continue;
    read++;
    const subjects = p.companyAuthored===true ? [company,'vi','wir','we'] : [company];
    for (const raw of p.text.split(/\r?\n|(?<=[.!?])\s+/u)) {
      const quote = raw.trim();
      if (!quote || quote.length>600) continue;
      const line = normalized(quote);
      const subject = subjects.find(s=>line.startsWith(s+' '));
      if (!subject) continue;
      const predicate = line.slice(subject.length+1);
      const proof = {quote,url:p.url};
      const current = index.get(predicate);
      // One reproducible witness per phrase, independent of input order.
      if (!current || p.url<current.url || (p.url===current.url && quote<current.quote)) index.set(predicate,proof);
    }
  }
  return {index,read};
}

function assess({id,label,mandatory,phrases},saved) {
  const evidence = [];
  for (const [phrase,status] of phrases) {
    const proof = saved?.index.get(phrase);
    if (proof) evidence.push({...proof,status});
  }
  const outcomes = new Set(evidence.map(e=>e.status));
  const status = outcomes.size===1 ? evidence[0].status : 'unclear';
  let reason;
  if (!saved) reason='Not processed';
  else if (!phrases.size) reason='No reviewed wording for this condition';
  else if (!saved.read) reason='No eligible saved page was readable';
  else if (outcomes.size>1) reason='Conflicting statements on saved pages';
  else if (!evidence.length) reason='No explicit statement on the saved pages';
  else reason=status==='met'?'Explicit supporting statement':'Explicit contrary statement';
  return {id,label,mandatory,status,reason,evidence};
}

export function companyVerdict({company,domain,pages=[],conditions,processed,stopReason}={}) {
  if (typeof processed!=='boolean') throw TypeError('Supply explicit processed state');
  if (!validText(company,180) || !validText(domain,253) || !/^[a-z0-9.-]+$/i.test(domain) ||
      !domain.includes('.') || !host('https://'+domain)) throw TypeError('Invalid company or domain');
  if (!Array.isArray(pages) || pages.length>100) throw RangeError('Expected up to 100 saved pages');
  const rules = compile(conditions);
  const saved = processed ? indexStatements(pages,host('https://'+domain),fold(company)) : null;
  const checks = rules.map(rule=>assess(rule,saved));
  const result = (status,reason) => ({company,domain,status,reason,conditions:checks});
  if (!processed) return result('not_processed',validText(stopReason,400)?stopReason:'Company evaluation did not start');
  const required = checks.filter(c=>c.mandatory);
  if (!required.length) return result('unresolved','No mandatory conditions supplied');
  const ids = status => required.filter(c=>c.status===status).map(c=>c.id).join(', ');
  const failed = ids('not_met'), open = ids('unclear');
  if (failed) return result('rejected','Contrary evidence for '+failed);
  if (open) return result('unresolved','Missing or conflicting evidence for '+open);
  return result('matched','Every mandatory condition has supporting evidence');
}
