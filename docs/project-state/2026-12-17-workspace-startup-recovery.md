# Bound workspace reloads during startup

On 4b9423af the clean startup path could reload on each new server revision. Refusing the replacement after GET still advanced the stored baseline and made the next opening see an apparent local edit.

Consume one account and workspace scoped reload marker. Stop a second moving revision before the GET snapshot and show the existing recovery control. Pending verification offers a retry after 15 seconds while the workspace stays locked. No schema change or reset.

The repeated-open and delayed verification regressions run with the actual bridge and persistence code. A blocked browser main thread cannot run a timer. The cause of the customer Chrome timeout is still unconfirmed. Revert this branch to roll back.

## Share the redraw when saved buyer checks finish

On 59eef604 account verification completed in Chrome. With no interaction, company renders continued for over a minute, some taking two seconds. The earlier recovery fix bounded reloads. It did not handle post-login work. Each saved job returned through an unconditional redraw in finally even if the persistence callback skipped an unchanged result. A seven-company scheduler fixture produced eight renders.

Group only startup status reads. Refresh after their observation locks release, with a 250 ms maximum wait for slower neighbours after the first result. Active polling and explicit actions stay immediate. Check the original workspace and retained owner at flush time.

The regression in customer/test/buyer-research-jobs.test.js now produces one redraw and one save, preserving a new phone. A slow response and an account change are covered. No schema or provider changes. Revert this branch to roll back. Repeat the signed-in startup trace after release to measure residual work.

## Keep idle buyer cards in place on staggered responses · [#1361](https://github.com/CCGEDGARS/leadintel/pull/1361)

Chrome on 3b6e77c0 still logged 12 Companies renders over about 80 seconds, 14.065 seconds in total, longest 3.336 seconds. The earlier seven-company test finished the reads together. On the same code, six empty or identical replies separated by timer flushes produced six renders. A save callback queued before a workspace switch also still invoked the writer after the switch. This is a stale callback reproduction, not evidence of a cross-workspace write.

[Controlled Chromium trace](https://github.com/CCGEDGARS/leadintel/actions/runs/50118100609/job/154532636800) on unchanged runtime code with ten companies showed two initial draws from mount and navigation. Further draws came from CRM hydration, qualification results, service settings, confirmation policy, the startup batch and three ordinary sync acknowledgements. The original open card was replaced. Two initial discovery save calls took about 314 ms combined. No state PUT occurred in the later measured interval. The test intercepted two external requests, so its original zero-attempt assertion failed. No live provider access. This establishes redundant work, not the cause of the entire customer pause.

Navigation now draws once. A passive GET becomes busy on live progress. An identical terminal revision can still repair missing identities, receipts and contacts. Ordinary acknowledgements leave the panel mounted, and conflict resolution refreshes the controls. CRM changes share a bounded save with the initial pipeline read. Both delayed save paths check their original workspace before committing through saveDiscovery. Presentation-only reuse ends with the synchronous render. No migration. Revert #1361 to roll back.

Local scheduler regression went from six redraws to zero with no saves. A missing retained buyer still publishes once and a slow CRM detail allows earlier repairs to save. Four captured staff-page benchmarks retained the same names, roles, sources, contacts and ranking. The browser regression uses an isolated server, records intercepted hosts, disallows buyer commands and provider searches, and checks panel identity, dirty events, state PUTs and the persisted roster across delayed GETs and acknowledgements. After release measure the signed-in customer startup with the same trace, including the longest remaining render and idle sync activity.

The first full run caught a missing timer in the empty-pool CRM test environment. The optional-detail catch hid a ReferenceError inside scheduling between restoring the person and binding the contact. Exposing the error reproduced it locally, and adding real timers restored the contact. Schedule persistence after contact binding, outside that catch, including when a later optional detail fails. The regression now checks the exact contact ID at save time and no save for a mismatched domain or workspace.
