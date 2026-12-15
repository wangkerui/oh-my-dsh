# Agent Note: Create and edit commit the same source that was reviewed

Status: implemented

English | [中文](2026-12-15-lepal-skill-mutation-review.zh.md)

## Problem

Creation wrote manual drafts directly and generated drafts before reviewing them. Editing saved first and invalidated any prior review afterward. These flows did not show the classification and findings used by import, and a post-write review could not prove that the approved bytes were the bytes the user had just confirmed. A related rule for imports is recorded in [the import review note](2026-12-14-lepal-skill-import-review.md).

## Decision

Create and edit use the same final AI review and classification step as import. The Host constructs one candidate and retains it in `ImportReviewService`. Creation commits that retained candidate through the reviewed-import route instead of accepting another browser upload. Manual and skill-creator drafts follow the same rule.

An edit starts from a bounded archive of the installed skill, replaces only its SKILL.md with the edited fields, and reviews the complete candidate including resources. The commit freshly resolves the writable target, requires one matching candidate, and writes only retained frontmatter and body plus the confirmed category and disable override. It compares the original instruction and resource bytes with the current skill before writing and rejects any post-review change.

`allow` and `allow-with-warnings` automatically enable the skill. Blocked, needs-human-review, failed, and skipped outcomes still save but force the skill disabled and persist the corresponding review record. A skipped create uses the same Host-built candidate as the review start route. Card re-review writes the returned category before applying the same enablement rule.

The browser shares one review state and result component across create, edit, and import. The creation-specific generation contract remains separate and is recorded in [the skill-creator note](2026-12-14-lepal-skill-creator-create.md).

## Alternatives considered

- **Write first and review afterward.** Rejected because the user cannot inspect findings before the mutation and the approved content is not necessarily the confirmed content.
- **Send edited fields again at commit.** Rejected because a second browser payload can differ from the reviewed source; the Host consumes its retained candidate.
- **Review only the edited SKILL.md.** Rejected because resource files are part of the skill's behavior and must be included in the review and post-review change check.
- **Block saving on every failed review.** Rejected because model availability must not trap user work; the safe fallback is saving disabled until a later review passes.

## Consequences

Creation and editing each use one review call unless skipped. Pending candidates and original-byte snapshots remain in memory with the review TTL and are discarded after commit or cancellation. Existing skills can change between review and commit only by forcing a new review. The legacy direct create and update routes remain compatibility endpoints, but the guided flows no longer use them.

## Verification

Host tests cover retained-byte creation, skipped creation categories, edited resource and frontmatter preservation, approval enable-state preservation, blocked/failed/skipped disablement, and post-review instruction or resource mutation rejection. Client tests cover create and edit review steps, classification, and commit requests. The assembled Web scenario exercises the same steps with deterministic review responses.
