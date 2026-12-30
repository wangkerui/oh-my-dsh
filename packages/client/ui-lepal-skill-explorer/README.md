---
description: "Provide the LePal Skill Explorer package and its bundled skill-creator."
kind: "package-reference"
---

# @deepseek-ai/dsh-client-ui-lepal-skill-explorer

English | [中文](README.zh.md)

## Summary

This package owns the LePal Skill Explorer host half, the bundled skills it ships, and the browser panel. It registers `skill-creator` and `skill-reviewer` through `ctx.skills`, serves grouped metadata, guarded file operations, and review tasks over authenticated routes, and mounts a card library with skill-creator-guided creation, editing, reviewed local import, reviewed ClawPartner batch import, and the LePal skill marketplace in LePal Web and Desktop.

## Table of Contents

- [Use this package](#use-this-package)
- [Understand the implementation](#understand-the-implementation)
- [Further Exploration](#further-exploration)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)
- [Dev Note](#dev-note)

-----

<a id="use-this-package"></a>
## Use this package

The shipped LePal compositions mount this package. It requires no configuration, but local, marketplace, and ClawPartner import review use the current default model.

The Skill marketplace action lists published skills as cards from the configured LePal portal service, shows their versions and release notes, toggles subscriptions, and installs a selected version through the same destination, optional AI review, confirmation, and result wizard as local import. A Back to skill list action returns from the marketplace to the local card library. Browsing, subscribing, installing, and sharing require the local LePal account; signed-out pages point to the account menu at the bottom left instead of showing marketplace data or another sign-in control, and the marketplace does not repeat the signed-in account identity. Local skill cards expose Share only when the stored AI review is approved with verdict `allow` or `allow-with-warnings`, and the Host re-checks that verdict and the current content digest before uploading. Sharing publishes the skill or a new immutable SemVer version.

### When to choose it

Choose it when a LePal build should expose the bundled `skill-creator` skill and the native Skill Explorer panel. The package is additive: it does not replace the upstream skill registry or filesystem provider.

### Minimal configuration

The package has no required configuration fields. Review limits, create-generation limits, marketplace request deadlines, and an optional explicit model route can be set in `cordis.yml`: `reviewTimeoutMs`, `reviewTtlMs`, `maxCandidates`, `maxReviewFiles`, `maxReviewBytes`, `maxFileBytes`, `maxOutputTokens`, `createTimeoutMs`, `createTtlMs`, `createMaxInputBytes`, `createMaxOutputTokens`, `createMaxContentBytes`, `marketRequestTimeoutMs` (default `15000`), `marketTransferTimeoutMs` (default `120000`), `provider`, and `model`. `provider` and `model` are supplied together; omission uses `agentDefaultModel`.

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

The host half registers a `SkillProvider` at `BUNDLED_SKILL_RANK`. It reads the bundled `skill-creator` and `skill-reviewer` instructions, removes the YAML frontmatter, and exposes both definitions. The file and its Apache-2.0 license and NOTICE are shipped under `skills/`. Exact Web routes list, read, preview, create, update, enable, classify, export, trash, import, and review local and ClawPartner imports; every route passes through Connection admission, and writes re-resolve the scanned path. Zip import is the default; the directory picker is packed into the same archive in the browser. The ClawPartner page lists directory bundles and flat Markdown skills from `~/.pal/workspaces/default/skills`, previews one candidate's instruction body and bounded file list, and imports the selected batch. Only skills installed in ClawPartnerDesktop appear in this page; ClawPartner skill marketplace downloads can use local import or be installed in ClawPartnerDesktop first. Every candidate is revalidated on the Host before preview, review, or import and uses the same bounded archive pipeline, with outcomes retained per candidate. A selected ClawPartner batch is merged into one Host-owned source; the final review step reviews that source, and the reviewed-import route consumes the retained snapshot.

Marketplace routes are `GET /api/lepal-skill-explorer/market/catalog`, `GET /api/lepal-skill-explorer/market/detail`, `POST /api/lepal-skill-explorer/market/subscribe`, `GET /api/lepal-skill-explorer/market/download`, and `POST /api/lepal-skill-explorer/market/share`. They read the current access grant through `ctx.lepalAuth.getAccessGrant()` and call the sibling LePal portal's `/portal-api/skills*` API with the OAuth Bearer token; a missing, expired, or rejected grant returns `LEPAL_LOGIN_REQUIRED`, while a temporary refresh failure returns 503 `LEPAL_AUTH_REFRESH_UNAVAILABLE` and keeps the local grant. The browser never receives the token. Download bytes are handed to the same import-review, reviewed-commit, and skipped-import routes as a local zip. Share resolves the writable local path, requires a tracked `approved` review with `allow` or `allow-with-warnings` and a matching content digest, exports the bounded archive, and publishes it with the requested SemVer version and optional title and changelog.

A local or ClawPartner import chooses its destination before the optional final review step. Before the model call, the Host runs deterministic checks over every file in the candidate: credential files, executable or macro-enabled payloads, nested archives, secrets, dangerous command patterns, dynamic execution, and scriptable SVG assets. High-risk local findings end the review without a model call. Otherwise the Host parses the source and sends `SKILL.md` and each file with local findings to the default model in separate single-file requests within the configured limits, together with the bundled `skill-reviewer` instructions; files that pass local checks are not sent. It asks for a verdict, findings, residual risk, and a built-in catalog category. The Host merges per-file verdicts and findings and keeps the category from the `SKILL.md` request. A `SKILL.md` that cannot fit the AI review limits blocks the review as needing human review, and flagged text files omitted by review limits retain their local findings with a coverage finding. Review findings carry a local or AI source and a rule summary, and the running review reports the current file and check type on one line plus reviewed skill and AI-file counts. The browser polls task status, can cancel or manually skip the task, and imports only the reviewed source after explicit confirmation. A passing review (`allow` or `allow-with-warnings`) automatically enables the skill; a `block`, `needs-human-review`, model-error, or skipped review is still importable but the Host forces the skill disabled. The pending source and model output are retained in memory only until the task's TTL expires; the resulting per-skill review status and content digest are durable.

The AI classifier may return only ids from a built-in catalog: `office`, `content`, `data`, `research`, `development`, `collaboration`, `automation`, and `other`. Anything outside that set becomes `other`; the model cannot invent categories. The browser exposes the same built-in choices while confirming an import, creation, or edit. A writable skill's review status is stored in `$DSH_HOME/skill-explorer/reviews.json` with a digest of the reviewed content, ignoring only the managed category and enable-state frontmatter keys. Enabling calls the Host gate, which rejects an unapproved, skipped, errored, or content-changed skill. The skill card can start another AI review; it writes the reviewed category, updates the digest, and automatically enables the skill on a passing verdict.

The create wizard keeps a manual path but defaults to skill-creator: the user describes the workflow, the Host asks the default model for a structured draft, and the draft can be refined with another instruction. Manual and generated drafts both end at the same AI review and classification step as import. The Host retains the exact candidate source in memory, writes it only after confirmation, and disables the result when review fails, is skipped, or returns an unapproved verdict. Editing uses the same step: the Host packages the existing resources with the edited SKILL.md, reviews that source, and commits only the retained version. A passing edit automatically enables the skill; an unapproved or skipped edit saves but forces it disabled.

Creation, editing, import, and review use one result block that names the operation, its final enable state, and any per-skill import outcomes; skipped imports include the reason. The result is the final step of the same guided wizard, so the standard Previous control returns to review and starts a fresh review. The wizard keeps the final confirmation visible until the user returns to the skill list. Returning to the list, including canceling a wizard, refreshes it while preserving the current search, active filters, and collapsed groups. When the write succeeds but the refresh fails, the confirmation remains visible beside a refresh error and retry control.

Usage classification is Host-owned. An explicit category in a writable skill's `category` frontmatter is used as-is; a skill without one remains unclassified until the user chooses a category or a reviewed classification supplies one. Skill names do not determine categories. Display order is `data`, `research`, `office`, `automation`, `content`, `development`, `collaboration`, `other`, then custom labels and `unclassified`. A category chosen for a read-only skill is stored in `$DSH_HOME/skill-explorer/categories.json` so provider files remain untouched; serialized writes preserve sibling overrides. Built-in skills are read-only and hidden by default; the Filter → Show → Built-in toggle reveals them. The browser half registers the sidebar row, keyed center page, purpose-grouped card library, category filter and editor, and guided subpages. Destination selection uses guided global/workspace cards followed by an explicit Workspace selector. Cards show a concise skill description; other details stay hidden behind an information HoverCard, with click-to-pin behavior for touch and keyboard users. Export and the category submenu live in the card's more menu; deletion and its confirmation remain there for writable skills. The information view does not repeat the category. The card review button stays named AI review while classification runs as part of that operation.

</details>

-----

<a id="further-exploration"></a>
## Further Exploration

- [Skills subsystem](../../../docs/subsystems/skills.md) — provider registry and skill loading.
- [skill-filesystem](../../skill/skill-filesystem/README.md) — the filesystem provider this package complements.
- [Skill Explorer plan](../../../lepal/LEPAL_P1_PLAN.md) — P1 UI, import, and file-operation scope.

-----

<a id="model-experience"></a>
## Model Experience

Indirectly, through `dsh-tool-skill`, which renders this package's bundled `skill-creator` and `skill-reviewer` catalog entries and selected instruction bodies to the model. Local and ClawPartner imports, creations, and edits also send separate auxiliary requests to the default model: the bundled reviewer instructions, one selected candidate file each (`SKILL.md` and locally flagged files) within the configured limits, the built-in category catalog, and a request for one JSON review result per file. The create wizard sends the bundled skill-creator instructions plus the user's description or current draft and asks for one structured skill draft.

#### KV Cache effect

Both bundled names and descriptions enter the skill catalog whenever the package is mounted. Loading either body changes the request prefix at the tool-skill insertion point. Editing a body does not change its catalog entry until its description changes. Each import-review request carries its own candidate payload; the stable reviewer system prompt and built-in category catalog may share a provider cache prefix, but candidate file text changes independently. Create-generation requests share the stable skill-creator instructions but carry a new prompt or draft each time.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>


The package deliberately limits writes to the four roots it scans: project and user `.dsh/skills`, plus project and user `.agents/skills`. Harness roots resolve from `$DSH_HOME` (default `~/.lepal`); shared agent roots resolve from `$DSH_AGENTS_HOME` (default `~/.agents`). Category edits, edits, reviews, enablement, and deletion all accept those same roots, so a row listed as writable never fails its write.

- **Archive bounds** — exporting, reviewing, or importing one skill bundle rejects more than 20,000 entries, 64 MB unpacked, or 32 MB compressed.
- **Provider-owned skills are read-only** — bundled and provider-file entries do not offer edit, delete, or enable controls.
- **Registry plus local roots** — the list merges the Host registry with the four scanned roots; custom provider roots use the registry path only and remain read-only.
- **Import is create-only** — archive and ClawPartner imports skip existing names; the UI reports the reason and never overwrites.
- **Pending review jobs are memory-only** — an in-flight source, progress, and partial model output expire with the configured TTL and are not written to a Session log. A canceled or expired import, creation, or edit must be reviewed again; completed writes retain only the bounded review status, summary, findings, and content digest.
- **Legacy untracked skills are not gated** — skills without a stored review record, including pre-existing or manually created skills, keep their current enable behavior until a tracked import, edit, or review creates a record.
- **External edits are detected at enable time** — a skill changed outside the Explorer keeps its displayed review status until the Host digest check runs when enabling, then becomes pending.
- **Generated drafts contain instructions only** — the create wizard does not run creator scripts or generate resource binaries; additional files remain a manual edit or import step.
- **Two bundled skills** — `skill-creator` writes skills; `skill-reviewer` performs a static pre-import safety review.
- **Python helpers are optional** — `package_skill.py` and `aggregate_benchmark.py` use only the Python standard library; the skill still works without Python.
- **Apache-2.0 asset** — `skills/skill-creator` remains under its upstream license; the package itself is MIT.

<a id="dev-note"></a>
### Dev Note

The bundled skill is an adaptation, not a vendored copy. See `skills/skill-creator/NOTICE` for the source and modifications.
