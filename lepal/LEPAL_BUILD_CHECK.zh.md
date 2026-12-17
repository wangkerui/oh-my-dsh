# LePal 构建与类型检查流程

[English](LEPAL_BUILD_CHECK.md) | 中文

`pnpm run build:check` 对仓库级的测试与脚本程序做类型检查，不构建包。本文记录它的执行内容、在内存受限主机上可能耗尽资源的原因，以及本地验证使用的命令。它补充[上游开发指南](../docs/development.zh.md#typescript-项目布局)；编译器实现和构建布局以上游指南为准。

## build:check 执行什么

`pnpm run build:check` 启动 `tsx scripts/build.ts --scope check`，并行运行两个 gate：

```text
tsc -p tsconfig.host.json
tsc -p tsconfig.client.json
```

两份 tsconfig 都是仓库级 aggregate 程序，覆盖测试、e2e 测试、脚本、benchmark 和快照。当前工作区中 Host 程序约 9,900 个文件，Client 程序约 4,000 个文件。该命令不会把检查范围限制在改动的包内。

project 模式（`-p`）读取各包已经输出到 `lib/types/` 的声明，不编译任何 project reference。`build:check` 既不检测也不重建缺失或过期的 `build:artifacts` 产物；声明缺失会表现为编译错误。先运行 `pnpm run build:artifacts`，或者使用 `pnpm run build`，把产物构建和两个 aggregate 检查放进同一个依赖图。

只有编译器、配置、声明和源文件都未变化时，TypeScript 的增量状态才会缩短检查时间。增删包、修改 project reference、重建产物或切换编译器都可能使状态失效，触发完整检查。编译器不输出逐文件进度；长时间没有输出属于正常现象。

## 为什么看起来像卡住

默认编译器是 JavaScript 实现的 `typescript6`，每个编译器进程以 `--max-old-space-size=8192` 启动。Host 与 Client 两个 aggregate 检查默认并发执行。[上游编译器说明](../docs/development.zh.md#typescript-项目布局)给出的冷 `typecheck` 和 `build` 峰值为：`typescript6` 8–12 GiB，`typescript7` 约 13 GiB，`tsrs` 4.5–7 GiB。在 8 GB 主机上，两个并发的 TypeScript 6 程序可能超过可用内存，系统可能进入 swap，运行速度急剧下降，进程还可能被系统杀掉。由于编译器没有输出，这种状态看起来像卡死。

新加入的包也会在这里暴露：`build:artifacts` 运行前它没有 `lib/` 目录。WeKnora 配置页包（`packages/client/ui-lepal-weknora-config`）合并后正处于该状态，因此重建产物前运行 `build:check` 无法按当前声明检查它。

## 推荐命令

修改包源码后，先重建声明，再用原生编译器检查：

```sh
pnpm run build:artifacts
DSH_TYPESCRIPT_COMPILER=tsrs pnpm run build:check
```

`tsrs` 是内存占用最低的 Rust 移植版本。`DSH_EXPERIMENTAL_TYPESCRIPT_COMPILER=1` 在本地选择 `tsrs`，在 CI 选择 `typescript7`。如果主机内存仍然吃紧，让两个检查串行执行：

```sh
DSH_GATE_CONCURRENCY=1 pnpm run build:check
```

完整验证使用 `pnpm run build`。日常修改单个包时，使用该包自己的测试和编译配置；仓库级 `build:check` 或 `build` 留给共享代码改动和收尾验证。
