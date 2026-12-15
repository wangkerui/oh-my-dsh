---
description: "Edit the built-in WeKnora knowledge-base plugin row from Settings."
kind: "package-reference"
---

# @deepseek-ai/dsh-client-ui-lepal-weknora-config

English | [中文](README.zh.md)

## Summary

This package adds a LePal Settings page that reads, validates, and writes the built-in `weknora` plugin row. It edits the base URL, API key, tenant id, knowledge-base scope, agent id, tool switches, timeouts, citation URLs, and tool prefix, tests connectivity with unsaved values, and applies a saved configuration through `configEditor` without restarting. The API key never returns to the browser; the page receives only whether it is configured and its final four characters.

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

Choose it when a LePal build ships the built-in WeKnora plugin and should expose its configuration in Settings. The page edits the single `weknora` row; other WeKnora rows with different ids stay manually configured. The package adds no model tools of its own.

### Minimal configuration

The package has no configuration fields. The built-in `weknora` row reads `WEKNORA_BASE_URL`, `WEKNORA_API_KEY`, `WEKNORA_TENANT_ID`, `WEKNORA_KNOWLEDGE_BASE_IDS`, and `WEKNORA_AGENT_ID` when no profile override exists.

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

The Host half registers one authenticated `/weknora-config` prefix route with three actions: `GET state`, `POST save`, and `POST test`. State resolves effective fields in profile, environment, then default order and reports each field's source; the API key is reduced to its final four characters. Save validates the candidate with the WeKnora plugin's own `resolveConfig` and then calls `configEditor.edit()`, so Loader validates and reloads the row. Test probes `GET /knowledge-bases` with a short timeout and returns a stable failure code for localized browser copy. Request bodies and responses share Zod schemas in `src/contract.ts`.

The browser half registers one `settings.section` contribution (`id: 'weknora-config'`, order 80) and its `settings.section.icon` glyph. It loads state on mount, submits complete form values, and displays connection results with localized messages. Both dictionaries live in `src/client/locales.ts`.

</details>

-----

<a id="further-exploration"></a>
## Further Exploration

- [Config editor](../../boot/config-editor/README.md) — persists profile configuration and reconciles Loader.
- [Settings](../../client/ui-settings/README.md) — owns the `settings.section` slot contract.
- [LePal product supplement](../../../lepal/LEPAL.md) — records the product layer over the shared engine.

-----

<a id="model-experience"></a>
## Model Experience

None, as the package contributes browser presentation and profile configuration only; `dsh-weknora` owns the model-facing tools.

#### KV Cache effect

None; this package neither assembles nor sends a model request. Saving can change the tools `dsh-weknora` registers when the row reloads.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

- **Whole-config writes** — a save stores the complete effective configuration in the profile patch, so fields later changed through environment variables stay pinned to the saved values.
- **One row** — the page targets only the unique `weknora` row; additional WeKnora rows need manual configuration.
- **Probe scope** — the connection test calls `GET /knowledge-bases` only and does not exercise search, document reads, or ask.
- **Key storage** — saving writes the effective API key in plain text to the profile patch, including a key that came from the environment; clearing the saved key removes it from the patch.
- **Profile composition required** — the page is read-only without `configEditor` and reports a missing row when the `weknora` row is absent.
- **Two languages** — the page ships English and Simplified Chinese copy; other locales fall back to English.

<a id="dev-note"></a>
### Dev Note

The page is adapted from the standalone `dsh-weknora-config` plugin. Keep `src/contract.ts` in step with the WeKnora plugin's defaults and `resolveConfig` contract when upstream changes.
