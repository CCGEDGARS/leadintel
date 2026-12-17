# Bound workspace reloads during startup

On 4b9423af the clean startup path could reload on each new server revision. Refusing the replacement after GET still advanced the stored baseline and made the next opening see an apparent local edit.

Consume one account and workspace scoped reload marker. Stop a second moving revision before the GET snapshot and show the existing recovery control. Pending verification offers a retry after 15 seconds while the workspace stays locked. No schema change or reset.

The repeated-open and delayed verification regressions run with the actual bridge and persistence code. A blocked browser main thread cannot run a timer. The cause of the customer Chrome timeout is still unconfirmed. Revert this branch to roll back.

## Share the redraw when saved buyer checks finish

On 59eef604 account verification completed in Chrome. With no interaction, company renders continued for over a minute, some taking two seconds. The earlier recovery fix bounded reloads. It did not handle post-login work. Each saved job returned through an unconditional redraw in finally even if the persistence callback skipped an unchanged result. A seven-company scheduler fixture produced eight renders.

Group only startup status reads. Refresh after their observation locks release, with a 250 ms maximum wait for slower neighbours after the first result. Active polling and explicit actions stay immediate. Check the original workspace and retained owner at flush time.

The regression in customer/test/buyer-research-jobs.test.js now produces one redraw and one save, preserving a new phone. A slow response and an account change are covered. No schema or provider changes. Revert this branch to roll back. Repeat the signed-in startup trace after release to measure residual work.
