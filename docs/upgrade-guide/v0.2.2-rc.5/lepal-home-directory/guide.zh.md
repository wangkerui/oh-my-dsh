---
kind: upgrade-guide
description: "LePal 是独立产品，默认 home 为 ~/.lepal，而不是 ~/.dsh。"
---

# 默认 home 移到 `~/.lepal`

[English](guide.md) | 中文

## 变更

默认用户数据 home 从 `~/.dsh` 移到 `~/.lepal`。LePal 不会检查、复制、合并、重命名或删除 `~/.dsh`，也不会显示自动迁移提示。`DSH_HOME` 和显式配置的 home 仍然优先。共享的 `~/.agents` 配置根不变。

## 迁移

1. 若要从全新的 LePal 状态开始，安装 LePal，启动一次并使用新 home。现有 `~/.dsh` 数据保持原样。
2. 若要复用已有数据的副本，先备份 `~/.dsh`。然后在 LePal 和上游产品都已关闭时，将其复制到 `~/.lepal`。不要重命名或删除源目录。
3. 也可以把 `DSH_HOME` 设置为一个专用副本目录的绝对路径，再启动 LePal。不要让 LePal 指向任一产品仍在使用的目录。
4. 打开设置检查显示的 home 路径，或创建一个 Session 并确认其文件出现在目标目录下。确认 `~/.dsh` 仍原样存在。
