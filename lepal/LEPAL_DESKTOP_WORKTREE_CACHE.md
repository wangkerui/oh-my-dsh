# LePal Desktop worktree caches

English | [中文](LEPAL_DESKTOP_WORKTREE_CACHE.zh.md)

Use the main worktree's Electron download and Desktop pnpm store when packaging from a linked Git worktree. This avoids downloading the same dependencies again; it does not reuse compiled source output or target-specific package state.

## Reuse scope

`DSH_DESKTOP_PACKAGE_CACHE_DIR` shares only `downloads/` and `pnpm-store/` beneath the selected absolute directory. Each worktree keeps its own `apps/desktop/.desktop-build/targets/<target>/` for prepared runtimes, package sets, signing state, and artifacts, plus `.desktop-build/packaging-runs/` for logs. Repository `node_modules`, TypeScript and tsdown outputs, and other build artifacts are not shared by this setting.

Share writable caches only between trusted build jobs. Do not clean a cache while packaging is running; cache eviction is manual. See [Desktop runtime preparation](../apps/desktop/packaging/README.md#desktop-runtime-preparation) for integrity and lifecycle details.

## macOS arm64 example

Run this block from the new linked worktree root. Set `LEPAL_MAIN_ROOT` to the main worktree, not the current linked worktree:

```sh
LEPAL_MAIN_ROOT="/Users/kerry/ai/dsh/le-pal"
DSH_DESKTOP_PACKAGE_CACHE_DIR="$LEPAL_MAIN_ROOT/apps/desktop/.desktop-build" \
DSH_DESKTOP_NPM_REGISTRY="https://registry.npmmirror.com" \
DSH_DESKTOP_ELECTRON_ARCHIVE="$LEPAL_MAIN_ROOT/apps/desktop/.desktop-build/downloads/953a0a4266b4fe4d83c379b33897281a9229323d55abb2772fdb535e9f65039e/electron-v44.7.0-darwin-arm64.zip" \
pnpm run package:desktop:mac:arm64:unsigned
```

`DSH_DESKTOP_PACKAGE_CACHE_DIR` selects the main worktree's shared caches. `DSH_DESKTOP_NPM_REGISTRY` is optional and selects the npm mirror for package installation. `DSH_DESKTOP_ELECTRON_ARCHIVE` is also optional: setting it to an existing local zip skips the Electron download and checksum fetch; omitting it uses the normal download cache and verification path.

The archive above is an existing example for Electron 44.7.0 on macOS arm64. After the Electron version changes, print the version required by the current worktree and list the cached archives:

```sh
node -p "require('./apps/desktop/node_modules/electron/package.json').version"
printf '%s\n' "$LEPAL_MAIN_ROOT"/apps/desktop/.desktop-build/downloads/*/electron-v*-darwin-arm64.zip
```

Set `DSH_DESKTOP_ELECTRON_ARCHIVE` to one existing zip whose filename matches the printed version and target. Preparation fails when the selected file does not exist.

Run packaging from a real terminal. If the parent shell exports `ELECTRON_RUN_AS_NODE=1`, unset it for the command. Cache reuse does not skip the current source build, runtime integrity checks, or smoke checks. Unsigned DMG output remains in the current worktree under `apps/desktop/.desktop-build/targets/mac-arm64/unsigned-artifacts/`.
