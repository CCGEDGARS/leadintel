# Use the deployment branch history for the update notice

On 59eef604 the manifest pointed to f50bf772, the feature branch tip. The healthy Worker reported the merge commit. The resulting mismatch hid the update for open tabs. A local Git merge reproduced the same error with the static build.

Read the first-parent deployment history and keep path patterns literal so removed backend files count. Preserve the shallow-boundary exclusion, exact Worker check and explicit update action.

The build regression exercises a merge, later frontend-only changes, shallow checkout, proxy changes and deletion. No data migration. Revert the build change to roll back. After release check both the manifest and an older open tab.
