# Agent Note: LePal local imports are reviewed by a Host-owned LLM job

Status: implemented

English | [中文](2026-12-14-lepal-skill-import-review.zh.md)

## Problem

A local skill archive is untrusted input. The Skill Explorer must inspect its files with `skill-reviewer` before writing anything, and it must classify non-fixed names by purpose. The browser cannot make that decision: it does not own the source bytes, the model route, the writable roots, or the import transaction. A synchronous request would leave the import panel without progress, cancellation, or a retry boundary when the model is slow or unavailable.

The review and import must also inspect the same source. If the browser re-uploads an archive after review, a changed archive could be imported under a report for different files.

## Decision

A local import starts an asynchronous Host task. The task:

1. Decodes and validates the archive once with the same bounded parser used by import.
2. Parses every `SKILL.md` candidate and keeps the original source payload in memory.
3. Reviews each candidate with the bundled `skill-reviewer` instructions and bounded file text through the current default model. An explicit `provider`/`model` pair in plugin configuration can override the route.
4. Requests one JSON object containing the verdict, findings, residual risk, and a category selected from the fixed catalog (`meta`, `office`, `content`, `data`, `research`, `development`, `collaboration`, `automation`, `other`).
5. Applies fixed name rules after the model result: `skill-` becomes meta, `office` becomes office. A catalog category is used only when no fixed rule applies; any other model value becomes `other`.
6. Exposes start, status, cancel, and reviewed-import routes. The import route consumes the retained source and user-confirmed categories, never a second browser upload.
7. Runs review and classification in the final wizard step. The user may skip the task. A passing verdict (`allow` or `allow-with-warnings`) automatically enables the skill; every other verdict, model failure, or skip still imports but the Host forces the skill disabled.
8. Persists the bounded review status, findings, and a content digest in `$DSH_HOME/skill-explorer/reviews.json`. The enable route rejects an unapproved or content-changed skill. The skill card can start another review; it writes the returned category, updates the digest, and automatically enables the skill on a passing verdict.
9. Ignores only the managed `category` and `disable-model-invocation` frontmatter keys in the digest, so recategorizing or toggling does not invalidate a review. Editing uses a staged review; an unapproved or skipped edit forces the skill disabled.

Review limits are plugin configuration fields. If text bytes, file count, or individual file size exceed a limit, the task retains the file inventory but forces `needs-human-review`. Pending review sources and partial output are memory-only and expire after the configured TTL; cancelling or letting a task expire removes the retained source. Completed imports retain only the bounded durable review record.

An import writes the source first, then writes any explicit reviewed categories into the new skill's frontmatter. A failed category write rolls the target back. The original archive and review are consumed only after a successful import.

## Alternatives considered

- **Call the model from the browser.** Rejected because source bytes, model credentials, review bounds, and the final write would cross an authorization boundary the browser cannot enforce.
- **Review and import in one long request.** Rejected because the UI cannot show progress or cancel a slow provider call, and a timeout after writing would make the outcome ambiguous.
- **Let the model classify before the fixed rules.** Rejected because `skill-*` and `office*` are deterministic product rules; the model may still suggest a category for those names, but the Host discards it.
- **Block import on a failed review.** Rejected because an unavailable model or a deliberate skip must not trap the user's files; the safe compromise is import with enforcement disabled until a later review passes.
- **Persist AI categories freely.** Rejected because an unbounded model vocabulary would fragment the library; only the fixed catalog is accepted and everything else maps to `other`.

## Consequences

The panel has a real progress and retry state, and the Host owns every safety decision. The source archive stays in memory until import or expiry, which bounds privacy exposure but means a restart loses an in-flight review. The per-skill record survives restart, and the enable check reads the current content digest rather than trusting the browser.

These review calls are product operations outside a conversation Session, so their prompts and results are **not** written to a Session log; the durable per-skill record and the job snapshot are the review records. Legacy skills without a review record keep their previous enable behavior. ClawPartner batch review reuses this flow and is recorded separately. The local model route, review limits, and TTL are configuration rather than hidden constants.

## Verification

Covered by fake-adapter review tests for classification precedence, fixed-catalog fallback, bounded-file escalation, malformed output, cancellation, and installed-skill review; Host route tests for skipped-import disablement, enable denial, digest invalidation, and approved enablement; client wizard and card tests; and an assembled Web scenario that reviews a local archive, edits the category, and commits the import. `build:artifacts`, `build:check`, localization, translation-pairing, package dependency, and client package checks cover the integration surfaces.
