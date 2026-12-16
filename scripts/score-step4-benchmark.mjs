#!/usr/bin/env node
// Step 4 benchmark scorer (operating manual §5).
//
// Scores one exported Companies list (CSV from "Download CSV") against a frozen
// comparator file in docs/benchmarks/. The comparator file is read as-is and is
// never modified here, so the benchmark set and the code stay in separate PRs.
//
//   node scripts/score-step4-benchmark.mjs docs/benchmarks/ercon-denmark-step4-2026-12-03.md export.csv
//   node scripts/score-step4-benchmark.mjs <benchmark.md> <export.csv> --json
//
// Reports:
//   kept recall       comparator targets in the exported list / comparator targets
//   excluded leaks    numbered or explicitly named exclusions that were kept
//   misses            targets the run did not keep, by tier
//   extras            kept companies outside the comparator: precision needs a
//                     manual fit check of each (the script never guesses fit)
// Raw recall needs the run's raw hits, which the export does not contain.

import { readFileSync } from 'node:fs';

const LEGAL = /\b(a\/s|as|aps|ab|oy|gmbh|ltd|limited|inc|sia|i\/s|k\/s|group|gruppen|danmark|denmark|norge|norway|sverige|sweden|entreprise|entreprenør|entreprenor)\b/g;

export function normName(value) {
  return String(value || '')
    .toLowerCase()
    .normalize('NFKD').replace(/\p{M}/gu, '')
    .replace(/ø/g, 'o').replace(/æ/g, 'ae').replace(/å/g, 'a')
    .replace(/\(.*?\)/g, ' ')
    .replace(/&/g, ' ')
    .replace(LEGAL, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function domainOf(value) {
  const text = String(value || '').trim().toLowerCase();
  const m = text.match(/(?:https?:\/\/)?(?:www\.)?([a-z0-9-]+(?:\.[a-z0-9-]+)+)/);
  if (!m) return '';
  const host = m[1];
  // Registrable part: last two labels (enough for .dk/.no/.se/.com targets).
  return host.split('.').slice(-2).join('.');
}

const PRESS = new Set(['dagensbyggeri.dk', 'byensejendom.dk', 'scrap.io', 'straye.no', 'bygg.no', 'skanska.com', 'building-supply.dk']);

// Exclusions need stricter identity matching than target aliases. Preserve
// foreign markets, qualifiers and business names such as "Stark Industries".
function namedKey(value) {
  return String(value || '').toLowerCase().normalize('NFC')
    .replace(/\ba\s*\/\s*s\b/g, 'as').replace(/&/g, ' og ')
    .replace(/[^\p{L}\d]+/gu, ' ').trim()
    .replace(/(?: (?:danmark|denmark|as|aps))+$/, '');
}

export function parseComparator(markdown) {
  const entries = [];
  const named = new Map();
  let tier = '';
  for (const line of markdown.split(/\r?\n/)) {
    // Only the two named lists in the written Danish exclusions are company
    // names. Other parentheses in the brief contain explanations and sources.
    if (/^-\s+Exclusions:/i.test(line)) {
      for (const group of line.matchAll(/(?:builders' merchants\s*\(|installation-only trades\s*\(electrical\/VVS:\s*)([^)]+)\)/gi)) {
        for (const name of group[1].split(',').map(s => s.trim())) {
          const key = namedKey(name);
          if (key) named.set(key, { id: 'named:' + key, name, key, named: true, exclusion: true });
        }
      }
      continue;
    }
    const heading = line.match(/^Tier\s+([A-Z])\b/);
    if (heading) { tier = heading[1]; continue; }
    const row = line.match(/^\|\s*(\d+)\s*\|\s*([^|]+?)\s*\|\s*([^|]*?)\s*\|\s*$/);
    if (!row || !tier) continue;
    const [, num, name, evidence] = row;
    // A struck entry ("**removed <date>**", e.g. a company that went bankrupt) no longer counts.
    if (/\*\*removed\b/i.test(evidence)) continue;
    const domains = [...evidence.matchAll(/\b([a-z0-9-]+\.(?:dk|no|se|fi|com|as|net|eu))\b/gi)]
      .map(m => domainOf(m[1])).filter(d => d && !PRESS.has(d));
    // A parenthesized alias ("KONCEPTHAL (TOTALHAL)") is a second matching key,
    // not noise: an export may carry the alternate name without the domain.
    const keys = [...new Set([normName(name),
      ...[...name.matchAll(/\(([^)]+)\)/g)].map(m => normName(m[1]))].filter(Boolean))];
    entries.push({
      id: Number(num), tier, name: name.trim(),
      key: normName(name), keys, domains: [...new Set(domains)],
      exclusion: /proposed\s+\*?\*?exclusion/i.test(evidence),
    });
  }
  return entries.concat([...named.values()]);
}

export function parseCsv(text) {
  const rows = []; let row = [], cell = '', quoted = false;
  const src = text.replace(/^﻿/, '');
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  const header = (rows.shift() || []).map(h => h.replace(/^'/, '').trim());
  const ci = header.findIndex(h => /^company$/i.test(h));
  const wi = header.findIndex(h => /^website$/i.test(h));
  if (ci < 0) throw new Error('Export has no "Company" column. Use Download CSV on the Companies list.');
  return rows.filter(r => r.some(c => c.trim()))
    .map(r => ({ company: (r[ci] || '').replace(/^'/, ''), website: wi >= 0 ? r[wi] || '' : '' }));
}

function matches(entry, kept) {
  if (entry.named) return namedKey(kept.company) === entry.key;
  const d = domainOf(kept.website);
  if (d && entry.domains.includes(d)) return true;
  const k = normName(kept.company);
  if (!k) return false;
  const wrap = s => ' ' + s + ' ';
  for (const key of entry.keys || [entry.key]) {
    if (!key) continue;
    if (k === key) return true;
    // Whole-word containment either way ("mt hojgaard" in "mt hojgaard holding").
    // The CONTAINED string carries the identity, so it must be long enough on
    // its own: "DS Gruppen" normalizes to "ds", which must not credit
    // "DS Flexhal" (a different company the comparator distinguishes).
    if (key.length >= 3 && wrap(k).includes(wrap(key))) return true;
    if (k.length >= 3 && wrap(key).includes(wrap(k))) return true;
  }
  return false;
}

export function score(comparator, kept) {
  const targets = comparator.filter(e => !e.exclusion);
  const used = new Set();
  const hit = [];
  for (const entry of comparator) {
    const idx = kept.findIndex((k, i) => !used.has(i) && matches(entry, k));
    if (idx >= 0) { used.add(idx); hit.push({ entry, kept: kept[idx] }); }
  }
  const hitTargets = hit.filter(h => !h.entry.exclusion);
  const leaks = hit.filter(h => h.entry.exclusion);
  const hitIds = new Set(hit.map(h => h.entry.id));
  const misses = targets.filter(e => !hitIds.has(e.id));
  const extras = kept.filter((_, i) => !used.has(i));
  const byTier = {};
  for (const e of targets) {
    byTier[e.tier] ??= { targets: 0, kept: 0 };
    byTier[e.tier].targets++;
    if (hitIds.has(e.id)) byTier[e.tier].kept++;
  }
  return {
    keptCount: kept.length,
    targetCount: targets.length,
    keptRecall: targets.length ? hitTargets.length / targets.length : 0,
    byTier,
    hits: hitTargets.map(h => ({ id: h.entry.id, tier: h.entry.tier, name: h.entry.name, as: h.kept.company })),
    leaks: leaks.map(h => ({ id: h.entry.id, name: h.entry.name, as: h.kept.company })),
    misses: misses.map(e => ({ id: e.id, tier: e.tier, name: e.name })),
    extras: extras.map(k => ({ company: k.company, website: k.website })),
  };
}

function report(r) {
  const pct = n => Math.round(n * 100) + '%';
  const out = [];
  out.push(`Kept companies: ${r.keptCount}`);
  out.push(`Kept recall: ${r.hits.length}/${r.targetCount} = ${pct(r.keptRecall)}`);
  out.push('By tier: ' + Object.entries(r.byTier).map(([t, v]) => `${t} ${v.kept}/${v.targets}`).join(' · '));
  out.push(`Exclusions kept (should be 0): ${r.leaks.length}` + (r.leaks.length ? ' — ' + r.leaks.map(l => l.name).join(', ') : ''));
  out.push('');
  out.push('Found:'); for (const h of r.hits) out.push(`  #${h.id} [${h.tier}] ${h.name}` + (h.as !== h.name ? `  (as "${h.as}")` : ''));
  out.push('Missed:'); for (const m of r.misses) out.push(`  #${m.id} [${m.tier}] ${m.name}`);
  out.push(`Outside the comparator (${r.extras.length}) — check each for fit to get precision:`);
  for (const e of r.extras) out.push(`  ${e.company}${e.website ? '  ' + e.website : ''}`);
  return out.join('\n');
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [bench, csvPath] = process.argv.slice(2).filter(a => !a.startsWith('--'));
  if (!bench || !csvPath) {
    console.error('Usage: node scripts/score-step4-benchmark.mjs <benchmark.md> <export.csv> [--json]');
    process.exit(2);
  }
  const comparator = parseComparator(readFileSync(bench, 'utf8'));
  if (!comparator.length) { console.error('No comparator rows found in ' + bench); process.exit(2); }
  const result = score(comparator, parseCsv(readFileSync(csvPath, 'utf8')));
  console.log(process.argv.includes('--json') ? JSON.stringify(result, null, 2) : report(result));
}
