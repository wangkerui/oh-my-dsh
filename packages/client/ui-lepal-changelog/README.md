---
description: "Show released LePal changes as a Settings page."
kind: "package-reference"
---

# @deepseek-ai/dsh-client-ui-lepal-changelog

English | [中文](README.zh.md)

## Summary

This package adds the LePal Changelog page to Settings. Every released version renders newest first with its user-visible points; entries are bundled with the browser bundle, so the page needs no Host or network access. The package adds no settings and no model-visible content.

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

The shipped LePal compositions mount this package. It needs no installation, enablement, or configuration.

### When to choose it

Choose it when a LePal build should expose release notes inside Settings. The page is additive: it registers one `settings.section` contribution and touches no existing section.

### Minimal configuration

The package has no configuration fields.

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

`apply` registers the `changelog` dictionaries and one `settings.section` contribution (`id: 'changelog'`, order 90). The section renders the entries from `src/client/entries.ts`, newest first, with a `Latest` badge on the first entry. Locale keys name each group and point, so every rendered string stays in the dictionary.

</details>

-----

<a id="further-exploration"></a>
## Further Exploration

- [ui-settings](../ui-settings/README.md) — owns the `settings.section` slot contract.
- [ui-settings-general](../ui-settings-general/README.md) — the shell that renders Settings navigation and sections.

-----

<a id="model-experience"></a>
## Model Experience

None, as the package contributes browser presentation only.

#### KV Cache effect

None; this package neither assembles nor sends a model request.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

- **Unread badge** — the page does not mark new releases in the Settings navigation yet.
- **Two languages** — entries ship in English and Simplified Chinese; other locales fall back to English.

<a id="dev-note"></a>
### Dev Note

Entries live in `src/client/entries.ts`; keep [LEPAL_CHANGELOG.md](../../../lepal/LEPAL_CHANGELOG.md) in step when adding a release.
