---
description: "Open the LePal feedback collection form from the sidebar footer."
kind: "package-reference"
---

# @deepseek-ai/dsh-client-ui-lepal-feedback

English | [中文](README.zh.md)

## Summary

This package adds a LePal-owned feedback entry beside Settings in the sidebar footer. Activating it opens the configured HTTPS collection form in a new tab. It contributes no Host behavior.

## Table of Contents

- [Use this package](#use-this-package)
- [Understand the implementation](#understand-the-implementation)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)

-----

<a id="use-this-package"></a>
## Use this package

The shipped LePal compositions mount this package. The default destination is the LePal collection form.

### Minimal configuration

Set `url` to another HTTPS collection form when a deployment needs a different destination. Non-HTTPS values fail at plugin load.

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

The browser half registers a `sidebar.footer.action` entry with an icon and localized label. The action opens the configured URL with `noopener,noreferrer`; it does not proxy, embed, or read the destination.

-----

<a id="model-experience"></a>
## Model Experience

None, as the browser entry only opens an external collection form.

#### KV Cache effect

None; the entry adds no prompt, tool, skill, or context to a model request.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

- **External destination** — the collection form is hosted by the deployment; LePal does not read its responses.
- **No in-app form** — the entry opens a separate tab instead of embedding a cross-origin page.

<a id="dev-note"></a>
### Dev Note

None.
