# Scout fixture-only acceptance Worker

This is separate from the existing read-only Scout preview and from the customer application. It runs the native Companies and Buyers HTTP handlers and job runners with synthetic evidence, against dedicated D1. No provider keys, production storage, scheduled triggers, delivery access, or real contacts. The Worker disables outgoing requests, rejects cross-origin requests, requires two distinct stage credentials (Bearer plus a short-lived LeadIntel fixture seat), and checks the dedicated D1 marker before any seed write. The root has no public app. Credentials never belong in source, shell arguments, URLs, receipts or chat.

## Local verification

From backend, install the locked dependencies. Build the fixture Worker with `wrangler deploy --config acceptance-scout/wrangler.local.toml --dry-run --outdir /tmp/scout-acceptance-worker`, then run:
`node acceptance-scout/verify-local.mjs /tmp/scout-acceptance-worker/worker.js "$(git rev-parse HEAD)"`.
The two modes run separately on fresh Workerd/D1. The proof checks anonymous access, wrong seats, wrong workspaces, database marker fail-closed, out-of-scope jobs, paid and send denial, search results and rejected exclusion, exact contact attribution, and zero outbound. It does not measure live discovery, actual customer experience, or the Denmark 4/16 baseline.

## Protected Cloudflare deployment

Use the verified Edgars account and transient, minimally scoped Wrangler approval for account/user read, Worker Scripts write, and D1 write. Check that the exact new Worker and D1 names are unused. If either exists without an earlier receipt establishing its exact identity and provenance, stop. Do not copy the repository production config. Create only the dedicated D1 `leadintel-scout-acceptance-only`. Replace the placeholder D1 ID in a local copy of the isolated config after confirming exact name and new ID, in the same directory so the entrypoint and migration paths resolve. Apply all repo migrations and then the separate marker using the same account, config and database name. Verify the marker. Never leave any prod or existing stage binding in the isolated config.

Generate two distinct random 32-byte tokens, keep them in a mode-0600 temporary file available only to the deploy runtime, and put only their SHA-256 digests as Cloudflare Worker secrets `ACCEPTANCE_EDGE_SHA256` and `ACCEPTANCE_SESSION_SHA256`. Bind `ACCEPTANCE_SOURCE_SHA` to the clean commit used for the build and set `ACCEPTANCE_MODE` to `scout_first`. Send tokens only as Authorization and Cookie respectively. Create/upload the isolated Worker first with its worker.dev and preview URLs disabled. Install both secrets. Only then enable the exact fixture Worker endpoint; leave arbitrary version previews disabled and require the Worker guard for every request. Verify the active Cloudflare version, bare anonymous 401, and then run `acceptance-scout/verify-hosted.mjs` with the two plaintext tokens and exact source SHA only in environment. This initializes exactly one fictional seat and list; use fresh dedicated data for any new comparable run rather than reusing a qualified list. A fixture credential expires after six hours. Disable this dedicated endpoint or rotate the stage secrets when no longer needed. Never change the existing preview, the application, other Workers, DNS, production or outreach. Do not add a paid provider for fixture acceptance.

## Customer preview API routing
The Vercel proxy fails closed outside production. For the specific protected staging
deployment only, set both `LEADINTEL_API_UPSTREAM` and `LEADINTEL_STAGING_API_ORIGIN`
to the same verified dedicated backend HTTPS origin. Do not copy production
environment variables or use the fixture-only acceptance Worker as a customer API.
A missing, invalid or mismatched preview configuration returns 503 without forwarding;
the existing production default requires Vercel's system variables to be enabled.
Before any authenticated preview testing, verify the resource and runtime identity
of the upstream independently; matching URL settings do not attest its D1 or queues.
