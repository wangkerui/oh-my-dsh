# LePal macOS Desktop packaging environment

English | [中文](LEPAL_MACOS_PACKAGING_ENVIRONMENT.zh.md)

These notes record host conditions that interrupted unsigned macOS arm64 Desktop packaging and the workarounds that let the build, runtime preparation, and smoke checks complete. Use them with [the release commands](LEPAL.md#release-commands) and [the Desktop worktree cache guide](LEPAL_DESKTOP_WORKTREE_CACHE.md).

## C++ standard library headers

When the Desktop native build reports `fatal error: 'algorithm' file not found` while compiling `shared-texture`, the active toolchain is missing the SDK's libc++ headers. Check the active SDK and the Command Line Tools path:

```sh
xcrun --show-sdk-path
ls "$(xcrun --show-sdk-path)/usr/include/c++/v1/algorithm"
ls /Library/Developer/CommandLineTools/usr/include/c++/v1/algorithm
```

When the SDK contains the header and the toolchain path does not, point only C++ compilation at the SDK headers:

```sh
CPLUS_INCLUDE_PATH="$(xcrun --show-sdk-path)/usr/include/c++/v1" \
  pnpm run package:desktop:mac:arm64:unsigned
```

Use `CPLUS_INCLUDE_PATH`, not `CPATH`: `CPATH` also reaches C and Swift compiler invocations and can stall the Computer Use animator build. Reinstalling or selecting a complete Xcode or Command Line Tools installation removes the need for the override.

## Electron archive

`prepare-runtime` fails with `TypeError: fetch failed` when the Electron archive is absent and GitHub is unreachable. Download the archive matching the installed Electron version from a trusted mirror, then pass that local file to the packaging run:

```sh
version=$(node -p "require('./apps/desktop/node_modules/electron/package.json').version")
archive="$PWD/apps/desktop/.desktop-build/downloads/electron-v${version}-darwin-arm64.zip"
curl -fL "https://cdn.npmmirror.com/binaries/electron/${version}/electron-v${version}-darwin-arm64.zip" -o "$archive"
DSH_DESKTOP_ELECTRON_ARCHIVE="$archive" \
  pnpm run package:desktop:mac:arm64:unsigned
```

The selected file must exist and must contain the Electron version printed for the current worktree and target; the local override checks existence only. A local archive skips the automated checksum fetch, so use only bytes obtained from a trusted source. See [the Desktop worktree cache guide](LEPAL_DESKTOP_WORKTREE_CACHE.md) to reuse an existing archive and pnpm store across linked worktrees.

## Primary runtime download cache

`prepare:primary-runtime` can end with `TimeoutError` when a locked archive is absent and its network request exceeds the download timeout. Primary-runtime assets are pinned by `scripts/primary-runtime/lock.json`; verified archives live in `apps/desktop/.desktop-build/downloads/` under the SHA-256 digest, not the original filename.

List the macOS arm64 wheels that are missing from the cache:

```sh
node --input-type=module -e '
import { existsSync, readFileSync } from "node:fs"
const lock = JSON.parse(readFileSync("scripts/primary-runtime/lock.json", "utf8"))
const cache = "apps/desktop/.desktop-build/downloads"
for (const wheel of [...lock.targets["mac-arm64"].wheels, ...lock.wheels]) {
  if (!existsSync(`${cache}/${wheel.sha256}`)) console.log(wheel.sha256, wheel.url)
}
'
```

For each missing wheel, fetch the locked path from a trusted PyPI mirror, verify its SHA-256 against the lock, and copy the bytes to the digest path:

```sh
shasum -a 256 /tmp/pypdf-6.21.4-py3-none-any.whl
cp /tmp/pypdf-6.21.4-py3-none-any.whl \
  apps/desktop/.desktop-build/downloads/33e4fb41ca352810eb4e9838aa0d82d6888a5f8bf682f43e99cce5faa666255c
```

A reachable but slow download can use a larger `DSH_RESOURCE_DOWNLOAD_TIMEOUT_MS` value in milliseconds. A run that reaches the timeout without creating the cache entry needs the mirror download above; the next run re-verifies the cached bytes and continues.

## electron-builder 7zip tool

When the first full unsigned macOS package reaches the ZIP target, electron-builder downloads `7zip-darwin-arm64.tar.gz` from GitHub. A direct connection can wait 600 seconds and end with `Timeout awaiting 'request' for 600000ms`. Remove the incomplete cache directory and rerun the full command through a domestic mirror:

```sh
rm -rf "$HOME/Library/Caches/electron-builder/7zip@1.0.0"
ELECTRON_BUILDER_BINARIES_MIRROR="https://npmmirror.com/mirrors/electron-builder-binaries/" \
  pnpm run package:desktop:mac:arm64:unsigned -- --build-version <build-version>
```

The mirror response is verified against the expected SHA-256 and extracted under `~/Library/Caches/electron-builder/7zip@1.0.0/`; later full packages reuse this cache. Alternatively, set `HTTPS_PROXY` and `HTTP_PROXY` to the local proxy for the command. Do not set `ELECTRON_BUILDER_7ZIP_PATH` when validating the built-in download.
