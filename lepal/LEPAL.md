# LePal fork supplement

English | [中文](LEPAL.zh.md)

This repository is a LePal product layer on the DeepSeek Harness engine. The inherited [README](../README.md) and everything under `docs/` continue to describe the shared upstream engine. This supplement records only the LePal-specific differences, so upstream documentation can remain unchanged and merges stay narrow.

## Product boundary

LePal uses its own display name, blue-diamond artwork, `com.lepal.harness` application identity, and `lepal` public command. The desktop app uses LePal application data, while the CLI and desktop share the selected LePal home. Official DeepSeek Harness remains separately installable.

Internal engine identifiers are deliberately unchanged: `@deepseek-ai/dsh-*` package names, `DSH_HOME`, `DSH_DESKTOP_*`, `dsh` manifest fields, `dsh-app://`, SDK type names, Session formats, and wire protocols.

## Running LePal

From source, the upstream development launcher remains `pnpm dsh`:

```sh
pnpm install
pnpm dsh web
```

An installed LePal package exposes only `lepal`, with no installed `dsh` alias:

```sh
lepal web
lepal --profile headless "summarize this repository"
lepal plugin --profile web list
```

The default data directory is `~/.lepal`. LePal does not inspect, copy, migrate, or delete `~/.dsh`. Set `DSH_HOME` only when an explicit shared or alternate home is required. The first-use workspace directory is under `<Documents>/lepal`; the inherited workspace-controller README still describes the upstream path and is intentionally unchanged.

## P0 product behavior

Every Desktop process launch shows the LePal startup page before the workspace; the [Desktop startup page](LEPAL_DESKTOP_STARTUP.md) records its behavior. It performs no account, credential, endpoint, or model-discovery operation.

The blank-session headline presents the mission as “服务实体 装备未来” in Chinese and “Serves the Real Economy, Equips the Future” in English.

LePal is pronounced /ˈlə pæl/ (LUH-pal). The startup heading shows the transcription inline, and the Desktop About panel repeats it.

Account routes and account UI remain in the source tree but are disabled in the LePal Web and Desktop composition. Configure model providers later in Settings → Models. The existing credential and account implementations are retained so upstream merges do not need to resolve deleted modules.

Automatic updates are disabled by default: a packaged build carries no update feed, channel, or mandatory-update policy, and the Web update settings are not exposed. A packaging run may opt into the shared updater with the test deployment and an explicit LePal-owned HTTP(S) origin, including unsigned Windows and macOS packages; local unsigned defaults keep updates disabled unless the platform release file explicitly sets `DSH_DESKTOP_UPDATES_DISABLED=0`. Unsigned Windows packages use the shared NSIS updater; unsigned macOS packages use a ZIP replacement updater because Squirrel.Mac requires a stable code-signing requirement; signed packages use the shared Electron updater. Production deployments and upstream DeepSeek origins are rejected.

## P1 product identity

The model identity is LePal: the system prompt and the runtime-context lines name LePal, while the engine remains identified as DeepSeek Harness where the text describes the inherited implementation. The Desktop Settings version comes from `app.getVersion()`; LePal does not publish a separate product version.

Upstream product analytics and session feedback telemetry are disabled by default in the Desktop and Web composition and by the `lepal` CLI launcher. Their implementations and configuration remain in the tree for a future LePal-owned collector.

The LePal-specific client packages under `packages/client/ui-lepal-*` ship inside the LePal application.

## Documentation and merge policy

Upstream README, package README, and `docs/` files are not rewritten for branding. Add LePal-specific behavior in this supplement, `LEPAL_P0_PLAN.md`, the new upgrade guides, or a new package README. Keep standalone LePal Markdown documents in `lepal/`. Modify an upstream document only when a shared contract changed and leaving it unchanged would be factually unsafe.

Prefer additions over edits and edits over deletions. New brand packages, new locale rows, and new documentation files are preferred. The account backend, notification modules, and their test fixtures remain in the tree; the LePal composition hides their entries and the new brand welcome replaces the legacy account page. No upstream test fixture is removed. A legacy test that no longer describes a shipped LePal surface is skipped with a reason.

The Python SDK and Python runtime are unchanged in P0. They remain developer integrations for the upstream `dsh` command and are not a LePal launch surface until an additive adapter is accepted. The reason is recorded in the plan.

Generated reference pages follow their generators. When source command names or configuration defaults change, regenerate the affected catalog rather than hand-editing it.

When bringing in an upstream release, follow [the upstream merge playbook](LEPAL_UPSTREAM_MERGE.md) for the conflict and verification procedure.

## Release commands

Packaging is intentionally run by the release owner, not during ordinary development. Unsigned local macOS verification:

```sh
pnpm run package:desktop:mac:arm64:unsigned
pnpm run package:desktop:win:x64:unsigned
```

Run the Windows command on Windows. If the packaging host cannot reach GitHub but already has the Electron zip (for example under `apps/desktop/.desktop-build/downloads/`), set `DSH_DESKTOP_ELECTRON_ARCHIVE` to that zip to skip the network download and checksum fetch. To reuse the main worktree's Electron download and Desktop pnpm caches from a linked worktree, follow [the Desktop worktree cache guide](LEPAL_DESKTOP_WORKTREE_CACHE.md). Host toolchain and runtime-cache workarounds for local macOS packaging are recorded in [the macOS packaging environment guide](LEPAL_MACOS_PACKAGING_ENVIRONMENT.md). Run packaging from a real terminal: its runtime smoke creates a pseudo-terminal and can abort under a non-TTY runner. A harness shell that exports `ELECTRON_RUN_AS_NODE=1` must unset it for the command. Signed macOS and Windows packaging require the publisher and platform credentials defined in [the packaging guide](../apps/desktop/packaging/README.md). The exact production commands are recorded in [LEPAL_P0_PLAN.md](LEPAL_P0_PLAN.md).

## Documentation map

### Product behavior and changes

- [LEPAL_CHANGELOG.md](LEPAL_CHANGELOG.md) — user-visible changes by release.
- [LEPAL_DESKTOP_STARTUP.md](LEPAL_DESKTOP_STARTUP.md) — the per-launch startup page, its copy, and workspace entry.
- [LEPAL_PLUGIN_EXCEPTIONS.md](LEPAL_PLUGIN_EXCEPTIONS.md) — default-enabled optional plugins, the hidden official connectors catalog, and the built-in internal plugin index.

### Development and release

- [LEPAL_BUILD_CHECK.md](LEPAL_BUILD_CHECK.md) — what `build:check` checks, memory limits, and local verification commands.
- [LEPAL_DESKTOP_WORKTREE_CACHE.md](LEPAL_DESKTOP_WORKTREE_CACHE.md) — reusing the main worktree's Electron and Desktop pnpm caches.
- [LEPAL_MACOS_PACKAGING_ENVIRONMENT.md](LEPAL_MACOS_PACKAGING_ENVIRONMENT.md) — macOS host workarounds for C++ headers, Electron archives, and primary-runtime caches.
- [LEPAL_UPDATE_SERVER.md](LEPAL_UPDATE_SERVER.md) — enabling the shared updater and the internal update server protocol.
- [LEPAL_UPSTREAM_MERGE.md](LEPAL_UPSTREAM_MERGE.md) — resolving upstream merge conflicts, validation, and PR handoff.

### Plans and acceptance records

- [LEPAL_P0_PLAN.md](LEPAL_P0_PLAN.md) — accepted decisions, implementation boundary, commands, and acceptance.
- [LEPAL_P1_PLAN.md](LEPAL_P1_PLAN.md) — implemented P1 product scope, verification state, and deferred work.
- [LEPAL_P0_DEFECTS.md](LEPAL_P0_DEFECTS.md) — P0 defects found during acceptance and their handling decisions.
- [LEPAL_P1_IDENTITY_LEGAL_PLAN.md](LEPAL_P1_IDENTITY_LEGAL_PLAN.md) — P1 product identity and legal-attribution plan.

### Legal and privacy

- [LEPAL_LEGAL.md](LEPAL_LEGAL.md) — licensing, attribution, trademarks, and distribution boundaries.
- [LEPAL_PRIVACY.md](LEPAL_PRIVACY.md) — local data, model requests, telemetry defaults, and feedback entry.
- [NOTICE](../NOTICE) and [LEPAL_THIRD_PARTY_NOTICES.md](LEPAL_THIRD_PARTY_NOTICES.md) — fork attribution and LePal-specific third-party notices.

### Upgrade guides and decisions

- [LePal command guide](../docs/upgrade-guide/v0.2.2-rc.5/lepal-cli-command/guide.md) — migrating scripts from `dsh` to `lepal`.
- [LePal home guide](../docs/upgrade-guide/v0.2.2-rc.5/lepal-home-directory/guide.md) — moving data to `~/.lepal` manually.
- [LePal Desktop identity guide](../docs/upgrade-guide/v0.2.2-rc.5/lepal-desktop-identity/guide.md) — coexistence with official DeepSeek Harness.
- [LePal P0 Agent Note](../.agents/notes/implemented/architecture/2026-11-29-lepal-p0-independent-brand.md) — rationale and alternatives.
