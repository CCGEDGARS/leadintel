#!/usr/bin/env node
// Offline kept-list comparison. This never runs Scout or assigns commercial fit.
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {parseCsv, score} from './score-step4-benchmark.mjs';

const offers = ['workforceRental', 'steelManufacturing'];
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const ratio = (count, total) => total ? count / total : null;

function host(value) {
  const raw = value.trim();
  if (!raw || /[\s\\]/u.test(raw)) return '';
  try {
    const url = new URL(/^https?:\/\//i.test(raw) ? raw : 'https://' + raw);
    if (url.username || url.password || url.port || !url.hostname.includes('.')) return '';
    const site = url.hostname.replace(/^www\./, '').replace(/\.$/, '');
    if (site.length > 253 || !site.includes('.') || /^\d+(?:\.\d+)+$/.test(site)) return '';
    return site.split('.').every(label => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label)) ? site : '';
  } catch { return ''; }
}

function reference(data) {
  if (data?.version !== 'dk-offers-v1' || !Array.isArray(data.companies) ||
      !data.companies.length || data.companies.length > 100)
    throw Error('Benchmark requires dk-offers-v1 and 1–100 companies.');
  const sites = new Map(), ids = new Set(), primaryByHost = new Map();
  for (const row of data.companies) {
    const site = typeof row?.website === 'string' && host(row.website);
    if (!site || !Number.isSafeInteger(row.id) || row.id < 1 || ids.has(row.id) ||
        sites.has(site) || typeof row.company !== 'string' || !row.company.trim() ||
        offers.some(key => !['yes','no',null].includes(row[key])))
      throw Error('Invalid benchmark identity, duplicate or label at row ' + (sites.size + 1));
    const {aliases = []} = row;
    if (!Array.isArray(aliases)) throw Error('Expected an aliases list for benchmark ID ' + row.id);
    // Register primary hosts and aliases together so collisions fail in either order.
    for (const address of [row.website, ...aliases]) {
      const key = typeof address === 'string' && host(address);
      if (!key || primaryByHost.has(key))
        throw Error('Invalid or duplicate benchmark website or alias for ID ' + row.id);
      primaryByHost.set(key, site);
    }
    sites.set(site,row);
    ids.add(row.id);
  }
  return {sites, primaryByHost};
}

// The general export parser accepts name-only historical lists. This comparison
// requires one website column and complete rows, including quoted multiline fields.
function exportRows(input) {
  const text = input.toString().replace(/^\uFEFF/, '');
  const cell = /("(?:[^"]|"")*"|[^,"\r\n]*)(,|\r\n?|\n|$)/y;
  const header = [];
  let width = 0, fields = 0;
  while (cell.lastIndex < text.length) {
    const match = cell.exec(text);
    if (!match) throw Error('Malformed CSV export.');
    const [, value, separator] = match;
    if (!width) header.push(value.replace(/^"|"$/g,'').replace(/^'/,'').trim().toLowerCase());
    fields++;
    if (separator === ',') {
      if (cell.lastIndex < text.length) continue;
      fields++; // Last cell is empty and the file has no final newline.
    }
    if (!width) {
      if (['company','website'].some(key => header.filter(h => h === key).length !== 1))
        throw Error('Export must contain exactly one Company and one Website column.');
      width = fields;
    } else if (fields !== width && !(fields === 1 && !value.trim())) {
      throw Error('Incomplete CSV export row.');
    }
    fields = 0;
  }
  if (!width) throw Error('Empty CSV export.');
  return parseCsv(text);
}

function evaluate({sites, primaryByHost}, input, offer) {
  const rows = exportRows(input), seen = new Set();
  const kept = [], outside = [], invalid = [], duplicates = [];
  for (const row of rows) {
    const address = host(row.website);
    const site = primaryByHost.get(address) ?? address;
    if (!site) { invalid.push(row); continue; }
    if (seen.has(site)) { duplicates.push(row); continue; }
    seen.add(site);
    const ref = sites.get(site);
    if (!ref) { outside.push(row); continue; }
    if (ref[offer] !== null) kept.push({company:String(ref.id)});
  }

  // Resolve exact hosts first. Feed stable IDs to the shared scorer so fuzzy
  // name containment cannot match a subsidiary or credit a different company.
  const comparator = [], pending = [];
  for (const [site,row] of sites) {
    const entry = {id:row.id, name:row.company, website:site};
    if (row[offer] === null) pending.push({...entry, kept:seen.has(site)});
    else comparator.push({...entry, named:true, key:String(row.id), tier:offer, exclusion:row[offer]==='no'});
  }
  const {hits, leaks, misses, targetCount} = score(comparator, kept);
  const judged = hits.length + leaks.length;
  const details = list => list.map(({id,name})=>({id,name}));
  return {
    exportSha256:digest(input), exportedRows:rows.length, uniqueSites:seen.size,
    confirmedYes:targetCount, confirmedNo:comparator.length-targetCount,
    keptRecall:ratio(hits.length,targetCount), judgedPrecision:ratio(hits.length,judged),
    judgedShare:ratio(judged,seen.size+invalid.length),
    hits:details(hits), leaks:details(leaks), misses:details(misses),
    pending, outside, invalid, duplicates
  };
}

export function scoreOffers(data, workforceCsv, steelCsv) {
  const benchmark = reference(data);
  return {
    version:data.version, benchmarkSha256:digest(JSON.stringify(data)),
    workforceRental:evaluate(benchmark,workforceCsv,offers[0]),
    steelManufacturing:evaluate(benchmark,steelCsv,offers[1])
  };
}

function summary(name,r) {
  const pct = n => n === null ? 'unscored' : (100*n).toFixed(1)+'%';
  return [
    name+' · kept recall '+pct(r.keptRecall)+' · judged precision '+pct(r.judgedPrecision)+' · judged share '+pct(r.judgedShare),
    '  Hits '+r.hits.length+'/'+r.confirmedYes+' · absent '+r.misses.length+
      ' · exclusions kept '+r.leaks.length+'/'+r.confirmedNo+' · pending labels '+r.pending.length,
    '  Outside '+r.outside.length+' · invalid '+r.invalid.length+' · duplicate sites '+r.duplicates.length,
    '  Export SHA-256 '+r.exportSha256
  ].join('\n');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const [file,w,s,flag,...extra] = process.argv.slice(2);
    const sitesOnly = w === '--sites' && !s;
    if (!file || extra.length || (!sitesOnly && (!w || !s || flag && flag !== '--json')))
      throw Error('Usage: node scripts/score-step4-denmark-offers.mjs labels.json ( --sites | workforce.csv steel.csv [--json] )');
    const data = JSON.parse(readFileSync(file,'utf8'));
    if (sitesOnly) console.log(JSON.stringify({onlySites:[...reference(data).sites.keys()]},null,2));
    else {
      const result = scoreOffers(data,readFileSync(w),readFileSync(s));
      if (flag) console.log(JSON.stringify(result,null,2));
      else {
        console.log('Denmark · '+result.version+' · benchmark SHA-256 '+result.benchmarkSha256);
        console.log(summary('Workforce rental',result.workforceRental));
        console.log(summary('Steel manufacturing',result.steelManufacturing));
        console.log('Absence from a kept export does not establish rejection. Review unjudged rows with --json.');
      }
    }
  } catch (error) { console.error(error.message); process.exitCode = 2; }
}
