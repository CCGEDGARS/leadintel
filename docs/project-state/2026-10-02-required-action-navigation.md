# Required-action navigation

The app previously allowed unconfirmed targeting through Profile/Strategy and checked it only when company discovery started, redirecting to the top of Profile. Readiness (four completed answers) is distinct from explicit confirmation.

Profile approval, opening/approving Strategy, and forward module navigation now check targeting confirmation first. Missing answers focus the first missing targeting control; complete but unconfirmed answers focus Confirm targeting. Company discovery uses the same resolver before any provider work. Each resolver navigates, scrolls, focuses and inserts a persistent visible alert identifying the required action. Website/market navigation failures point to their specific controls; unapproved Profile points to its approval button; missing active customer profiles/signals point to their toggles. Stale research goes directly to Profile research.

Optional references, deeper research and monitoring remain optional. No automatic confirmation or invented answers are added. Changed essential answers still invalidate confirmation. Regressions cover actual focus selection, alert, approval blocking, handoff blocking and discovery provider gating.

### Review a completed questionnaire · 29 November 2026

Profile review and targeting approval are separate actions. The page-wide click handler classified Review your Profile as research. The website-free browser journey had always confirmed targeting before attempting review, hiding a failure for people who used the review button directly. With all 12 answers entered and targeting unconfirmed, the PDF and country-only browser fixtures both stayed on Step 2.

The review button now uses the Profile preparation checks and skips the optional enrichment prompt when all 12 fields contain text. Targeting confirmation and downstream approval keep their own checks. The regression in `backend/test/website-free-workflow.test.mjs` clicks Review directly, checks the twelve answers and confirms targeting separately. The fixtures do not establish the contents or history of any individual customer workspace.

### Approve a completed Profile · 30 November 2026

The 29 November regression clicked Review your Profile, then deliberately navigated back to the questionnaire to confirm targeting before clicking Approve. It missed the customer's next click on the Profile screen. The document-level approval guard redirected to Step 2 when targeting or supplied answers still needed confirmation. Its fallback selected the first question.

The approval button now opens an in-place review of the existing targeting answers and any supplied drafts that need confirmation. Confirm and approve saves the explicit targeting confirmation before final approval. A failed save can be retried on Profile. Already-confirmed profiles retain their direct approval path. A genuinely missing answer points to that field. The website-free browser fixture covers cancellation, retry, preserving the twelve answers and continuation to Strategy and Companies. It does not inspect an individual customer's saved workspace.
