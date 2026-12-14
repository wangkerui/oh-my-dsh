# LePal Desktop startup page

English | [中文](LEPAL_DESKTOP_STARTUP.zh.md)

This supplement records the LePal-specific Desktop startup surface. The inherited [Desktop README](../apps/desktop/README.md), which describes the upstream account onboarding flow, stays unchanged.

## Every launch

Every Desktop process launch opens the branded startup page after the Host reports its language and theme preferences and before the workspace appears. At that point the page is the only visible window; the workspace window stays hidden until the user acts.

- Selecting “Get started” opens the workspace and closes the startup page.
- Closing the startup page without entering quits on Windows; macOS keeps running in the Dock, and activating the application again rebuilds the page.
- Cancelling a quit that started from the startup page shows the page again.
- Dock, tray, and `lepal://open` activation after the workspace is entered show the workspace rather than the page.

## Startup policy

`startupPage` in `desktop/settings.json` selects when the page appears: `every-launch` (default), `once`, or `signed-out`. Settings → General exposes the same choice, and the next launch applies it. `once` reads and writes the earlier `welcome.json` completion record. `signed-out` checks for stored account credentials and treats an unavailable account surface as signed out, so the page still appears.

## Copy

The heading reads **LePal** /ˈlə pæl/ (LUH-pal), your **Le**asing **Pal**. Montserrat Medium 500 renders LePal, Le, and Pal; Light 300 renders the remaining letters, so the name explanation needs no additional font asset. The company vision replaces the inherited product slogan: 成为金融租赁行业的领先者 in Chinese and “To become a leader in the financial leasing industry” in English.

## Workspace entry

Entry records whether a startup window exists or is still opening. The workspace receives `dsh-desktop:enter-workspace` even when the action settles before the page finishes loading, and a late opening completion clears the stale window reference before closing it.

## Update restart

A Windows installer restart carrying `--updated` shows the same page as an ordinary launch. Entering the workspace uses ordinary activation; the shell adds no foregrounding request and no always-on-top state. Other platforms follow the same path.

## Legacy completion state

Startup no longer reads or writes `welcome.json`. A record left by an earlier one-time welcome is ignored and never deleted.

## Verification

The Desktop renderer, window, startup, and main lifecycle tests cover this surface, and the conversation headline tests cover the mission. The [recurring brand startup decision](../.agents/notes/implemented/feature/2026-12-07-lepal-recurring-brand-startup.md) records the rationale and the alternatives.
