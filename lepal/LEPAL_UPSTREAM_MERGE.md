# LePal upstream merge playbook

English | [中文](LEPAL_UPSTREAM_MERGE.zh.md)

This guide records the repeatable procedure for merging a DeepSeek Harness upstream release into the LePal fork. It supplements [the fork supplement](LEPAL.md#documentation-and-merge-policy); that policy still decides whether an upstream file may be edited.

## Before starting

1. Resolve the exact upstream tag or commit and the live pull-request head and base from their remotes; do not infer a branch name from memory or from a similar spelling.
2. Read the existing LePal decisions about version alignment, branding boundaries, telemetry defaults, and legal text before a conflict resolution changes any of them.
3. Start from a clean worktree and keep the old head in a backup branch, for example `git branch backup/<name> HEAD`.
4. Run `git merge-tree --write-tree --name-only <head> <upstream>` to list the conflict paths before touching the worktree.
5. Enable `git config rerere.enabled true` before replaying history so Git records repeated conflict resolutions.

## History strategy

Rebase the LePal commits onto the exact upstream commit when the branch may be rewritten. Replaying one commit at a time keeps the LePal intent visible, and `rerere` reuses resolutions when the same conflict shape appears again.

```sh
git config rerere.enabled true
git rebase <upstream-commit>
git add <resolved-files>
git diff --cached --check
git rebase --continue
```

When the pull-request branch or target rejects force pushes, do not use raw `git push --force`. Preserve the resolved tree and append a merge commit above the old remote head, or publish the resolution from a new branch through a pull request to the protected target. When a rewrite is allowed, update it only with `--force-with-lease` pinned to the exact old commit.

```sh
resolved=$(git rev-parse HEAD)
merge=$(git commit-tree "$resolved^{tree}" -p <old-remote-head> -p <upstream-commit> -m "Merge upstream <version>")
git checkout -B <branch> "$merge"
```

## Resolution rule

Resolve each hunk by intent, not by picking a side. Begin from the upstream structure, name the LePal invariant the hunk must preserve, and reapply that invariant to the new code or text. Never resolve a whole file with `--ours` or `--theirs`.

Inspect automatically merged hunks too: Git can silently combine duplicate manifest keys, renamed files, and generated blocks that each side touched without reporting a conflict. Search for stale old names and check every rename or modify/delete pair before accepting it.

## Conflict categories

### Brand and copy

Keep the upstream structure and every upstream-added locale key or feature, then reapply the LePal product name inside it. Do not restore an older localized block that drops the new keys; preserve dictionary key parity and the typed locale contracts.

### Desktop packaging and release

Keep upstream's new packaging, update, and release architecture, then adapt the LePal names through its shared helpers such as artifact naming, unpacked paths, and update payload filenames. Accept an upstream deletion only after checking that no live LePal reference remains, and keep the LePal update-service and disabled-by-default rules in the new structure.

### Client APIs and UI

Apply LePal components to the current upstream API instead of restoring the old API. In this merge, Client entry points and type imports moved to the `/client` subpath and brand-mark props lost `className`; update the LePal packages and their tests to the new contract rather than re-adding removed props or root imports.

### Settings and state

Merge LePal fields into upstream's current schema, validation, migration, and versioned writer. Do not bring back the old writer to avoid adapting a field; update the file tests and UI tests together, including fields such as startup-page policy and the installed-version display.

### Service injection and routed APIs

Cordis only permits a plugin to read the services it declares in `inject`. When a helper such as `connection.admit()` reads a sub-service, the plugin must inject that sub-service too, for example `connection.authentication`; otherwise Cordis throws before the route body runs and the WebServer returns an empty 400.

For a routed API, verify the real method, URL, status, and response body, not only the UI. Add the missing service to the plugin's inject list and provide its mock in route tests so the route can execute.

### Snapshots and generated output

Do not hand-merge large session JSONL files. Preserve automatically merged lines, choose the LePal side for its conflict blocks, and refresh the affected expected output with the owning replay or refresh tool. Without an API key, use the repository's keyless refresh path, then review every generated diff.

When a test fails only because a LePal product surface intentionally hides an upstream control, adapt the test's stable navigation or boot marker instead of restoring the hidden control. This change belongs in the test-support layer; a failure of the shipped behavior still needs a product fix.

### Versions, dependencies, and lockfiles

LePal does not maintain an independent product version. Align every package version to the upstream release, including packages added by LePal, and avoid a mixed-version workspace when only conflict files keep an old value.

A dependency-list conflict can leave duplicate entries and invalid JSON after a block-level choice. Rebuild the root manifest from the complete upstream list, reapply only actual LePal additions, and regenerate `pnpm-lock.yaml` with the repository's declared pnpm version.

## Verification

Run the narrow checks for the changed surface, then the repository gates that cover the whole merge. Do not treat a clean rebase as verification.

```sh
pnpm run build:artifacts
pnpm run build:check
pnpm run test:docs
pnpm exec vitest run <affected-specs>
```

On a memory-constrained host, use the native compiler and serial execution in [the build and type-check guide](LEPAL_BUILD_CHECK.md) instead of running both aggregate checks concurrently with the default compiler.

Use the pnpm version declared by `packageManager`; a mismatched global pnpm can trigger an automatic install against the new lockfile. Check `git diff --cached --check`, leftover conflict markers, and JSON or JSONL parsing before every `rebase --continue`.

For Desktop or packaging changes, run a local packaging smoke and launch the packaged application. If the host lacks SwiftPM caches, C++ standard headers, Electron archives, or primary-runtime assets, use [the macOS packaging environment guide](LEPAL_MACOS_PACKAGING_ENVIRONMENT.md) and verify every cached archive against its lock digest.

## Runtime debugging

Launch the packaged app with its debug port and the inherited harness environment removed, then inspect the real browser page or attach a Playwright connection to it.

```sh
env -u ELECTRON_RUN_AS_NODE -u DSH_HOME <app>/Contents/MacOS/LePal --remote-debugging-port=9222
```

Capture failed responses with their URL and body. An empty 400 from this host usually means a route handler threw before writing its JSON; reproduce the route in the source Web profile and read the thrown exception instead of changing the browser copy.

## PR handoff

Confirm the actual remote branch name with `git ls-remote` before creating a pull request, and put only the intended commits on the source branch. A protected target such as `le-pal-rc` receives changes through a pull request, not a direct push or a force push.

The workflow that consumes a branch only runs from that branch: a Windows packaging variable or workflow change must be merged into `le-pal-rc` through a PR even when the same commit also exists on another branch. Report the exact commits, base, head, and checks in the PR description, and leave only verified changes on the source branch.
