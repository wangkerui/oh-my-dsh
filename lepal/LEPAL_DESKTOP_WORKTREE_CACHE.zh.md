# LePal Desktop 工作树缓存

[English](LEPAL_DESKTOP_WORKTREE_CACHE.md) | 中文

在链接 Git 工作树中打包时，可以复用主工作根已有的 Electron 下载和 Desktop pnpm store，避免重复下载相同依赖。该方式不复用源码编译输出或目标专用的打包状态。

## 复用范围

`DSH_DESKTOP_PACKAGE_CACHE_DIR` 只共享所选绝对目录下的 `downloads/` 和 `pnpm-store/`。每个工作树仍保留自己的 `apps/desktop/.desktop-build/targets/<target>/`，用于已准备运行时、包集合、签名状态和产物，并在 `.desktop-build/packaging-runs/` 保存日志。该设置不共享仓库 `node_modules`、TypeScript 与 tsdown 输出或其他构建产物。

可写缓存仅供可信构建任务共享。打包运行期间不要清理缓存；缓存淘汰由操作者手动管理。完整性与生命周期详见 [Desktop 运行时准备](../apps/desktop/packaging/README.zh.md#desktop-runtime-preparation)。

## macOS arm64 示例

在新的链接工作树根目录执行以下命令。`LEPAL_MAIN_ROOT` 必须指向主工作根，而不是当前链接工作树：

```sh
LEPAL_MAIN_ROOT="/Users/kerry/ai/dsh/le-pal"
DSH_DESKTOP_PACKAGE_CACHE_DIR="$LEPAL_MAIN_ROOT/apps/desktop/.desktop-build" \
DSH_DESKTOP_NPM_REGISTRY="https://registry.npmmirror.com" \
DSH_DESKTOP_ELECTRON_ARCHIVE="$LEPAL_MAIN_ROOT/apps/desktop/.desktop-build/downloads/953a0a4266b4fe4d83c379b33897281a9229323d55abb2772fdb535e9f65039e/electron-v44.7.0-darwin-arm64.zip" \
pnpm run package:desktop:mac:arm64:unsigned
```

`DSH_DESKTOP_PACKAGE_CACHE_DIR` 选择主工作根的共享缓存。`DSH_DESKTOP_NPM_REGISTRY` 是可选项，用于为包安装选择 npm 镜像。`DSH_DESKTOP_ELECTRON_ARCHIVE` 也是可选项：指向已有本地 zip 时跳过 Electron 下载和校验文件获取；省略时走正常的下载缓存与校验路径。

上面的归档是本机已有的 Electron 44.7.0 macOS arm64 示例。Electron 版本变化后，先打印当前工作树要求的版本，再列出已有缓存归档：

```sh
node -p "require('./apps/desktop/node_modules/electron/package.json').version"
printf '%s\n' "$LEPAL_MAIN_ROOT"/apps/desktop/.desktop-build/downloads/*/electron-v*-darwin-arm64.zip
```

把 `DSH_DESKTOP_ELECTRON_ARCHIVE` 设为一个实际存在、文件名与打印版本和目标平台一致的 zip。所选文件不存在时，准备阶段会失败。

请在真实终端中运行打包。如果父 shell 导出了 `ELECTRON_RUN_AS_NODE=1`，执行命令前必须 unset。复用缓存不会跳过当前源码构建、运行时完整性检查或 smoke。未签名 DMG 仍输出到当前工作树的 `apps/desktop/.desktop-build/targets/mac-arm64/unsigned-artifacts/`。
