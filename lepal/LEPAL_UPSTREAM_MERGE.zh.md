# LePal 上游合并处理指南

[English](LEPAL_UPSTREAM_MERGE.md) | 中文

本文记录将 DeepSeek Harness 上游发布合并到 LePal fork 的可复用流程。它补充 [LePal 补充说明](LEPAL.zh.md#文档与合并策略)；是否允许修改上游文件仍由该策略决定。

## 开始前

1. 从远端确认精确的上游 tag 或 commit，以及 PR 当前的 head 和 base；不要凭记忆或相似拼写推断分支名。
2. 在冲突取舍会改变版本对齐、品牌边界、遥测默认值或法律文本之前，先阅读已有的 LePal 决策。
3. 从干净工作树开始，并把旧提交保存在备份分支中，例如 `git branch backup/<name> HEAD`。
4. 改动工作树前先运行 `git merge-tree --write-tree --name-only <head> <upstream>`，列出冲突路径。
5. 重放历史前启用 `git config rerere.enabled true`，让 Git 记录重复的冲突解决结果。

## 历史策略

允许改写分支时，将 LePal 提交变基到精确的上游 commit。逐个提交重放能保留 LePal 的修改意图，`rerere` 会在相同冲突形态再次出现时复用解决方案。

```sh
git config rerere.enabled true
git rebase <upstream-commit>
git add <resolved-files>
git diff --cached --check
git rebase --continue
```

当 PR 分支或目标分支拒绝强推时，不要使用裸的 `git push --force`。保留已经解决的树，在旧远端 head 之上追加一个合并提交，或从新分支通过 pull request 合并到受保护目标。允许改写时，也只能用精确锁定旧提交的 `--force-with-lease` 更新。

```sh
resolved=$(git rev-parse HEAD)
merge=$(git commit-tree "$resolved^{tree}" -p <old-remote-head> -p <upstream-commit> -m "Merge upstream <version>")
git checkout -B <branch> "$merge"
```

## 处理原则

逐个冲突块按意图解决，不要按选择某一侧解决。先以上游结构为起点，明确该冲突块必须保留的 LePal 不变量，再把该不变量重新应用到新的代码或文案中。不要用 `--ours` 或 `--theirs` 解决整个文件。

也要检查自动合并的代码块：Git 可能在不报告冲突的情况下合并重复的 manifest 键、重命名文件和两侧都修改过的生成块。搜索陈旧旧名称，并在接受重命名或修改/删除配对前逐一检查。

## 冲突分类

### 品牌与文案

保留上游结构和上游新增的全部本地化键或功能，再在其内部重新应用 LePal 产品名。不要恢复会丢掉新键的旧本地化块；保持字典键集合一致和带类型的本地化契约。

### 桌面打包与发布

保留上游新的打包、更新和发布架构，再通过其共享辅助函数适配合成产物名称、解包路径和更新文件名。只有在确认没有现存 LePal 引用后，才接受上游删除；并在新结构中继续遵守 LePal 的更新服务规则和默认关闭规则。

### Client API 与界面

让 LePal 组件适配当前上游 API，而不是恢复旧 API。本次合并中 Client 入口和类型导入迁到了 `/client` 子路径，品牌图标 props 也移除了 `className`；应更新 LePal 包及其测试以满足新契约，而不是重新加入已删除的 props 或根入口导入。

### 设置与状态

把 LePal 字段合并进上游当前的 schema、校验、迁移和带版本的写入逻辑。不要为了避免适配字段而恢复旧写入逻辑；同时更新文件测试与界面测试，例如启动页策略和已安装版本展示。

### 服务注入与路由 API

Cordis 只允许插件读取它在 `inject` 中声明的服务。当 `connection.admit()` 这类辅助方法会读取子服务时，插件必须同时注入该子服务，例如 `connection.authentication`；否则 Cordis 会在路由主体执行前抛异常，WebServer 返回空的 400。

验证路由 API 的真实 method、URL、状态码和响应正文，而不只看界面。把缺失的服务加入插件 `inject` 列表，并在路由测试中提供对应 mock，让路由能够执行。

### 快照与生成输出

不要手工合并大型 session JSONL 文件。保留自动合并的行，在 LePal 冲突块选择 LePal 一侧，再用所属的 replay 或 refresh 工具刷新期望输出。没有 API key 时走仓库的无 key 刷新路径，并审查所有生成差异。

如果测试失败只是因为 LePal 产品界面有意隐藏某个上游控件，应改用稳定的导航或启动标记适配测试，而不是恢复被隐藏的控件。这种修改属于测试支撑层；产品行为本身失败仍需要修复产品代码。

### 版本、依赖与锁文件

LePal 不维护独立产品版本。包括 LePal 新增包在内，所有包版本都要对齐上游发布，避免只有冲突文件保留旧值时形成混合版本工作区。

依赖清单冲突如果按整块选择，可能留下重复项并破坏 JSON。应从完整的上游清单重建根 manifest，只重新加入真正属于 LePal 的条目，并使用仓库声明的 pnpm 版本重新生成 `pnpm-lock.yaml`。

## 验证

先运行受影响面的窄检查，再运行覆盖整个合并的仓库门禁。变基过程干净不等于验证通过。

```sh
pnpm run build:artifacts
pnpm run build:check
pnpm run test:docs
pnpm exec vitest run <affected-specs>
```

在内存受限主机上，按[构建与类型检查指南](LEPAL_BUILD_CHECK.zh.md)使用原生编译器和串行执行，不要用默认编译器并行运行两个 aggregate 检查。

使用 `packageManager` 声明的 pnpm 版本；版本不匹配的全局 pnpm 可能针对新锁文件触发自动安装。每次 `rebase --continue` 前检查 `git diff --cached --check`、残留冲突标记，以及 JSON 或 JSONL 解析。

涉及 Desktop 或打包的修改要运行本地打包 smoke 并启动打包后的应用。如果主机缺少 SwiftPM 缓存、C++ 标准头文件、Electron 归档或主运行时资源，使用 [macOS 打包环境指南](LEPAL_MACOS_PACKAGING_ENVIRONMENT.zh.md)，并按锁文件摘要校验每个缓存归档。

## 运行时调试

移除继承的 harness 环境后，用调试端口启动打包应用，再检查真实浏览器页面或通过 Playwright 连接它。

```sh
env -u ELECTRON_RUN_AS_NODE -u DSH_HOME <app>/Contents/MacOS/LePal --remote-debugging-port=9222
```

捕获失败响应的 URL 和正文。本 Host 返回的空 400 通常表示路由处理器在写出 JSON 前抛了异常；在源码 Web profile 中复现该路由并读取抛出的异常，而不是修改浏览器文案。

## PR 交付

创建 pull request 前用 `git ls-remote` 确认真实远端分支名，并让源分支只包含本次需要的提交。`le-pal-rc` 这类受保护目标只能通过 pull request 接收改动，不能直接推送或强推。

工作流只从自身所在分支运行：Windows 打包变量或工作流改动即使已存在于另一个分支，也必须通过 PR 合并进 `le-pal-rc`。在 PR 描述中报告精确的 commit、base、head 和检查结果，并让源分支只保留已验证的改动。
