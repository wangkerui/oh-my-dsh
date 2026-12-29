---
kind: upgrade-guide
description: "LePal runtime service addresses come from the lepal-services cordis.patch.yml row, packaged defaults, or source LEPAL_PORTAL_URL instead of per-service runtime environment variables."
---

# LePal runtime overrides use the lepal-services patch row

English | [中文](guide.zh.md)

## Change

LePal resolves the auth server origin, feedback collector URL and token, and plugin index URLs from the `lepal-services` row in the profile or home `cordis.patch.yml`. Packaged `dshLePalPortal` defaults remain the built-in values, and source/development runs derive them from `LEPAL_PORTAL_URL`. Runtime resolution no longer reads `LEPAL_AUTH_SERVER_URL`, `LEPAL_FEEDBACK_SERVER_URL`, `LEPAL_FEEDBACK_SERVER_TOKEN`, or `LEPAL_PLUGIN_INDEX_URLS`. The build-time `LEPAL_PORTAL_URL` and optional `LEPAL_FEEDBACK_SERVER_TOKEN` packaging settings keep their existing meaning. Update feed and mandatory-update policy configuration are packaged Electron metadata by default; a packaged Desktop build that enables updates can redirect their server origin at runtime with `updateServerUrl` in the same row while retaining the packaged release ID, target path, and channel.

## Migration

1. If you only use packaged defaults or set `LEPAL_PORTAL_URL` for source runs, no action is needed.
2. To override an address at runtime, add a `lepal-services` row to `$DSH_HOME/cordis.patch.yml` or the profile's `cordis.patch.yml`: set `authServerUrl` for the auth origin, `feedbackServerUrl` for the full OTLP/HTTP logs endpoint, `feedbackServerToken` for its Bearer token, and `pluginIndexUrls` for the ordered index list. Only set fields that differ from the defaults.
3. Replace an old `LEPAL_FEEDBACK_SERVER_URL` / `LEPAL_FEEDBACK_SERVER_TOKEN` pair with `feedbackServerUrl` / `feedbackServerToken`. An overridden feedback URL needs its own token; the packaged token is reused only while the packaged endpoint remains selected.
4. To redirect Desktop updates at runtime, set `updateServerUrl` in the same row to an HTTP(S) origin; the packaged test policy accepts HTTP only when it allows insecure HTTP. The release ID must still match the update server and packaged feed path.
5. Remove obsolete per-service variables from launch scripts and `.env` files. Keep `LEPAL_FEEDBACK_SERVER_TOKEN` only in packaging settings when the packaged build should embed an ingest token.
6. Restart LePal and confirm `lepal --profile <name> --dump-config` shows the intended `lepal-services` row. `DSH_TELEMETRY_DISABLED` still disables feedback upload regardless of the patch row.
