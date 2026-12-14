---
description: "Provide the LePal Skill Explorer package and its bundled skill-creator."
kind: "package-reference"
---

# @deepseek-ai/dsh-client-ui-lepal-skill-explorer

English | [中文](README.zh.md)

## Summary

This package owns the LePal Skill Explorer host half, the bundled skills it ships, and the browser panel. It registers `skill-creator` and `skill-reviewer` through `ctx.skills`, serves grouped metadata and guarded file operations over authenticated routes, and mounts browsing, creation, editing, archive import, and ClawPartner import tabs in LePal Web and Desktop.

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

The shipped LePal compositions mount this package. It requires no configuration.

### When to choose it

Choose it when a LePal build should expose the bundled `skill-creator` skill and the native Skill Explorer panel. The package is additive: it does not replace the upstream skill registry or filesystem provider.

### Minimal configuration

The package has no configuration fields.

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

The host half registers a `SkillProvider` at `BUNDLED_SKILL_RANK`. It reads the bundled `skill-creator` and `skill-reviewer` instructions, removes the YAML frontmatter, and exposes both definitions. The file and its Apache-2.0 license and NOTICE are shipped under `skills/`. Exact Web routes list, read, create, update, enable, export, trash, and import skills; every route passes through Connection admission, and writes re-resolve the scanned path. Zip import is the default; the directory picker is packed into the same archive in the browser. The ClawPartner tab lists directory bundles and flat Markdown skills from `~/.pal/workspaces/default/skills` and supports individual and selected-batch imports. Only skills installed in ClawPartnerDesktop appear in this tab; ClawPartner skill marketplace downloads can use archive import or be installed in ClawPartnerDesktop first. Every candidate is revalidated on the Host and uses the same bounded archive pipeline, with outcomes retained per row. The browser half registers the sidebar row, keyed center page, and tabs.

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

Indirectly, through `dsh-tool-skill`, which renders this package's bundled `skill-creator` and `skill-reviewer` catalog entries and selected instruction bodies to the model.

#### KV Cache effect

Both bundled names and descriptions enter the skill catalog whenever the package is mounted. Loading either body changes the request prefix at the tool-skill insertion point. Editing a body does not change its catalog entry until its description changes.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>


The package deliberately limits writes to scanned user and project skills; these are current constraints, not hidden behavior.

- **Provider-owned skills are read-only** — bundled and provider-file entries do not offer edit, delete, or enable controls.
- **Registry plus local roots** — the list merges the Host registry with project and user skill roots; custom provider roots use the registry path only.
- **Import is create-only** — archive and ClawPartner imports skip existing names; the UI reports the reason and never overwrites.
- **Two bundled skills** — `skill-creator` writes skills; `skill-reviewer` performs a static pre-import safety review.
- **Python helpers are optional** — `package_skill.py` and `aggregate_benchmark.py` use only the Python standard library; the skill still works without Python.
- **Apache-2.0 asset** — `skills/skill-creator` remains under its upstream license; the package itself is MIT.

<a id="dev-note"></a>
### Dev Note

The bundled skill is an adaptation, not a vendored copy. See `skills/skill-creator/NOTICE` for the source and modifications.
