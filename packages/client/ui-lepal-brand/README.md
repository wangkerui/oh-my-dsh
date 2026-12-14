---
description: "Show the LePal name and mark in the sidebar and on the blank home."
kind: "package-reference"
---

# @deepseek-ai/dsh-client-ui-lepal-brand

English | [中文](README.zh.md)

## Summary

This package supplies the LePal mark and name in the sidebar and the LePal mark on the blank home. The shipped Web and Desktop compositions mount it instead of the official brand plugin, so both build profiles show the same brand. The package adds no settings and no model-visible content.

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

The shipped Web and Desktop compositions mount this package. It needs no installation, enablement, or configuration.

### When to choose it

Choose it when the product must present LePal instead of the upstream DeepSeek Harness brand. Compose this package in place of `ui-brand-official`; the two packages are alternative occupants for the same sidebar slots. This package does not provide the official home frame, so the blank home keeps its undecorated background.

### Minimal configuration

The package has no configuration fields.

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

`apply` installs three occupants as one declaration-aware registration set: `sidebar.brand.mark`, `sidebar.brand.name`, and `conversation.hero.brand.mark`. Nested `ctx.slots.inject()` calls wait for all three declarations, so activation order does not matter, a collapsed declaration withdraws the complete set, and the set installs again after redeclaration. The mark is one inline SVG shared by the sidebar and hero; it is decorative, and the sidebar name carries the product text.

</details>

-----

<a id="further-exploration"></a>
## Further Exploration

- [ui-sidebar](../ui-sidebar/README.md) — declares the sidebar brand slots and renders their fallbacks.
- [ui-conversation](../ui-conversation/README.md) — declares the blank-home brand slot.
- [Web Client architecture](../../../docs/subsystems/web-client.md) — how browser plugins and slots load.

-----

<a id="model-experience"></a>
## Model Experience

None, as the package contributes browser presentation only.

#### KV Cache effect

None; this package neither assembles nor sends a model request.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

- **Fixed artwork** — a deployment that needs another glyph composes another occupant package.

<a id="dev-note"></a>
### Dev Note

None.
