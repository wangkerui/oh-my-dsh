# LePal privacy and data flows

English | [中文](LEPAL_PRIVACY.zh.md)

This page describes the data flows of the LePal Desktop and Web product. It is engineering documentation, not a legal privacy policy.

## Local data

LePal stores its home under `~/.lepal` by default: sessions, workspace records, settings, logs, and any credentials you configure. Workspace files and project skills remain in the directories you choose. Uninstalling the application does not delete `~/.lepal` or your workspaces.

## Model requests

When you run a task, the prompt, relevant conversation context, file contents read by tools, and tool results are sent to the model provider configured in Settings → Models. LePal does not add a proxy or a second provider. If you configure DeepSeek or another external provider, that provider's terms and privacy policy apply to those requests.

## Product analytics and session feedback telemetry

The upstream product analytics and session feedback telemetry implementations remain in the source tree, but the LePal Desktop and Web composition disables them by default:

- `desktop-product-telemetry` and `product-analytics` are disabled.
- `session-telemetry-otel` runs in `DISABLED` mode.

A LePal-owned collector is not configured. Enabling either path later requires an explicit composition change and a documented endpoint; LePal does not enable or document an upstream DeepSeek collector.

The `lepal` CLI launcher also defaults the session-telemetry opt-out. Only an explicitly empty `DSH_TELEMETRY_DISABLED` value opts back in.

## Feedback entry

The sidebar feedback entry opens the configured HTTPS collection page in your system browser. LePal does not append account, device, workspace, or session data to that URL. The page is operated by a third party and is governed by its own terms and privacy policy.

## Updates and account

Automatic updates are disabled by default; a packaged LePal build carries no update feed and does not check an upstream update service. The account login and account UI are not mounted in the LePal composition.

## Plugins and tools

Installed plugins, MCP connections, web search or fetch tools, and model providers may make their own network requests. Their behavior is controlled by the plugin or configuration you enable and is outside LePal's own telemetry paths.

## Local diagnostics

Crash reports and logs are written under the LePal application data and log directories. LePal does not upload them automatically. Share them only when you choose to.

## Removing data

To remove LePal data, quit the application and delete `~/.lepal`, the LePal application data directory, and any workspace `.dsh` or `.agents` skill directories you created. Removing a workspace is a separate action and is not part of uninstalling the application.
