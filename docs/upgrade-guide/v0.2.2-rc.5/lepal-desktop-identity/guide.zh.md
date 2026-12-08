---
kind: upgrade-guide
description: "LePal 使用独立 Desktop 身份、lepal:// 链接、纯品牌启动页，并且不自动更新。"
---

# Desktop 使用 LePal 应用身份

[English](guide.md) | 中文

## 变更

Desktop 应用名为 LePal，使用 `com.lepal.harness` 应用 ID、独立 Electron user data 和 `lepal-*` 安装包名。它只注册 `lepal://`，不再处理 `dsh://`。每次进程启动都显示只有品牌和“开始使用”的页面，不显示浏览器登录或 API Key 表单；稍后在设置中配置模型。LePal 不执行自动更新检查，也不使用上游 DeepSeek 更新服务。LePal 与 DeepSeek Harness 可以并排安装。

## 迁移

1. 从 LePal 的签名安装包安装。不要卸载 DeepSeek Harness；LePal 使用独立应用身份，不会替换它。
2. 把链接和集成从 `dsh://open` 改为 `lepal://open`。确认打开 `lepal://open` 会将 LePal 置前。
3. 若脚本或启动器引用了旧 DeepSeek Harness 可执行文件或应用包，macOS 改为 `LePal.app`，Windows 改为 `LePal.exe`。
4. 启动 LePal，选择“开始使用”，并在设置 → 模型中配置 provider。确认后续启动会再次显示品牌页，然后才进入工作区。
5. 在设置 → 模型中管理模型凭据或 provider 配置。安装后续 LePal 版本时下载并运行其安装包；LePal 不自行更新。
