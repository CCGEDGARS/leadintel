# Buyer research quality correction

Observed customer result: four Apollo first-name suggestions for an industrial seller included content-production roles and lacked direct profile/contact evidence. Apollo suggestions do not establish identity, authority or deliverable contact details.

Corrections:
- Industrial production/operations/engineering roles exclude content, film, editorial and creative production unless those functions are explicitly requested. Content sellers still match their own production roles.
- Public LinkedIn matching reads extracted Markdown and accepts supported names containing two to five words. Company and role attribution and unique-profile checks remain required.
- Buyer search waits for its bounded public identity/contact pass before completing the task. Public errors remain marked incomplete. Cancellation propagates to follow-up research.
- Public-provider requests have explicit abort/deadline handling, including a race that releases callers when a transport ignores cancellation.
- Contact research version advances so earlier incomplete saved checks can be refreshed.

The existing Firecrawl, OpenAI grounded search and Gemini grounded contact paths remain in use. No restricted LinkedIn access or new provider configuration is claimed. Available extracted evidence is used; missing identities, addresses and phones are not fabricated. Tests use fixtures and mocked providers, not the customer's signed-in account or live Polestar provider calls. Production proof demonstrates release integrity, not that every Polestar buyer can be found.

## 17 December 2026 — current role at the final shortlist

The website management correction in #1332 protected the initial scan. On 30a35ae the separate buyer engine could still qualify Retired CEO, Ex-CEO and Previously CEO with an available contact. Its check also missed a contradictory retained directory title. A contact route cannot establish current employment.

Apply the same historical-title exclusion during executive classification, qualification and ranked shortlist eligibility. Keep the saved record for review. The confirmed shortlist tests serialize and reopen the saved data, include contradictory directory titles, and verify present-day controls. No contact search, evidence replacement or new approval is implied.

The first version treated a standalone Ex followed by a space as historical. The existing industrial-role test caught the regression for Ex Engineering Manager, where Ex means explosion protection. Require a joining dash for the former-role prefix, including Unicode variants. Keep the local identity evidence suite in the shortlist regression set.
