# Windows 本地打包脚本

本目录把之前手工执行的 Windows x64 unsigned 打包过程固化。入口是 PowerShell；脚本从目标工作树自己的 `apps/desktop/.env.windows` 读取配置，所有源码、日志和安装包都留在目标工作树，不写死主工作区路径。两个入口默认启用本地 LePal test 自动更新，结束后恢复 `.env.windows` 原内容。

## 工作树规则

- 在目标工作树目录执行脚本时，以当前目录的 `git rev-parse --show-toplevel` 为目标。
- 也可以在主工作区传 `-WorktreePath D:\...\le-pal\.agents\worktrees\<name>`。
- 完整脚本在链接工作树中会把主工作树的 `apps/desktop/.desktop-build` 设为 `DSH_DESKTOP_PACKAGE_CACHE_DIR`，复用 `downloads` 和 Desktop `pnpm-store`；目标运行时、编译输出和安装包仍写在当前工作树的 `.desktop-build`。
- 快速脚本只刷新当前工作树已有 `apps/desktop/.desktop-build/targets/win-x64/{runtime,dsh,electron}`。新的链接工作树先做一次完整打包，之后才能用快速脚本。
- 脚本默认自动寻找本机 `pnpm`、`D:\dotnet`、`D:\dsh-offline\nuget-packages`、`D:\electron-builder-cache` 和已有 Electron zip。可用 `-PnpmExe` 指定 pnpm。

## 完整打包

入口：[Invoke-LePalPackage.ps1](Invoke-LePalPackage.ps1)。它对应之前实际执行的完整缓存流程：

1. 同步依赖（`pnpm install --frozen-lockfile`）。
2. 运行 `--check` 预检。
3. 运行 `pnpm run package:desktop:win:x64:unsigned`，执行完整编译、构建门禁、运行时就绪、electron-builder 和 packaged smoke。
4. 临时把 `DSH_DESKTOP_WINDOWS_PACK_CONCURRENCY` 设为 8，提高本机打包并行度；临时把 HKCU `ProxyEnable` 设为 0，避免 NuGet/打包还原被系统代理卡住。结束或异常时都恢复原值。
5. 默认临时写入本地自动更新配置：`LEPAL_PORTAL_URL=http://lepal.cmb-leasing.com`、`DSH_DESKTOP_UPDATES_DISABLED=0`、`DSH_DESKTOP_AUTO_UPDATE_ENV=test`、`DOWNLOAD_TEST_RELEASE_ID=740f6a3ed25188bf4ece93d7687e1395`、`DSH_DESKTOP_UPDATE_CHANNEL=stable`，并把策略允许来源设为该本地门户；同时显式清空 `LEPAL_FEEDBACK_SERVER_TOKEN`，不向本地安装包写入静态反馈 token。结束或异常时恢复原值。

在主工作区执行：

```powershell
pwsh -NoProfile -File .\lepal\scripts\windows-packaging\Invoke-LePalPackage.ps1
```

在链接工作树执行（两种方式等价）：

```powershell
# 方式一：先进入工作树，再调用主工作区里的脚本
Set-Location D:\work\le-pal\.agents\worktrees\<name>
pwsh -NoProfile -File D:\work\le-pal\lepal\scripts\windows-packaging\Invoke-LePalPackage.ps1

# 方式二：在主工作区调用，显式指定目标工作树
pwsh -NoProfile -File .\lepal\scripts\windows-packaging\Invoke-LePalPackage.ps1 -WorktreePath D:\work\le-pal\.agents\worktrees\<name>
```

常用参数：

- `-DryRun`：只打印解析出的工作树、缓存和参数，不执行安装或打包。
- `-SkipInstall`：跳过 `pnpm install`（确认当前工作树依赖已最新）。
- `-SkipPreflight`：跳过 `--check`。
- `-GateConcurrency 1`：默认串行构建门禁，避免 8 GB 内存机器并发 aggregate 检查 OOM。内存足够可增大。
- `-PackConcurrency 8`：本次临时写入的 `DSH_DESKTOP_WINDOWS_PACK_CONCURRENCY`；传 `0` 表示不改 `.env.windows`。
- `-NoProxyToggle`：不临时关闭系统代理。
- `-CloseRunningPackagedApp`：如果旧 `win-unpacked\LePal.exe` 仍在运行并锁文件，按进程树关闭它；默认只报错而不杀进程。
- `-DisableAutoUpdate`：本次强制写 `DSH_DESKTOP_UPDATES_DISABLED=1`，不启用更新。
- `-PortalUrl <origin>` / `-UpdateReleaseId <32位小写hex>` / `-UpdateChannel <name>`：覆盖本次自动更新的门户、release ID 与通道；默认值对应当前本地 `lepal-services`。

日志保存在当前工作树 `apps/desktop/.desktop-build/lepal-packaging-logs/full-<时间>-*.log`。成功后会打印安装包路径、大小和 SHA-256。

## 快速增量打包

入口：[Invoke-LePalFastPackage.ps1](Invoke-LePalFastPackage.ps1)。它对应之前为 `feat/lepal-points` 执行的快速流程，默认只处理 `packages/client/ui-lepal-auth`，不运行全量构建门禁、不重装依赖或运行时、默认不运行 smoke：

1. `tsc-compat -b packages/client/ui-lepal-auth/tsconfig.json` 增量输出 `lib/types`。
2. `pnpm --dir packages/client/ui-lepal-auth run bundle` 只重编该包的 Host `lib/index.js` 和 Client `lib/client.js`。
3. `pnpm --dir ... pack --pack-destination ...\packed\dsh` 只刷新这一个 tarball。
4. 把新 tarball 中运行时已有的文件写回 `targets\win-x64\dsh\node_modules\@deepseek-ai\dsh-client-ui-lepal-auth`，再用 `writeDesktopRuntimeAsync` 重写 `dsh\desktop-runtime.json` 中全部 22143 个文件的哈希/大小。
5. 默认临时写入与完整脚本相同的本地自动更新配置并清空静态反馈 token，直接调用 electron-builder；默认 `-CompressionLevel 1` 以缩短本机 NSIS 构建时间。结束或异常时恢复 `.env.windows` 原内容。

主工作区：

```powershell
pwsh -NoProfile -File .\lepal\scripts\windows-packaging\Invoke-LePalFastPackage.ps1 -AllowTypeErrors
```

链接工作树：

```powershell
pwsh -NoProfile -File .\lepal\scripts\windows-packaging\Invoke-LePalFastPackage.ps1 -WorktreePath D:\work\le-pal\.agents\worktrees\<name> -AllowTypeErrors
```

其他包（必须是带 `tsdown.config.ts`、可单独 `run bundle` 的 UI 包）：

```powershell
pwsh -NoProfile -File .\lepal\scripts\windows-packaging\Invoke-LePalFastPackage.ps1 -PackageDir packages/client/ui-lepal-auth
```

只改动打包 composition 等已被 `pnpm pack` 直接收录的文件时，可跳过源码构建，仅重打该包并刷新运行时：

```powershell
pwsh -NoProfile -File .\lepal\scripts\windows-packaging\Invoke-LePalFastPackage.ps1 `
  -PackageDir packages/bundle/web-app -SkipBuild -CompressionLevel 1
```

常用参数：

- `-AllowTypeErrors`：`tsc` 报类型错误时仍继续打包已经 emit 的 JavaScript。当前积分分支的 `LEPAL_POINTS_FAILED` / `LEPAL_POINTS_INVALID` 尚未加入 `src/errors.ts` 错误码联合类型，用的就是这个开关；类型检查本身仍不干净。
- `-RunSmoke`：安装包生成后额外运行 packaged runtime smoke（默认跳过）。
- `-SkipBuild` / `-SkipPack` / `-SkipRuntimeUpdate` / `-SkipBuilder`：分阶段复用。例如只重跑 electron-builder：

  ```powershell
  pwsh -NoProfile -File .\lepal\scripts\windows-packaging\Invoke-LePalFastPackage.ps1 -SkipBuild -SkipPack -SkipRuntimeUpdate -CompressionLevel 1
  ```
- `-CompressionLevel 0..9`：只覆盖本次 electron-builder 的压缩级别，默认 1。
- `-CloseRunningPackagedApp`：关闭锁定旧 `win-unpacked\LePal.exe` 的本工作树测试实例。
- `-DryRun`：只打印目标工作树和将执行的阶段。
- `-DisableAutoUpdate`、`-PortalUrl`、`-UpdateReleaseId`、`-UpdateChannel`：同完整脚本；默认启用本地自动更新。

本地 `lepal-services` 内置更新服务的默认 release ID 是 `740f6a3ed25188bf4ece93d7687e1395`，而打包器自己的门户默认 ID 是 `0123456789abcdef0123456789abcdef`。脚本显式写入 `740f...`，避免安装包请求错误的 feed；服务器尚未发布任何 release 时对应 feed 返回 404 是正常状态，发布后即可发现更新。

会话反馈与自动遥测由 `lepal-services` 的 `lepal-auth` OAuth Access Token 认证，反馈服务通过 `/oauth/introspect` 验证令牌和用户身份。本地安装包不再配置或内置静态 `LEPAL_SERVER_INGEST_TOKEN` / `LEPAL_FEEDBACK_SERVER_TOKEN`，两个打包入口会主动清空 .env.windows 中的静态反馈 token；未登录数据由客户端按自身能力暂存和补传。

快速脚本不能处理新增/删除包、依赖变化、原生模块变化或 `apps/desktop` 主进程代码变化；这些情况用完整脚本。日志保存在当前工作树 `apps/desktop/.desktop-build/lepal-packaging-logs/fast-<时间>-*.log`。

## 单独手工执行快速流程的子脚本

以下命令都在目标工作树根目录执行，脚本路径按实际仓库位置调整：

```powershell
# 只重跑 electron-builder（先确保 targets\win-x64\runtime 和 dsh 已就绪）
node --import tsx/esm .\lepal\scripts\windows-packaging\Invoke-LePalElectronBuilder.mjs `
  --root (Get-Location).Path --compression 1

# 只对现有安装包执行 packaged runtime smoke
node --import tsx/esm .\lepal\scripts\windows-packaging\Test-LePalPackagedRuntime.mjs `
  --root (Get-Location).Path

# 已重新 pack 过 tarball 后，只同步运行时并重写完整性清单
node --import tsx/esm .\lepal\scripts\windows-packaging\Update-LePalRuntimePackages.mjs `
  --root (Get-Location).Path --package packages/client/ui-lepal-auth
```

`Invoke-LePalElectronBuilder.mjs` 和 `Test-LePalPackagedRuntime.mjs` 可附加 `--dry-run`，只打印解析出的工作树、CLI/pnpm 路径和压缩级别。

`LePal.WindowsPackaging.Common.ps1` 是 PowerShell 入口共用的路径、环境、日志和代理辅助函数；正常使用只调用两个入口脚本即可。
