# Market Research Customer Estimate Implementation Plan

> **For agentic workers:** Use superpowers:executing-plans.

**Goal:** A source-backed, report-only estimate for matching active businesses.

**Architecture:** Use already extracted Market Research evidence first; a count-only query can use at most one otherwise unused slot, without displacing normal follow-ups. The existing evidence verifier may identify a qualifying source; a deterministic gate derives and validates the numeric result from exact source passages. Optional result is scoped, saved and displayed independently of opportunity evidence.

**Tech Stack:** Existing browser research runtime, Worker verifier, UMD estimate validation, Node fixtures.

**Spec:** docs/superpowers/specs/2026-12-02-market-customer-estimate.md

## Global constraints
No new settings, AI requests, downstream state changes, or extra search slots. Treat extraction and model output as untrusted. Do not send reference identities to the sizing search or verifier.

## Review focus
Broad or stale counts, false numeric matches, duplicate publisher/registry records, legacy report reload, race after editing a reference list.

## Tasks
- [x] Test and implement numeric source gate and fit/reference scope; preserve unsupported outcomes.
- [x] Wire optional bounded evidence to the existing review and render/persist as a separate field.
- [ ] Verify save/reopen, unchanged downstream results, permission budgets, and release gates.
