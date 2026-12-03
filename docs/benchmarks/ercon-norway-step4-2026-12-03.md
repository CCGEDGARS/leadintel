# Step 4 benchmark · Ercon → Norway (frozen comparator — PARKED)

Parked 3 December 2026 (owner, 19:32): Ercon searches in **Denmark** first — the active case is `ercon-denmark-step4-2026-12-03.md`. This Norway case waits for the Scandinavian expansion. Proposed 3 December 2026 by Claude; **not yet owner-approved**. Once Edgars approves this file it is frozen: never change it in the same PR as code (manual §5/§7). Companion case (MLK Houses → Denmark) follows after the Ercon baseline.

## Purpose

Measure Step 4 — Companies on a real case: does LeadIntel, from Ercon's confirmed profile and strategy, find the companies below (recall), and are the companies it keeps right (precision)? Scores come from comparing one bounded in-app run against this list, built by hand before any run.

- Seller: ERCON (ercon.lv), Latvian steel fabrication and installation, 30+ years, Scandinavian market (repo fixture: `customer/approved-reference-scripts.js`).
- Market for this case: **Norway** (the market named in Ercon's approved scripts).

## Fit criteria (written before any run)

A company fits when all hold:
1. Operates in Norway with real building projects (evidence: its own project pages, bygg.no coverage, or equivalent).
2. Regularly procures fabricated steel structures with installation — as a general/total contractor buying steel packages per project, or as a steel-building supplier that subcontracts fabrication.
3. Big enough to buy from abroad (roughly 20+ employees or multiple simultaneous projects).
4. Active now (project, news or hiring evidence from 2024 or later at run time).

Exclusions:
- Steel fabricators whose main business is their own in-house fabrication (Ercon's competitors), e.g. Skanska Norge counts as excluded because its Stålfabrikken supplies steel in-house (skanska.com/no).
- Architects, consultants, directories, marketplaces, press sites.
- Companies only selling catalogue halls with their own factories abroad (noted per entry below).

## Scoring (same definitions before and after any change)

- **Raw recall**: comparator companies that appear anywhere in the run's raw hits ÷ comparator size.
- **Kept recall**: comparator companies in the final checked list ÷ comparator size.
- **Precision**: kept companies that meet the fit criteria ÷ kept companies (manual check, each with source).
- Also recorded: kept/target, false-fit types (competitor / wrong country / namesake / no purchasing), operations, Firecrawl credits, elapsed time, exact stop reason.
- Run protocol: one run per measurement, in the Ercon test workspace in the app, caps 250 Firecrawl credits / 45 minutes (manual cadence rule), no paid contact lookups, results exported and archived with the date and app SHA.

## Comparator (20 companies, built by hand 3 Dec 2026)

Tier A — total/general contractors that buy steel packages per project. Evidence that they buy: Straye Stålbygg names them as its totalentreprenør customers (https://straye.no/stalbygg/), plus each company's own site.

| # | Company | Evidence |
|---|---|---|
| 1 | Consto | straye.no/stalbygg (named customer) |
| 2 | Veidekke Logistikkbygg | straye.no/stalbygg (named customer) |
| 3 | A Bygg | straye.no/stalbygg (named customer) |
| 4 | AF Gruppen | straye.no/stalbygg (named customer) |
| 5 | Norbygg | straye.no/stalbygg (named customer) |
| 6 | Bermingrud Entreprenør Øst | straye.no/stalbygg (named customer) |

Tier B — steel-building total contractors and hall suppliers in Norway; the classic buyers of Baltic subcontract fabrication:

| # | Company | Evidence |
|---|---|---|
| 7 | Metacon Stålbygg | metacon.no |
| 8 | Hallmaker | hallmaker.no |
| 9 | MEL Bygg | melbygg.no |
| 10 | Pre-Con AS | pre-con.as |
| 11 | Ganitt Entreprenør AS | ganitt.no |
| 12 | Stål og Byggtjenester AS | norstal.no |
| 13 | Fjøssystemer Bygg | fjossystemer.no |
| 14 | LLENTAB Norge | llentab.no — note: Swedish group with own factories; owner to confirm fit |

Tier C — Norwegian steel contractors with own engineering and montage. **Owner ruling needed**: for Ercon are these customers (overflow fabrication capacity) or competitors? The answer decides whether they count toward recall or go to exclusions.

| # | Company | Evidence |
|---|---|---|
| 15 | Straye Stålbygg | straye.no |
| 16 | IPOA Stålkonstruksjoner | ipoa.no |
| 17 | SK Stål Entreprenør AS | skstaal.no |
| 18 | Johs Sælen & Sønn AS | selen.no |
| 19 | ABT Bygg AS | abt.no |
| 20 | Skanska Norge | skanska.com/no — proposed **exclusion** (in-house Stålfabrikken); listed to test that Step 4 excludes it for the right reason |

Open items for the owner:
1. Confirm or correct the fit criteria (especially: are Tier C steel contractors customers or competitors for Ercon?).
2. Confirm the comparator entries or strike/add companies — then the file is frozen.
3. Name the workspace and keys the baseline run uses (assumed: Ercon test workspace, CCGroup test keys; MLK keys never used for this).

Build cost of this list: 8 Firecrawl credits (4 searches), no paid lookups, no page scrapes.
