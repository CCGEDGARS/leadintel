# Ercon Denmark Step 4 · historical comparison v1

The 18 targets and two proposed exclusions below reproduce the [last reference list before #1322](https://github.com/CCGEDGARS/leadintel/blob/b6515e9c6a8c4821520971896b48256977b897ca/docs/benchmarks/ercon-denmark-step4-2026-12-03.md). The numbered rows are verbatim, including the earlier removal of row 17. Preserve this snapshot for comparisons. Never replace an archived score with a new calculation.

## Scoring a Denmark export

Run `node scripts/score-step4-denmark.mjs export.csv` from the repository root. Add `--json` for the individual matches, misses, exclusions and unmatched companies in each comparison. Archive the report alongside the export, run date and app revision. Use the export fingerprint to verify that two reports used the same input.

- **Active** uses the [16 approved targets](ercon-denmark-step4-2026-12-03.md) after [#1322](https://github.com/CCGEDGARS/leadintel/pull/1322). Tiers A, B and C contain 6, 7 and 3 targets.
- **Historical v1** scores the same export against 18 targets (8, 7 and 3). The scorer matches each list independently. A Nordstern result earns one match in each list. It never gives automatic credit for KPC. A KPC or Davidsen Partnere row alone earns no active credit.
- See the [CVR review](ercon-denmark-cvr-2026-12-16.md) for identity evidence. Rows 16 and 21 are exclusion checks in both lists. An export measures retained companies only. Neither score measures raw discovery or establishes precision. Review extra companies manually.

## Historical rows

Tier A

| Row | Company | Evidence |
| --- | --- | --- |
| 1 | NCC Danmark | dagensbyggeri.dk top-10 (16.95 bn kr activity) |
| 2 | Per Aarsleff | dagensbyggeri.dk top-10 |
| 3 | MT Højgaard Danmark | dagensbyggeri.dk top-10; mth.com |
| 4 | Nordstern | dagensbyggeri.dk top-10 |
| 5 | A. Enggaard | enggaard.dk; scrap.io overview table |
| 6 | Pihl & Søn | byensejendom.dk top-10 ("højdespringer") |
| 7 | KPC | byensejendom.dk top-10 |
| 8 | Davidsen Partnere | byensejendom.dk top-10 |

Tier B

| Row | Company | Evidence |
| --- | --- | --- |
| 9 | DS Flexhal | ds-flexhal.dk — note: DS Gruppen owns DS Stålkonstruktion (in-house steel), owner to confirm fit |
| 10 | Vesti Olsen & Hansen | vesti-olsen.dk — stålhaller, 40+ years, totalentreprise |
| 11 | KONCEPTHAL (TOTALHAL) | koncepthal.dk — turnkey steel factory/administration buildings |
| 12 | HNA Entreprise | hna-entreprise.dk — stålhal totalentreprenør |
| 13 | CENTO | cento.dk — halbyggeri, lagerbygninger |
| 14 | Kaj Bech A/S | kajbech.dk — stålhaller, lagerhaller in totalentreprise |
| 15 | SaaByg | saabyg.dk — stålhal and lagerbygninger |

Tier C

| Row | Company | Evidence |
| --- | --- | --- |
| 16 | DS Stålkonstruktion | ds-staal.dk — "Nordens største stålproducent"; proposed **exclusion** (the benchmark checks Step 4 excludes it for the right reason) |
| 17 | ~~CPH Steel~~ | cphsteel.dk — **removed 12 Dec 2026** (owner OK): CPH Steel A/S was renamed Smeden 2026 A/S (CVR 31767024) and declared bankrupt on 5 Aug 2026. A run that shows it as bankrupt or skips it is correct. Tier C now has 3 targets, the whole list 18. |
| 18 | Rala Steel | ralasteel.dk — EN 1090-1 subcontractor of building steel |
| 19 | JT Stål | jtstaal.dk |
| 20 | JKL Stålteknik | jklstaalteknik.dk — EN 1090-3 steel for construction |
| 21 | Vinderup Kleinsmedie | vinderup-kleinsmedie.dk — works only as subcontractor to contractors; direct Ercon competitor, proposed **exclusion** |
