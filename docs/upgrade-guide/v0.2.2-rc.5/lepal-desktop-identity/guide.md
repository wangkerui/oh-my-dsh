---
kind: upgrade-guide
description: "LePal uses a separate Desktop identity, lepal:// links, a brand-only startup page, and no automatic updates."
---

# Desktop uses the LePal application identity

English | [中文](guide.zh.md)

## Change

The Desktop application is named LePal and uses the `com.lepal.harness` application ID, separate Electron user data, and `lepal-*` installer names. It registers only `lepal://`; `dsh://` is no longer handled. Every process launch shows a brand-only page with “Get started”, and no browser sign-in or API-key form; configure models later in Settings. LePal does not perform automatic update checks and does not use the upstream DeepSeek update service. LePal and DeepSeek Harness can remain installed side by side.

## Migration

1. Install LePal from its signed installer. Do not uninstall DeepSeek Harness; LePal has a separate application identity and does not replace it.
2. Update links and integrations from `dsh://open` to `lepal://open`. Confirm that opening `lepal://open` brings LePal forward.
3. If a script or launcher referenced the old DeepSeek Harness executable or app bundle, change it to `LePal.app` on macOS or `LePal.exe` on Windows.
4. Start LePal, select “Get started”, and configure providers in Settings → Models. Confirm that a later launch shows the brand page again before entering the workspace.
5. To manage model credentials or provider settings, use Settings → Models. To install a later LePal build, download and run its installer; LePal does not update itself.
