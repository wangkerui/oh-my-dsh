# Agent Note: LePal recurring brand startup

Status: implemented

English | [中文](2026-12-07-lepal-recurring-brand-startup.zh.md)

## Problem

The [P0 independent-brand decision](../architecture/2026-11-29-lepal-p0-independent-brand.md) made the brand page a one-time first run and persisted completion in Electron user data. The product now requires the name explanation and company vision at every launch; a persisted skip would hide that identity after the first run.

## Decision

The startup heading is “LePal, your Leasing Pal”. Existing Montserrat Medium 500 emphasizes LePal, Le, and Pal while Light 300 carries the remaining letters; no font is added. The company vision replaces the inherited product slogan. The blank-session headline presents the mission as “服务实体 装备未来” and “Serves the Real Economy, Equips the Future”.

Every Desktop process launch shows the native brand page after Host preferences are ready and before the workspace appears. Get started enters the workspace without storing completion; a legacy `welcome.json` is neither read nor deleted. Once the workspace is entered, Dock, tray, and protocol activation do not reopen the page. Installer restart follows the same path without an additional foregrounding request.

Workspace entry records whether a brand window exists or is still opening. The workspace receives `dsh-desktop:enter-workspace` even when the action settles before `loadFile` completes, and a late opening completion clears the stale window reference before closing it.

## Consequences

Users confirm entry once per process launch. Closing the brand page, startup failures, language and theme selection, and cancelled-quit recovery retain their existing behavior. No completion-state migration or deletion runs.

This decision partially supersedes the launch policy in the [P0 independent-brand decision](../architecture/2026-11-29-lepal-p0-independent-brand.md). That record remains active for the independent application identity, command, data directory, packaging, and documentation boundaries.

## Alternatives considered

- Keeping a persisted one-time skip was rejected because later launches would hide the brand explanation and vision.
- Adding Montserrat Bold 700 was rejected because the existing Medium 500 supplies the requested emphasis without another font asset.
- Reopening the page on every activation was rejected because the requirement is process startup, not repeated interruption after the workspace is entered.

## Verification

Desktop renderer, window, startup, and main lifecycle tests cover the copy, per-launch entry, legacy-state exclusion, IPC ownership, and opening race. Conversation tests and Web snapshots cover the mission headline. Built artifacts, type checks, documentation checks, and real-renderer captures cover the assembled result.
