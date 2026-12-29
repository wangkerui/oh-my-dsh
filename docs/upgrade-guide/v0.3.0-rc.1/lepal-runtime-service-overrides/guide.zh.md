---
kind: upgrade-guide
description: "LePal 运行时服务地址改由 cordis.patch.yml 的 lepal-services 行、打包默认值或源码 LEPAL_PORTAL_URL 解析，不再读取逐服务运行时环境变量。"
---

# LePal 运行时覆盖改用 lepal-services patch 行

[English](guide.md) | 中文

## 变更

LePal 从 profile 或 home 的 `cordis.patch.yml` 中 `lepal-services` 行解析认证服务源、反馈收集端 URL 与 token、插件索引 URL。打包内置的 `dshLePalPortal` 默认值仍是内置值，源码/开发运行从 `LEPAL_PORTAL_URL` 派生。运行时不再读取 `LEPAL_AUTH_SERVER_URL`、`LEPAL_FEEDBACK_SERVER_URL`、`LEPAL_FEEDBACK_SERVER_TOKEN`、`LEPAL_PLUGIN_INDEX_URLS`。打包期 `LEPAL_PORTAL_URL` 与可选 `LEPAL_FEEDBACK_SERVER_TOKEN` 构建设置保持原义。更新 feed 与强制更新策略默认仍是打包的 Electron 元数据；已打包且启用更新的 Desktop 构建可在同一行运行时设置 `updateServerUrl` 改指服务器 origin，同时保留打包的 release ID、目标路径与渠道。

## 迁移

1. 如果只使用打包默认值，或源码运行只设置 `LEPAL_PORTAL_URL`，无需操作。
2. 需要在运行时覆盖地址时，在 `$DSH_HOME/cordis.patch.yml` 或 profile 的 `cordis.patch.yml` 中增加 `lepal-services` 行：`authServerUrl` 设置认证源，`feedbackServerUrl` 设置完整 OTLP/HTTP logs 端点，`feedbackServerToken` 设置其 Bearer token，`pluginIndexUrls` 设置按序索引列表。只填写与默认值不同的字段。
3. 将旧的 `LEPAL_FEEDBACK_SERVER_URL` / `LEPAL_FEEDBACK_SERVER_TOKEN` 组合替换为 `feedbackServerUrl` / `feedbackServerToken`。覆盖反馈 URL 时需要自己的 token；只有仍选用打包端点时才复用打包 token。
4. 需要在运行时改指 Desktop 更新服务器时，在同一行设置 `updateServerUrl` 为 HTTP(S) origin；只有打包 test 策略允许不安全 HTTP 时才接受 HTTP。release ID 仍需与更新服务器及打包 feed 路径一致。
5. 从启动脚本和 `.env` 文件删除已废弃的逐服务变量。只有打包构建需要内置 ingest token 时，才在打包设置中保留 `LEPAL_FEEDBACK_SERVER_TOKEN`。
6. 重启 LePal，并确认 `lepal --profile <name> --dump-config` 显示预期的 `lepal-services` 行。`DSH_TELEMETRY_DISABLED` 仍会无视 patch 行强制关闭反馈上传。
