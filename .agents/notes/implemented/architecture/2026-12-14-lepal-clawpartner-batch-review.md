# Agent Note: ClawPartner batch imports reuse the Host review gate

Status: implemented

English | [中文](2026-12-14-lepal-clawpartner-batch-review.zh.md)

## Problem

ClawPartner import selected candidates in the browser and posted one candidate per request. That older route wrote directly to the skill root, so a selected batch bypassed the review status, built-in category catalog, and enable gate introduced for local imports. It also could not show one progress state or one review result for a batch.

## Decision

The ClawPartner page now uses the same three-step order as local import: select and preview, choose destination, then optional final AI review. The Host, not the browser, rescans the selected names and paths and merges their bounded archives into one source keyed by skill name. Duplicate names, stale paths, empty selections, and oversized bundles fail before a review task starts.

The merged source is handed to the existing Host review service. The browser polls the existing review status and cancel routes, sees one candidate per selected skill, edits categories from the built-in catalog, and commits through the existing reviewed-import route. A destination is chosen before the review; the reviewed source snapshot, not a second upload, is what the commit route imports.

The ClawPartner skip route builds the same selected source and imports it through the shared skipped-import path. It writes every imported skill as skipped and forces it disabled. The old direct `/clawpartner/import` route and client helper are removed so no alternate route can bypass the gate. A passing review (`allow` or `allow-with-warnings`) leaves the imported skill enableable; any other verdict, model failure, or skip leaves it disabled until the card review passes.

## Alternatives considered

- **Upload selected ClawPartner files from the browser.** Rejected because the browser cannot reproduce the Host's fresh-path validation and would need a second upload that could drift from the reviewed bytes.
- **Review and import one candidate at a time sequentially.** Rejected because the user would see repeated jobs and inconsistent partial review states; one combined source keeps the batch review and import transaction aligned.
- **Keep the direct import route for backward compatibility.** Rejected because it would let a caller import ClawPartner skills without the enable gate; the UI and tests now use the reviewed or explicit-skip routes.

## Consequences

The review-once/import-same-source guarantee now covers both local and ClawPartner imports. The selected batch is bounded by the existing archive and review limits, and the review UI is shared rather than duplicated. The review job remains an in-memory task with a TTL, while the per-skill outcome is durable after import.

## Verification

Host tests cover merged selection sources, duplicate and stale selection rejection, resource/flat preservation, duplicate target outcomes, skipped imports disabled, and enable denial. Client tests cover the three-step ClawPartner flow, batch review start, category editing, destination selection, commit, and source-builder errors. The assembled Web E2E imports a selected ClawPartner batch through review and checks the destination/category commit.
