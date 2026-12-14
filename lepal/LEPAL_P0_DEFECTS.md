# LePal P0 缺陷记录

本文登记 P0 验收中发现的缺陷和处理结论。D1、D2 已按确认方案修复；D3 按确认决策不修复，改用人工启动参数规避。

产品边界见 [LEPAL.md](LEPAL.md)，P0 计划见 [LEPAL_P0_PLAN.md](LEPAL_P0_PLAN.md)。记录环境：macOS arm64；分支 `lepal/p1-product-experience`；记录时间 2026-11-30。

## 汇总

| ID | 缺陷 | 级别 | 状态 |
| --- | --- | --- | --- |
| P0-D1 | 首次使用的默认工作区落在 `~/Documents/deepseek-harness` | P0 | 已修复 |
| P0-D2 | “管理 LePal 命令”把 PATH 上的 `dsh` 当作另一个 LePal，误报优先级冲突 | P0 | 已修复 |
| P0-D3 | Chrome 应用入口仍是 DeepSeek 图标和名称，与官方 `dsh web` 共享 3080 origin | P0 | 人工规避（`--port 3081`），不修复 |

## P0-D1 默认工作区位于 deepseek-harness 目录

**现象**：首次使用时创建的工作区路径为 `~/Documents/deepseek-harness/default-workspace`，磁盘和界面都出现上游产品名。

**复现**：在首次使用状态下启动 LePal（Web 或 Desktop），接受默认工作区，然后查看工作区路径。

**期望**：目录名属于 LePal，且不与官方 DeepSeek Harness 的默认工作区共用。后者是 [LEPAL.md](LEPAL.md) 产品边界的要求。

**初步定位**：

- `packages/api/workspace-controller/src/default-directory.ts:77` 固定拼接 `'deepseek-harness'` 作为 Documents 下的父目录。
- `packages/api/workspace-controller/src/default-workspace.ts:14` 的 JSDoc 同样声明 `<Documents>/deepseek-harness`。
- 该路径被写死在 `packages/api/workspace-controller/tests/default-directory.host.spec.ts:7`、`packages/api/workspace-controller/tests/workspace-controller.host.spec.ts:597` 和 `apps/web/tests/default-workspace.e2e.ts:55`、`:100`。

**影响**：品牌泄漏；与官方 DSH 的首次使用工作区同路径，同机同时使用两个产品时可能落到同一目录。工作区自动标题只识别叶子目录 `default-workspace`（`default-workspace.ts:22`），父目录改名不影响标题识别。

**处理（2026-11-30）**：Documents 下的父目录改为 `lepal`，默认工作区为 `<Documents>/lepal/default-workspace`；已存在的 `deepseek-harness` 目录不迁移、不删除。同步更新 `default-workspace.ts` 的 JSDoc、两处单测和 Web e2e。按 LePal 的 fork 策略不改 `packages/api/workspace-controller/README.md`，避免上游合并冲突；路径以代码和本记录为准。

## P0-D2 命令管理把 dsh 误判为另一个 LePal

**现象**：LePal Desktop 的“管理 LePal 命令…”显示 Desktop 命令 `/usr/local/bin/lepal`，但“当前 LePal 命令”为 `/Users/kerry/.nvm/versions/node/v24.22.3/bin/dsh`，并提示“另一个 LePal 的优先级更高”。

**复现**：机器上存在全局 `dsh`（npm 全局安装，或官方 DeepSeek Harness Desktop 写入的链接）；打开该对话框。

**期望**：对话框只比较 LePal 命令 `lepal`。官方 `dsh` 属于另一个产品，不产生“另一个 LePal”告警，也不出现在“当前 LePal 命令”里。

**初步定位**：

- `apps/desktop/src/command-management.ts:115` 在登录 shell 中执行 `command -v dsh`，把输出当作“当前 LePal 命令”。
- 安装和移除使用 `/usr/local/bin/lepal` 与 `runtime/cli/bin/lepal`（`apps/desktop/src/command-manager-entry.ts:18`）。探针名与安装名不同，因此只要 PATH 上有 `dsh`，`command-management.ts:93` 的比较就会判定为另一个 LePal。
- 相关期望输出在 `apps/desktop/tests/expected/command-management-*.json`，shell 探针 fixture 在 `apps/desktop/tests/command-manager-flow.spec.ts:61`。

**影响**：错误告警；显示无关产品的路径；安装或修复前多出一次“切换命令”确认；无法区分“与官方 DSH 共存”和“存在另一个 LePal 安装”。

**处理（2026-11-30）**：登录 shell 探针改为 `command -v lepal`，删除 `dsh` 探针。Windows 的 `apps/desktop/scripts/command-path.ps1` 原本只查 `lepal`/`lepal.cmd`，没有 `dsh` 探针，无需改动。`apps/desktop/tests/command-manager-flow.spec.ts` 新增回归断言：探针只查 `lepal`，不查 `dsh`。

## P0-D3 Chrome 应用入口仍是 DeepSeek 图标和标题

**现象**：执行 `lepal --profile web` 后，Chrome 地址栏的应用入口显示官方 DeepSeek 鲸鱼图标；点击打开的应用窗口标题是 DeepSeek Harness。

**复现**：`lepal --profile web`，在 Chrome 打开带 token 的地址，地址栏出现应用入口（鲸鱼图标），点击打开。

**期望**：入口图标与窗口标题都是 LePal，与当前页面和 manifest 一致。

**定位**：Chrome 的已安装 Web 应用身份按 origin 复用。LePal Web 与官方 `dsh web` 默认使用同一个 origin，官方 DSH 早先在该 origin 安装的 PWA 身份（DeepSeek Harness 名称和鲸鱼图标）被保留；LePal 页面被放进这个已安装应用窗口，因此入口和窗口标题沿用旧身份。

**证据（2026-11-30 本机）**：

1. 3080 当前由 LePal 提供：`lsof -iTCP:3080` 显示 `LePal` 进程；`GET /manifest.webmanifest` 返回 `"name": "LePal"`；`GET /icon-192.png` 的 sha256 与 `apps/web/public/icon-192.png` 相同（蓝色菱形）。安装包 asar 内前端也是 LePal（`index.html` 为 `<title>LePal`，`dsh-client-ui-layout/lib/client.js` 内联 `LePal`）。
2. Chrome 保存的是官方身份：`~/Library/Application Support/Google/Chrome/Default/Web Applications/Manifest Resources/hgiemfgfjhalibdoboikeiepnnjapnpc/Icons/128.png` 是 DeepSeek 鲸鱼；同一 Chrome profile 的 `Preferences` 中 `web_apps.daily_metrics` 把 `http://127.0.0.1:3080/` 记为已安装。Chrome History 中同一 origin 在 2026-10-28 的页面标题是“DSH 本地构建”，说明它先被官方 DSH 使用并安装过。
3. 默认端口来源：`packages/bundle/web-app/cordis.patch.yml:199` 的 `port: !!js ctx.webStartup.port ?? 3080`；桌面宿主使用 `--port 0`（`apps/desktop-host/src/index.ts:34`），因此只有 CLI `web` 路径与官方 `dsh web` 同源。
4. 页面自身标题链已是 LePal（`packages/client/ui-layout/src/client/AppFrame.tsx:261` 读取的 `DSH_CLIENT_TITLE` 由 `scripts/client-build-environment.ts:22` 设为 `LePal`），而 Chrome 应用窗口显示的是安装时的名称，入口图标也是安装时的图标：窗口内容来自 LePal 页面，名称和图标来自已安装应用身份。

**影响**：任何先在本地用过官方 `dsh web` 的机器，从 Chrome 应用入口打开 LePal 都会看到 DeepSeek 名称和图标；同一 origin 还意味着 `dsh web` 与 `lepal web` 不能同时监听。

**处理决策（2026-11-30）**：不修复。人工启动时使用 `lepal --profile web --port 3081`，与官方 `dsh web` 的 3080 origin 区分，Chrome 会在新 origin 上建立 LePal 自己的应用身份。改变 LePal 默认端口、卸载重装旧 PWA、用 manifest `id` 区分同 origin 应用这三个方案本次都不采用。

## 状态

- P0-D1：已修复。默认工作区为 `<Documents>/lepal/default-workspace`，`default-directory.host.spec.ts`、`workspace-controller.host.spec.ts` 和 `apps/web/tests/default-workspace.e2e.ts` 已覆盖新路径。
- P0-D2：已修复。探针只查 `lepal`，存在全局 `dsh` 时不再产生“另一个 LePal”告警；`command-manager-flow.spec.ts` 有回归断言。
- P0-D3：不修复。按决策用 `--port 3081` 人工规避，不设关闭条件。
