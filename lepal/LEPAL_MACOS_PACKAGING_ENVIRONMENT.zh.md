# LePal macOS Desktop 打包环境

[English](LEPAL_MACOS_PACKAGING_ENVIRONMENT.md) | 中文

本文记录会中断未签名 macOS arm64 Desktop 打包的本机条件，以及让构建、运行时准备和 smoke 检查继续完成的绕过方法。配合[发布命令](LEPAL.zh.md)和 [Desktop 工作树缓存指南](LEPAL_DESKTOP_WORKTREE_CACHE.zh.md) 使用。

## C++ 标准库头文件

Desktop 原生构建在编译 `shared-texture` 时报告 `fatal error: 'algorithm' file not found`，说明当前工具链缺少 SDK 的 libc++ 头文件。先检查当前 SDK 与 Command Line Tools 路径：

```sh
xcrun --show-sdk-path
ls "$(xcrun --show-sdk-path)/usr/include/c++/v1/algorithm"
ls /Library/Developer/CommandLineTools/usr/include/c++/v1/algorithm
```

如果 SDK 中存在该头文件而工具链路径中没有，只让 C++ 编译使用 SDK 头文件：

```sh
CPLUS_INCLUDE_PATH="$(xcrun --show-sdk-path)/usr/include/c++/v1" \
  pnpm run package:desktop:mac:arm64:unsigned
```

使用 `CPLUS_INCLUDE_PATH` 而不是 `CPATH`：`CPATH` 还会作用于 C 与 Swift 编译器调用，并可能拖慢 Computer Use 动画模块构建。重新安装或选择完整的 Xcode 或 Command Line Tools 后即可去掉该覆盖。

## Electron 归档

Electron 归档不存在且无法访问 GitHub 时，`prepare-runtime` 会以 `TypeError: fetch failed` 失败。从可信镜像下载与已安装 Electron 版本匹配的归档，再把该本地文件传给打包命令：

```sh
version=$(node -p "require('./apps/desktop/node_modules/electron/package.json').version")
archive="$PWD/apps/desktop/.desktop-build/downloads/electron-v${version}-darwin-arm64.zip"
curl -fL "https://cdn.npmmirror.com/binaries/electron/${version}/electron-v${version}-darwin-arm64.zip" -o "$archive"
DSH_DESKTOP_ELECTRON_ARCHIVE="$archive" \
  pnpm run package:desktop:mac:arm64:unsigned
```

所选文件必须存在，且包含当前工作树与目标平台打印出的 Electron 版本；本地覆盖只检查文件是否存在。本地归档会跳过自动校验文件获取，因此只能使用来自可信来源的字节。在链接工作树间复用已有归档与 pnpm store 见 [Desktop 工作树缓存指南](LEPAL_DESKTOP_WORKTREE_CACHE.zh.md)。

## 主运行时下载缓存

锁定的归档不存在且网络请求超过下载超时时间时，`prepare:primary-runtime` 可能以 `TimeoutError` 结束。主运行时资产由 `scripts/primary-runtime/lock.json` 固定；通过校验的归档放在 `apps/desktop/.desktop-build/downloads/` 下，并以 SHA-256 摘要命名，而不是使用原始文件名。

列出缓存中缺少的 macOS arm64 wheel：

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

对每个缺失的 wheel，从可信 PyPI 镜像获取锁定路径，按锁文件校验其 SHA-256，再把字节复制到摘要路径：

```sh
shasum -a 256 /tmp/pypdf-6.21.4-py3-none-any.whl
cp /tmp/pypdf-6.21.4-py3-none-any.whl \
  apps/desktop/.desktop-build/downloads/33e4fb41ca352810eb4e9838aa0d82d6888a5f8bf682f43e99cce5faa666255c
```

网络可达但速度较慢时，可用毫秒值放大 `DSH_RESOURCE_DOWNLOAD_TIMEOUT_MS`。如果运行已超时且未生成缓存条目，仍需按上面的方式从镜像补下；下一次运行会重新校验缓存字节并继续。

## electron-builder 7zip 工具

首次对未签名 macOS 包运行完整打包并到达 ZIP 目标时，electron-builder 会从 GitHub 下载 `7zip-darwin-arm64.tar.gz`。直连可能等待 600 秒后以 `Timeout awaiting 'request' for 600000ms` 结束。删除不完整的缓存目录，并通过国内镜像重跑完整命令：

```sh
rm -rf "$HOME/Library/Caches/electron-builder/7zip@1.0.0"
ELECTRON_BUILDER_BINARIES_MIRROR="https://npmmirror.com/mirrors/electron-builder-binaries/" \
  pnpm run package:desktop:mac:arm64:unsigned -- --build-version <build-version>
```

镜像响应会按预期的 SHA-256 校验并解压到 `~/Library/Caches/electron-builder/7zip@1.0.0/`；后续完整打包会复用该缓存。也可以为这条命令设置指向本机代理的 `HTTPS_PROXY` 和 `HTTP_PROXY`。验证内置下载时不要设置 `ELECTRON_BUILDER_7ZIP_PATH`。
