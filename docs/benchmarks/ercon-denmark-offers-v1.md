# Denmark · two separate buying decisions

Use this offline check to compare one combined Step 4 kept list or two offer-specific lists against the same set of Danish websites. It measures who appeared in the exports. A missing company may have been skipped, left unprocessed or rejected. The exports alone cannot distinguish these outcomes.

## Freeze the reference before scoring

[The blank template](ercon-denmark-offers-v1.json) retains the 18 active numbered identities from the [December comparator](ercon-denmark-step4-2026-12-03.md), including two historical exclusion controls. Domains come from the [CVR snapshot](ercon-denmark-cvr-2026-12-16.md) and comparator. Retired entries and name-only controls are omitted. No previous target, exclusion, ranking or score supplies either new label.

Make a versioned copy for owner review. Keep `version` equal to `dk-offers-v1`. Each company needs a unique positive integer `id`, a nonempty `company`, a unique `website` and both decision fields. Keep unresolved fields explicitly `null`. Record evidence, date and reason for each decision in `notes`.

Optionally add `"aliases": ["other.example"]` for additional websites of the same company. Exclude parent, group and sister-company domains. Each normalized host must be unique across all websites and aliases. The scorer resolves aliases to the main website before counting companies, so a company appearing at several addresses counts once per offer.

| Field | What Edgars should confirm for a "yes" |
| --- | --- |
| `workforceRental` | The Danish business buys external industrial crews or temporary skilled workers, for example to cover peaks in welding or installation. |
| `steelManufacturing` | The business orders fabricated steel, subcontracts steel packages or outsources workshop overflow. |

Use `"no"` for a confirmed mismatch and `null` for insufficient evidence. Check each offer independently. A workshop can hire staff while keeping all fabrication in-house. Follow the [targeting review](ercon-denmark-targeting-2026-12-16.md) on Danish activity, identity and evidence. Employee count and turnover are advisory.

Before using this as an acceptance test, include verified buyers, clear negatives and close neighbours for **each** offer. Add real carpenter controls to a reviewed copy once their identities are confirmed. Keep the [seven invented cases](denmark-offers-synthetic.json) separate. They illustrate both a domestic carpenter and a hybrid building contractor buying steel. Never submit the invented sites to Scout. Freeze the reviewed file before comparing builds. Changes to labels, aliases or membership require rescoring each build.

## Run locally from the repository root

```sh
node --test tests/score-step4-denmark-offers.test.mjs
node scripts/score-step4-denmark-offers.mjs docs/benchmarks/ercon-denmark-offers-v1.json --sites
node scripts/score-step4-denmark-offers.mjs reviewed.json combined.csv combined.csv
node scripts/score-step4-denmark-offers.mjs reviewed.json workforce.csv steel.csv --json
```

`--sites` only prints an owner-only `onlySites` input (1–100 main websites, no aliases). It makes no requests. For an authorized comparison use the same frozen sites, market, limits and initial workspace state for both builds. Check prior keeps, completion and requested count separately. Already kept companies may be skipped and a search can stop at its limit.

**One search is enough if the list covers both offers.** Pass the same unfiltered Companies CSV twice, as in the combined example above. Each offer is scored against its own labels. For separate lists, pass the workforce export first and the steel export second. Each CSV needs Company and Website columns. The files need no score column and cannot authenticate the search settings. Match exact hosts after URL parsing, ignoring www, case and trailing dot. Paths do not identify subsidiaries. Review shared domains manually. Each distinct outside host counts once per export.

## Read the result

- **Kept recall** divides confirmed yes sites kept by all confirmed yes sites. Review absent positives in `misses`.
- **Judged precision** divides confirmed yes sites kept by all confirmed yes or no sites kept. Inspect every kept no in `leaks`.
- **Judged share** divides those judged keeps by the sum of unique benchmark companies kept (including pending), distinct outside hosts and rows with unusable websites. Low coverage can make precision misleading.
- Undefined ratios are `null` in JSON and “unscored” in text. Pending labels, outside hosts and invalid rows earn no credit or penalty for fit. The JSON also lists duplicates and whether each pending site appeared.
- Save the report with the build revision and run settings. Compare the benchmark SHA-256 (parsed JSON serialized in key order) and keep each raw export SHA-256 for traceability. Keep real exports private.

The blank template cannot establish real accuracy. Compare results per offer only after owner review. Existing historical scoring remains independent.
