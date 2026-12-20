# Scout v0.11: prepare the LeadIntel integration

**Owner scope:** prepare the integration and a review-driven learning loop. Do not merge, deploy, switch providers, use paid credits, or write to a live workspace.

## Cause and decision

Standalone page checks did not exercise the application's score and contact boundaries. For instance, a real group contact page listed several subsidiaries; treating those as one employer would produce incorrect buyer handoffs. The signed-in app also has existing policy checks and revision guards that a prototype cannot replace. The first proposed rollout is a side-by-side comparison, never a new authority to qualify or contact buyers.

Open PRs #1362, #1350, #1351, and #1318 already touch the shared decision/error logs, and #1108/#1055 touch adjacent research. This scoped decision and open quality gap are recorded here, without editing those in-flight files or the frozen benchmark.

## What this branch prepares

- A repository-native, opt-in **offline shadow runner** that invokes the actual `customer/website-scanning.js` normalizer and `customer/discovery-engine.js` scorer/parser against same-workspace captured sources. The baseline verdict stays unchanged. Scout uses its own source-evidence and buyer pass, while paid, CRM, workspace, and message actions are absent from this runner. The browser build and all application entry points are untouched.
- The capture is bounded and scoped down to an individual workspace/run. The operator must mark group/unknown entity rosters as such; they are held out of buyer evidence. This does not claim that Scout can automatically recognize every group roster. The output shows counts and coded differences, not names, emails, page content, URLs, profile text, or raw workspace IDs. The input may contain business contacts and must stay local or in the originating protected workspace, never committed.
- A reviewed correction is accepted only when its scope, report, case and evidence digests match. Accepted reviews are short, closed-vocabulary receipts. Learning means a reviewer curates a regression and can replay it on a later capture in the same workspace. Failed or unmatched reviewed regressions make the replay CLI exit nonzero. No self-retraining, source trust promotion, automatic changes, or cross-workspace sharing.
- The runner parses a fixture or a previously captured LeadIntel scorer response. If neither is supplied, Scout's score remains unknown. The capture must already carry an explicit existing company qualification, and the same application scorer must identify a buyer relationship for the shadow buyer pass to run. This does not replace the live qualification engine or authorize a buyer handoff. No new model requests are made.

## Run

```sh
node --test customer/test/scout-shadow-integration.test.js
node scripts/scout-shadow/cli.mjs --offline scripts/scout-shadow/fictional-example.json
node scripts/scout-shadow/cli.mjs --offline /private/capture.json --approved-corrections /private/reviewed-corrections.json
node scripts/scout-shadow/cli.mjs --offline /private/later-capture.json --regression-set /private/curated-regressions.json
```

The example is fictional. It is not evidence that a score improved. For a held production-derived capture use only the operator-approved minimal fields; no raw mailbox material, keys, or imported contacts. Keep the same case ID across replay runs in its workspace; use the approved review receipts to build the curated regression set. The test file shows the review schema and matching rules. The vendored Scout v0.11 modules are the standalone prototype's unchanged sources; the separate wrapper and tests apply integration policy.

## Private acceptance still open

Before first use on a live brief, wire an operator-only, workspace-scoped trigger and existing authorized search/read providers in a protected preview. The current implementation does not add a button or start a run automatically. Use a fresh name-blind brief with the same constraints for both sides, a dated gold list including group/branch counterexamples, and explicit budget and data-handling approval if metered execution or persisted feedback is needed. Compare company coverage and wrong-company matches, person/current-role accuracy, direct/shared route attribution, latency, and provider cost. Counts alone do not prove accuracy. Retain the same company and contact checks. Prefer Scout first only when the quality gate passes; Firecrawl is still the fallback. No signed-in preview or fresh discovery run has been verified here.

## Real public-source replay, December 18

Owner priority: complete the LeadIntel path before building a standalone scanner.
The separate protected browser preview still uses the original fictional replay.

- An external public search surfaced German, Dutch and Danish candidates without using their names as queries. Official text excerpts were then supplied to the private adapter. This tests Scout's evidence handling, not its autonomous discovery or the signed-in customer flow.
- Before the change the adapter made the intended evidence decision in 6 of 8 cases. It missed clear first-person capability statements on the OKO-tech and Kozien sites when the company's name was in site identity rather than in the sentence. After a narrowly opted-in German/Dutch matcher, it made the intended decision in all 8 replays: five evidenced and three held. Two additional cases, Ploeg and PoolseKozijnen, were not used to design the matcher and agreed before and after the change. No generalized precision/recall claim follows from this sample.
- The sample comprises [KKFH](https://www.kkfh.nl/zakelijk/voor-wie/aannemer/), [Wilkozijnen](https://wilkozijnen.nl/kunststof-kozijnen/), [Vutech](https://www.vutech.de/abwasserbehandlung-wasseraufbereitung/), [OKO-tech](https://www.oko-tech.de/produkte/cp-anlagen/industrie/), [Ferrum Group](https://ferrum-group.dk/produktion-vaerksted/stalkonstruktioner/), [Kozien](https://www.kozien.nl/kunststof-kozijnen/inclusief-montage), [Ploeg](https://www.ploegkozijnen.nl/contact/veelgestelde-vragen/productie/) and [PoolseKozijnen](https://poolsekozijnen.com/). Ferrum's hybrid production does not establish exclusively in-house work. It was not classified as having no in-house capacity.
- The locale matcher applies only to the `local_fabrication_statement` concept. It preserves literal source evidence, with partner, negation, testimonial and unrelated-domain counterexamples. It does not infer exclusive production, certification, geography, or a buying role. Those remain separate facts.
- The score and buyer handoff correctly stayed unresolved in all eight cases because there was no authorized scorer call or app qualification. No paid provider calls, live workspace writes, deployment or scoring-rule changes. The signed-in comparison with a real brief, approved provider configuration and isolated workspace remains the release gate.

## Website Scanning comparison entry point

Added the first in-app integration slice to the real LeadIntel source. A protected build explicitly configured with `VERCEL_ENV=preview` and `LEADINTEL_SCOUT_SHADOW_PREVIEW=1` loads a browser-only **Check manufacturing evidence with Scout** action on checked Step 2 Website Scanning rows. Normal builds omit the Scout module. Non-preview opt-ins fail the build.

The action compares already-collected, identity-checked, same-company HTTPS evidence. It does not re-read a website, trigger the AI scorer, change a company score, persist a result, qualify a company or trigger Buyers. The output is discarded if the row or active workspace changes. This is a narrow qualification-evidence pilot, not automatic Scout-first research. The local UI test uses the real browser adapter; it checks opt-in visibility, at-rest state, zero network calls and an in-flight workspace switch.

Do not deploy this build on a preview that is allowed to write live customer workspace data. The existing app still has a production backend URL in its ordinary workflow. Before a signed-in pilot, connect a separate approved LeadIntel test environment, test both stages using a fresh brief, and keep the existing Firecrawl fallback. Public GitHub branch publication, merge and production release are outside this work.

## Isolated signed-in replay pilot, December 18

- Ran the repository's actual session, workspace state and Buyer research endpoints against an in-memory database with a synthetic session. The Scout comparison made zero requests and did not change the workspace version, Profile or company results. The regular Buyer job retained the same company, found the fixture's published procurement contact, and correctly ended **needs review**, not send-ready. A different workspace was denied; explicitly paid company-wide research was rejected; no enrichment or delivery entries were created. The fixture blocks all outbound network calls. This is authenticated local replay, not an OAuth or hosted app acceptance claim.
- Separately ran the preview comparison and a diagnostic-only contact check on captured public text from [Triptiser Edelstahl](https://triptiser-edelstahl.de/unternehmen/), [WTE](https://www.wte.de/de/unternehmen/einkauf-2/) and [rotox](https://www.rotoxklaertechnik.de/ueber-uns/). Fixed the first-party vessel-manufacturing statement the preview missed at Triptiser. Fixed the same-line name, exact employer and role layout missed at WTE. Its public procurement inbox remains shared; it is not assigned to a named person. Researching this page diagnostically does not authorize the Buyers handoff: the manufacturing criterion was not confirmed for WTE or rotox in the supplied captures.
- [Cakir](https://cakir.com/behaelter-apparatebau) and [WANG](https://www.wang-anlagenbau.de/leistungen/behaelterbau/) exposed two further gaps: German first-party language on a .com and preservation of original units such as m³ in literal source citations. Both passed after fixes on the same excerpts. [R + H](https://www.rh-behaelterbau.de/) still needs manual review: its manufacturing claim and product identity appear in separate statements. Do not treat this sample as a blind benchmark, full recall or verified provider data.
- The Vercel projects and checked-in Worker configuration did not establish a hosted test backend isolated from live workspace storage. The existing replay preview is not that backend; the checked-in origin/CORS settings point at production. No capped workspace research keys were verified. No paid calls, production workspace access, new deployment, merge or scheduler change were made. A hosted signed-in benchmark still requires that isolated backend and a bounded test provider budget. Firecrawl remains unchanged.
