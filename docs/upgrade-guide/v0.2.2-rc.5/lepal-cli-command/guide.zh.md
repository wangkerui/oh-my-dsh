---
kind: upgrade-guide
description: "对外 CLI 可执行文件从 dsh 改为 lepal，并且不再安装 dsh 别名。"
---

# 对外 CLI 可执行文件从 `dsh` 改为 `lepal`

[English](guide.md) | 中文

## 变更

CLI 包现在安装 `lepal` 可执行文件，不再安装 npm `dsh` 可执行文件或兼容别名。Python SDK 和 runtime 保持原样，继续提供自己的开发者 `dsh` 命令。帮助、用法示例、诊断、Desktop shim 和命令管理界面都使用 `lepal`。包名、profile 名、`engines.dsh`、内部 runtime 目录和 `DSH_HOME` 环境变量不变。

## 迁移

1. 把所有面向用户或自动化的 `dsh` 调用改为 `lepal`，例如 `dsh web` 改为 `lepal web`，`dsh plugin --profile web list` 改为 `lepal plugin --profile web list`。
2. 在 Desktop 中打开设置，找到命令安装控件，安装 LePal 命令，并移除任何指向 `dsh` 可执行文件的旧条目。
3. 用 `lepal --version`、`lepal --profile web --help` 和 `command -v lepal`（macOS）或 `where lepal`（Windows）确认。确认 `command -v dsh` 或 `where dsh` 不再解析到 LePal 启动器。
4. 必须继续使用上游产品的脚本应调用其单独安装的 `dsh`；LePal 不会接管该可执行文件。
