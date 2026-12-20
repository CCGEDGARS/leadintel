#!/usr/bin/env bash
set -euo pipefail

node scripts/verify-discovery-deploy.mjs

rm -rf .vercel-static
mkdir -p .vercel-static/v2 .vercel-static/customer .vercel-static/demo .vercel-static/admin

cp index.html .vercel-static/index.html
cp LeadIntel.html .vercel-static/LeadIntel.html
cp -R v2/. .vercel-static/v2/
# Both build roots share this selection. The compatibility build mirrors its
# output inside customer/, so copying that directory wholesale nests prior
# builds. Exclude developer files before copying, including root-level tests.
customer_files=()
for entry in customer/*; do
  case "${entry#customer/}" in
    test|api|scripts|requirements.txt|vercel.json|.vercel-static|*.test.js|*.test.mjs|*.test.cjs) continue ;;
  esac
  customer_files+=("$entry")
done
cp -R "${customer_files[@]}" .vercel-static/customer/

# A protected, explicitly enabled preview can compare already-collected
# evidence. The standard artifact contains no Scout module.
if [[ "${LEADINTEL_SCOUT_SHADOW_PREVIEW:-}" == "1" ]]; then
  if [[ "${VERCEL_ENV:-}" != "preview" ]]; then
    echo "Scout comparison is allowed only in preview builds." >&2
    exit 1
  fi
  preview=.vercel-static/customer/scout-preview
  mkdir -p "$preview/scout-v011"
  cp scripts/scout-shadow/app-preview.mjs "$preview/"
  for f in pilot fit-bridge locale certification norwegian structured evidence-text; do
    cp "scripts/scout-shadow/scout-v011/$f.mjs" "$preview/scout-v011/"
  done
  node -e "const fs=require('node:fs');const f='.vercel-static/customer/index.html';fs.writeFileSync(f,fs.readFileSync(f,'utf8').replace('</body>','<script type=\"module\" src=\"scout-preview/app-preview.mjs\"></script>\n</body>'));"
fi
cp -R demo/. .vercel-static/demo/
cp -R admin/. .vercel-static/admin/
if [[ -f customer/writing-reference-extractor.js ]]; then
  node scripts/bundle-writing-reference-pdf.mjs
fi

# Release provenance lets us prove that a URL serves the exact Git revision we intend.
# Verification must request release.json with Cache-Control/no-store semantics or a cache-busting query.
release_sha="${VERCEL_GIT_COMMIT_SHA:-${GITHUB_SHA:-$(git rev-parse HEAD 2>/dev/null || printf 'unknown')}}"
# The backend deploys only for commits that touch the Backend CI paths. Name the newest such commit so the page's
# update notice waits until that Worker release is live (audit 7 Dec 2026, finding 7). Left out when no such commit is in the clone.
backend_paths=""
if [[ -f .github/workflows/backend-ci.yml ]]; then
  backend_paths=$(sed -n '/^    paths:/,/^[^ ]/p' .github/workflows/backend-ci.yml | sed -n "s/^      - '\(.*\)'$/\1/p")
fi
backend_sha=""
if [[ -n "$backend_paths" ]]; then
  # In a shallow clone the boundary commit looks as if it changed every file, so it never counts.
  shallow_file=$(git rev-parse --git-path shallow 2>/dev/null || true)
  # Follow pushes on the deployment branch. A merge can have the same Worker
  # tree as its topic branch, but the deploy uses the merge commit itself.
  # Pass pathspecs literally so deletions still count in a newer checkout.
  paths=()
  while IFS= read -r pattern; do paths+=("$pattern"); done <<< "$backend_paths"
  for candidate in $(git log --first-parent --format=%H -- "${paths[@]}" 2>/dev/null || true); do
    if [[ -n "$shallow_file" && -f "$shallow_file" ]] && grep -qx "$candidate" "$shallow_file"; then continue; fi
    backend_sha="$candidate"; break
  done
fi
release_ref="${VERCEL_GIT_COMMIT_REF:-${GITHUB_REF_NAME:-$(git rev-parse --abbrev-ref HEAD 2>/dev/null || printf 'unknown')}}"
node - "$release_sha" "$release_ref" "$backend_sha" > .vercel-static/release.json <<'NODE'
const [commit, ref, backendCommit] = process.argv.slice(2);
const fs = require('node:fs');
const customerHtml = '.vercel-static/customer/index.html';
fs.writeFileSync(customerHtml, fs.readFileSync(customerHtml, 'utf8').replace('__LEADINTEL_RELEASE_SHA__', commit));
const manifest = {
  service: 'leadintel-customer',
  commit,
  ref,
  built_at: new Date().toISOString(),
  provenance: 'vercel-git',
  ...(/^[a-f0-9]{40}$/.test(backendCommit || '') ? { backend_commit: backendCommit } : {})
};
process.stdout.write(JSON.stringify(manifest, null, 2) + '\n');
NODE

# Content fingerprints: every local script/stylesheet URL in the customer pages gets b=<hash> at the end,
# and vercel.json serves such URLs as immutable. Runs after the release SHA is written into the HTML.
node scripts/fingerprint-static-assets.mjs .vercel-static/customer/index.html .vercel-static/customer/recovery.html

# Deployment safety invariant: private implementation/source trees must not be published.
for forbidden in backend .github .agents apps-script docs make scripts; do
  if [ -e ".vercel-static/${forbidden}" ]; then
    echo "Refusing deployment: forbidden path present in artifact: ${forbidden}" >&2
    exit 1
  fi
done
