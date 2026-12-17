# Bound workspace reloads during startup

On 4b9423af the clean startup path could reload on each new server revision. Refusing the replacement after GET still advanced the stored baseline and made the next opening see an apparent local edit.

Consume one account and workspace scoped reload marker. Stop a second moving revision before the GET snapshot and show the existing recovery control. Pending verification offers a retry after 15 seconds while the workspace stays locked. No schema change or reset.

The repeated-open and delayed verification regressions run with the actual bridge and persistence code. A blocked browser main thread cannot run a timer. The cause of the customer Chrome timeout is still unconfirmed. Revert this branch to roll back.
