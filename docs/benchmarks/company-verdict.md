# Company verdict · offline comparison

Evaluate **one seller offer and one company** per call, using pages already saved for that company in one authorized workspace. This module has no storage, network access, model calls or ranking. It never uses the current company score. Inputs must come from the same authorized research run. The caller verifies the company's domain, the workspace, page provenance and freshness before calling.

## Run a two-offer example

Run from the repository root with Node. The company and pages are invented.

```sh
node --input-type=module <<'JS'
import {companyVerdict} from './backend/src/company-verdict.js';
const input = {
  company:'Havnfixture ApS', domain:'havnfixture.example', processed:true,
  pages:[{
    url:'https://havnfixture.example/arbejde', sourceRead:true,
    text:'Havnfixture ApS udfører projekter i Danmark. Havnfixture ApS køber stålkonstruktioner fra eksterne værksteder.'
  }]
};
const market = {id:'dk', label:'Active in Denmark', met:['udfører projekter i Danmark']};
const steel = {id:'steel', label:'Buys external fabrication',
  met:['køber stålkonstruktioner fra eksterne værksteder'],
  notMet:['fremstiller alle stålkonstruktioner selv']};
const crews = {id:'crews', label:'Rents industrial crews',
  met:['lejer eksterne svejsere'], notMet:['bruger kun egne svejsere']};
for (const offer of [steel,crews]) {
  const result = companyVerdict({...input,conditions:[market,offer]});
  console.log(offer.id,result.status,result.reason);
}
JS
```

Expect steel to match and crews to remain unresolved. Run `node --test backend/test/company-verdict.test.mjs` for the regression cases.

## Evidence contract

- `processed` must be a boolean. Use false only if evaluation never started. Supply a short `stopReason`, for example a budget stop. A blocked or empty read after an attempt is processed and remains unresolved without evidence.
- Each condition needs a distinct `id` and a human-readable `label`. The two optional arrays `met` and `notMet` contain **reviewed complete predicates**, in the page language, after the subject. Variants within each array are alternatives. Never insert a category keyword or a model verdict in place of a predicate. Missing wording stays unclear.
- The module matches whole statements after normalizing case, Unicode, spaces and final full stops or exclamation marks. It preserves the exact original wording and source URL in `evidence`. A subject must be the full company name. Only set `companyAuthored:true` on an explicitly verified company-authored passage to also allow Vi, Wir or We. A site may publish customer quotations or group material. Host ownership alone does not establish authorship.
- Pages need an exact first-party host (optional www), visible `text`, and `sourceRead:true` or a completed `page_read` receipt. Exclude stale pages upstream or mark them `stale:true`. A failed receipt, explicit refusal, conflicting domain or blocked page cannot establish an outcome. No retries. Statements within quotations or on pages flagged as testimonials or historical material may be omitted conservatively.
- Every condition returns `met`, `not_met` or `unclear`, a reason and an array of evidence. A missing quote has an empty array. Conflicting statements retain both sides and stay unclear. One deterministic witness per matching phrase is enough.
- All mandatory conditions must be met to match. One uncontradicted mandatory failure rejects. Otherwise the result is unresolved. A condition defaults to mandatory. Use `mandatory:false` or `referenceOnly:true` for preferences. Map official size keys to `field:'employees'` or `field:'turnover'` so they always remain advisory. No mandatory conditions means unresolved.
- Up to 100 conditions and 100 pages per call. Split oversized inputs upstream only if each result still covers the full set of relevant evidence. Never combine independent partial verdicts by choosing the best one.

## Comparison protocol

For both review paths in `backend/src/company-list-research.js`, capture the same eligible `pages` used for the evidence review alongside the verified company and domain. Replay offline. Include unsuccessful attempts and unprocessed candidates from the run manifest. Do not infer rejection from absence in a kept CSV. Shortened saved quotations without the source page or read record cannot establish a full statement.

Freeze the conditions and language variants before seeing the labels. Compare outcomes with the original reviewer grade, applied score and final keep decision per offer. Report disagreements, unsupported conditions, contradictory evidence, incorrect acceptances and incorrect rejections separately. Count unprocessed companies separately from uncertainty. Review against owner-confirmed labels. Never use a previous score as ground truth.

This first pass handles reviewed wording only. It cannot interpret arbitrary seller prose, assess numerical thresholds, resolve pronouns, dates or contradictory versions, or infer demand from a project role. Keep existing commercial decisions and register checks unchanged.
