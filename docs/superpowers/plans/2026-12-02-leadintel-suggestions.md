# LeadIntel Suggestions Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans.

**Goal:** A private, persistent Suggestions inbox using the existing Ask LeadIntel launcher.

**Architecture:** Worker read-only signals feed a bounded D1 inbox. The existing session and workspace checks guard cards and the unread count; optimistic revisions protect read and status commands. The existing drawer receives a small independent view module.

**Tech Stack:** Worker/D1, SQLite fixtures, vanilla DOM, Node test runner.

**Spec:** docs/superpowers/specs/2026-12-02-leadintel-suggestions.md

## Global Constraints
- Feature default off and explicitly scoped to one owner and workspace.
- No raw workspace content or new external services. Do not change paused Step 4.
- Fixed requires operator-recorded proof and production workflow evidence.

## Review focus
Stale UI responses after a workspace switch; unauthorized membership; concurrent read versus resolution; recurring signals; unavailable diagnostics.

## Tasks
- [x] Write failing tests for D1 lifecycle, access, and evidence. Add 0093 migration, suggestions domain and copilot route, then rerun.
- [x] Write failing drawer behavior tests. Implement the view module, loader counts and state guards, then verify existing Copilot tests.
- [ ] Run authenticated fixture journey, build and review diff; use normal exact-SHA gates. Enable only a confirmed pilot scope.
