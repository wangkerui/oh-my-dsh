# LePal build and type-check workflow

English | [中文](LEPAL_BUILD_CHECK.zh.md)

`pnpm run build:check` type-checks the repository-wide test and script programs without building packages. This page records what it runs, why it can exhaust a memory-constrained host, and the commands used for local verification. It supplements [the upstream development guide](../docs/development.md#typescript-project-layout); the upstream guide remains the authority for compiler implementations and the build layout.

## What build:check runs

`pnpm run build:check` starts `tsx scripts/build.ts --scope check`, which runs two gates concurrently:

```text
tsc -p tsconfig.host.json
tsc -p tsconfig.client.json
```

Each tsconfig is an aggregate program for the repository's tests, e2e tests, scripts, benchmarks, and snapshots. In the current workspace the Host program contains about 9,900 files and the Client program about 4,000. The command does not restrict the check to the changed package.

Project mode (`-p`) reads the package declarations already emitted under each package's `lib/types/` and never compiles a project reference. `build:check` neither detects nor rebuilds missing or stale `build:artifacts` output; missing declarations appear as compiler errors. Run `pnpm run build:artifacts` first, or use `pnpm run build`, which schedules artifacts and both aggregate checks in one dependency graph.

TypeScript's incremental state only shortens a check when the compiler, configuration, declarations, and source files are unchanged. Adding or removing packages, changing project references, rebuilding artifacts, or switching compilers can invalidate the state and force a full check. The compiler prints no per-file progress; a long silent period is normal.

## Why it can appear to hang

The default compiler is `typescript6`, the JavaScript `tsc`, started with `--max-old-space-size=8192` for each compiler process. The Host and Client aggregate checks run concurrently by default. The [upstream compiler notes](../docs/development.md#typescript-project-layout) measure cold `typecheck` and `build` peaks at 8–12 GiB for `typescript6`, about 13 GiB for `typescript7`, and 4.5–7 GiB for `tsrs`. On an 8 GB host, two concurrent TypeScript 6 programs can exceed available memory; the system can swap, the run slows sharply, and the process may be killed. The absence of compiler output makes that state look like a hang.

A new package also shows up here: until `build:artifacts` runs, its `lib/` directory is absent. The WeKnora configuration page package (`packages/client/ui-lepal-weknora-config`) was in that state after its merge, so a `build:check` run before rebuilding artifacts could not check it against current declarations.

## Recommended commands

After changing package sources, rebuild declarations and check with a native compiler:

```sh
pnpm run build:artifacts
DSH_TYPESCRIPT_COMPILER=tsrs pnpm run build:check
```

`tsrs` is the Rust port with the lowest memory use. `DSH_EXPERIMENTAL_TYPESCRIPT_COMPILER=1` selects `tsrs` on a local machine and `typescript7` in CI. On a host that still runs short of memory, serialize the two checks:

```sh
DSH_GATE_CONCURRENCY=1 pnpm run build:check
```

For complete verification, run `pnpm run build`. For ordinary iteration on one package, use that package's tests and compiler configuration, and reserve repository-wide `build:check` or `build` for shared changes and completion.
