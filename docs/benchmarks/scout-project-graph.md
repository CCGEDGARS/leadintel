# Scout project relationships · offline pilot

## Try it

Serve the repository locally with `python3 -m http.server 8765 --bind 127.0.0.1` from its root and open `http://127.0.0.1:8765/docs/benchmarks/scout-project-graph.html`. The module is loaded from this checkout. The separately bundled demo opens directly offline. The examples are invented.

Choose a project. Select a company for all supporting quotations, or an appointment for its exact wording. Try the second project to see shared participation without a direct appointment. The text editor accepts an already saved page and its public URL. It never requests that URL. Use only a page you are authorized to process. Nothing persists across reloads.

## Contract

```js
import {projectGraph} from './backend/src/scout-project-graph.js';

const graph = projectGraph([{
  url: 'https://projects.example/yard',
  text: 'Projekt: Testhavn\nBygherre: Testhavn ApS\nTesthavn ApS har valgt Driftfixture A/S som hovedentreprenør.'
}]);
```

Call once per authorized workspace batch, up to 100 pages. The caller owns isolation and source eligibility. Supply plain text in `text` or indexed `body`, up to 64,000 characters per page. Use line-separated project headings and facts. A project heading in `title` can supply the scope if the body contains no heading. Only explicit Project, Projekt or Bauvorhaben labels followed by a colon are recognized. Supply only project sections. Unlabelled transitions to other sections can cause misattribution.

- `projects` are scoped by source URL and normalized project name. Company IDs are local to each project. Identical spellings across pages do not establish legal identity. Rebuild the graph from the same authorized inputs instead of persisting the temporary IDs.
- `participations` link a company to a named project role. `contracts` record explicit appointment language from the appointing company to the selected company. These are source claims. They cannot establish a signed agreement, value, date, current status or purchasing authority.
- Each relationship keeps the exact supporting quote and source URL. Repeated quotes collapse. Legal suffixes, company labels and wording are deliberately limited. Multiple companies in one field, ambiguous names, free-form prose, unrecognized roles and long statements may be missed. The parser cannot resolve contradictions across sources.
- `questions` are research prompts only. They are never positive buying signals, contact permissions or changes to a company score. `skipped` explains pages with no supported evidence. Partial pages may have unsupported lines omitted.
- A link, a name next to another name, or a TED winner domain alone provides no appointment. Do not infer the commissioning party from the page owner.

## Integration for review

In `backend/src/company-list-research.js`, inside the Scout review branch beside `scoutPublisherClaims(criteria,prompt.candidate,prompt.pages)`, evaluate `projectGraph(prompt.pages)` in a separate, opt-in offline comparison on already scoped saved pages. For a public index replay, use only successful `readSite` pages in `backend/src/site-index.js` with their original URLs and bodies. Never combine workspace notes with the shared index. Keep graph output out of model prompts, scores, CRM, shared caches and contact flows. These call sites are unchanged.

First verify candidate company identity on its own website and check each offer independently. Any future handoff to Companies needs a reviewed identity and the normal eligibility checks. Only then should Buyers research named staff using its own evidence rules.

## Cheapest falsification test

Freeze 20 eligible saved Danish project pages before review. Blindly label stated participants, direct appointment direction and offer fit. Mark unknowns separately. Compare the same pages and starting company list with and without the graph. Count incremental distinct confirmed buyers per offer, missed relationships, incorrect assignments and review minutes. Keep previously known buyers out of incremental counts.

Suggested pilot gate: at least five additional confirmed companies, at least 95% correct reviewed relationships, no reversed appointments and no additional provider calls. Report the raw counts and unjudged share. Tenfold improvement requires a measured baseline and a separate holdout at equal cost. This synthetic demo establishes neither.

Run `node --test backend/test/scout-project-graph.test.mjs` for the offline module checks.
