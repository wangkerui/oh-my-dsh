# Agent Note: LePal skill categories use writable metadata and read-only overrides

Status: implemented

English | [中文](2026-12-14-lepal-skill-category-ownership.zh.md)

## Problem

LePal skills come from writable project and global roots as well as read-only bundled and provider entries. Users need one purpose category per skill, editable from the card library, but the two ownership models cannot share one storage location. A category stored only in `SKILL.md` can travel with exports and follow direct file edits, but cannot classify a bundled skill without modifying provider-owned files. A category stored only in a local catalog works for every provider, but disappears from exported writable skills and ignores categories edited in the skill itself.

The classification rule also has two producers. Fixed name rules must apply without a model, while later LLM classification must write through the same durable category without introducing a second source of truth. The browser cannot own this decision because it cannot resolve provider ownership or write source files safely.

## Decision

Writable skills store an explicit category in their `SKILL.md` frontmatter. Read-only skills use serialized overrides in `$DSH_HOME/skill-explorer/categories.json`; provider files remain untouched. Override writes are atomic, mode `0o600`, and serialized within the Host plugin instance so concurrent category changes do not discard siblings.

Writability covers the four roots the Explorer scans: project and user `.dsh/skills`, plus project and user `.agents/skills`. Discovery and guarded writes share one root definition, so the `writable` flag the list returns and the set a category, edit, review, enable, or delete route accepts cannot drift. Harness roots resolve from `$DSH_HOME` and shared agent roots from `$DSH_AGENTS_HOME`.

Category resolution has this precedence:

1. An explicit category on a writable skill, or a read-only override.
2. The fixed name rules: `skill-`, `personalized-pages`, and `official-plugins` classify as `meta`; `office` classifies as `office`.
3. `unclassified`.

Selecting automatic clears the explicit value, after which resolution falls back to the fixed rule. The list route returns both the resolved category and its source (`fixed`, `explicit`, or `unclassified`). Groups are keyed, ordered, and counted by category, not by storage source. The browser only localizes the built-in category IDs and never infers a category itself.

Display order is `data`, `research`, `office`, `automation`, `content`, `development`, `collaboration`, `other`, `meta`, then custom labels and `unclassified`. The same catalog order drives Host groups, browser filters, and classification selectors.

A future LLM classifier writes an explicit category through the same `set-category` path; it does not create another category store or bypass the fixed-rule precedence.

## Alternatives considered

- **Store every category in the local override file.** Rejected because exported writable skills would lose their category and categories edited directly in `SKILL.md` would be ignored.
- **Store every category in frontmatter.** Rejected because bundled and provider-owned skills are read-only, and modifying their files would break provider ownership.
- **Compute categories only in the browser.** Rejected because the Host owns writable roots, provider identity, and serialized persistence; a browser cache would lose overrides and diverge between windows.
- **Derive categories only from folder names or storage roots.** Rejected because storage is provenance, not purpose; the library must group by how a skill is used.

## Consequences

Writable exports retain their category, while read-only categories are machine-local and do not travel with an exported provider bundle. Read-only classification needs one small JSON file and one serialized write per change.

A corrupt override file fails the list request instead of silently dropping user classifications. Skills with custom categories remain free-form labels; the fixed IDs are reserved for the two automatic rules and unclassified state.

Until LLM classification ships, an unmatched name stays unclassified until the user changes it. That is visible in the card library rather than hidden behind a guessed category.

## Verification

Covered by fixed-rule and override-store tests, written frontmatter route tests for `.dsh` and `.agents` roots, read-only override route tests, review-route tests for a shared `.agents` skill, card regrouping and category-edit component tests, and the assembled Web scenario at desktop and narrow widths. `build:artifacts`, `build:check`, localization, translation-pairing, client-package, and package-dependency checks cover the integration surfaces.
