---
description: "LePal client service addresses resolved from cordis.patch.yml overrides, environment, and packaged portal defaults."
kind: "package-reference"
---

# @deepseek-ai/dsh-lepal-services

English | [中文](README.zh.md)

## Summary

`dsh-lepal-services` provides the `lepalServices` Host service with the auth server origin, feedback collector URL and token, and plugin index URLs used by LePal compositions. Its `lepal-services` row is the runtime override point: edit that row in a profile or home `cordis.patch.yml` to replace packaged, environment-derived, or local-development defaults without rebuilding the application.

## Table of Contents

- [Use this package](#use-this-package)
- [Understand the implementation](#understand-the-implementation)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)
- [Dev Note](#dev-note)

-----

<a id="use-this-package"></a>
## Use this package

The shipped LePal Web and Desktop composition mounts this package as `lepal-services` and makes the auth, feedback, and plugin-market rows depend on its `lepalServices` service. Patch that row in `$DSH_HOME/cordis.patch.yml` or the profile's `cordis.patch.yml`; only the fields you set replace defaults:

```yaml
- id: lepal-services
  config:
    authServerUrl: https://auth.example.com
    feedbackServerUrl: https://feedback.example.com/v1/logs
    feedbackServerToken: replace-with-your-ingest-token
    pluginIndexUrls:
      - https://plugins.example.com/index.json
```

| Field | Meaning |
|---|---|
| `authServerUrl` | Browser-facing auth server origin. |
| `feedbackServerUrl` | Full OTLP/HTTP logs endpoint used in `FEEDBACK_ONLY` mode. |
| `feedbackServerToken` | Optional Bearer token for the feedback endpoint. |
| `pluginIndexUrls` | Ordered plugin index URLs; an explicit empty array disables built-in indexes. |
| `updateServerUrl` | Update server origin used by Desktop's Electron updater and mandatory-update policy; its packaged release, target, and channel path is preserved. |

Fields omitted from the patch keep the fallback order: packaged Desktop defaults, `LEPAL_PORTAL_URL` source/development derivation, then local-development defaults. Runtime per-service environment variables such as `LEPAL_AUTH_SERVER_URL` and `LEPAL_FEEDBACK_SERVER_URL` are intentionally not consulted. An overridden feedback URL needs its own `feedbackServerToken`; the packaged token is reused only while the packaged endpoint is still selected. `DSH_TELEMETRY_DISABLED` remains the hard telemetry opt-out.

`updateServerUrl` is read by the Desktop Electron main process from the same `lepal-services` row in the profile or home `cordis.patch.yml`; it is applied at startup and also moves the mandatory-update policy origin to that server. It requires a packaged build that already enables updates; HTTP is accepted only when the packaged test policy allows insecure HTTP. The packaged release prefix, target directory, channel path, and release ID remain unchanged.

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

`LePalServicesProvider.resolve` is a pure resolver over the row config and `process.env`. `LePalServicesProvider` extends `Service` and publishes that result as `ctx.lepalServices`. The shipped `packages/bundle/web-app/cordis.patch.yml` and `packages/experimental/plugin-market-bundle/cordis.patch.yml` read the service; `ui-lepal-auth` and `session-telemetry-otel` declare the service as an entry-level dependency so their config expressions evaluate after it is available.

</details>

-----

<a id="model-experience"></a>
## Model Experience

None, as this package only resolves configuration values and never touches prompts, messages, tools, or provider requests.

#### KV Cache effect

None; the package does not assemble or send provider requests.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

- The update override applies only to packaged Desktop builds with a packaged update source; Web and CLI profiles ignore `updateServerUrl`, and changing the update release ID still requires packaging configuration.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

The runtime override surface is the `lepal-services` row instead of requiring patches to restate the full auth, telemetry, or plugin-market config blocks. See [the LePal portal guide](../../../lepal/LEPAL_PORTAL.md) for the path rules and packaging contract.

</details>
