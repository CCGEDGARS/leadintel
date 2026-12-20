# Release notice: a compatible Worker may be deployed from a later UI commit

The browser used to require the Worker SHA to equal the manifest's last backend-changing commit. A manual/backend replay can instead deploy the full application revision, including UI-only commits. This made a healthy compatible Worker look absent to clients on an older page.

The static build records bounded compatible first-parent revisions only when it can reach the last backend-changing commit from the exact checkout. A browser offers an update when the Worker is healthy and reports either exact release SHA, the required backend SHA, or an exact revision from this bounded manifest list. Unknown revisions and failed health checks still block; no refresh happens without the user choosing Update now. Existing unsaved-draft protections remain active.

Verification: fixture history covering a merge, an intermediate UI revision, a backend change, deletion and a shallow clone; browser notice cases for synchronized, incompatible, unhealthy and malformed manifest states. No product data, Worker runtime, saved records, outreach controls, or provider behavior changed.
