---
description: "从 cordis.patch.yml 覆盖项、环境变量与打包内置门户默认值解析 LePal 客户端服务地址。"
kind: "package-reference"
---

# @deepseek-ai/dsh-lepal-services

[English](README.md) | 中文

## 概述

`dsh-lepal-services` 提供 `lepalServices` Host 服务，保存 LePal 组合使用的认证服务源、反馈收集端 URL 与 token，以及插件索引 URL。它的 `lepal-services` 行就是运行时覆盖入口：在 profile 或 home 的 `cordis.patch.yml` 中编辑该行，即可替换打包内置、环境变量派生或本地开发默认值，无需重新打包。

## 目录

- [使用本包](#use-this-package)
- [理解实现](#understand-the-implementation)
- [模型体验](#model-experience)
- [已知限制与延后工作](#known-limitations-and-deferred-work)
- [开发备注](#dev-note)

-----

<a id="use-this-package"></a>
## 使用本包

随附的 LePal Web 与 Desktop 组合把本包挂载为 `lepal-services`，并让认证、反馈与插件市场行依赖它的 `lepalServices` 服务。在 `$DSH_HOME/cordis.patch.yml` 或 profile 的 `cordis.patch.yml` 中覆盖该行；只需填写要修改的字段，其余字段保留默认值：

```yaml
- id: lepal-services
  config:
    authServerUrl: https://auth.example.com
    feedbackServerUrl: https://feedback.example.com/v1/logs
    feedbackServerToken: replace-with-your-ingest-token
    pluginIndexUrls:
      - https://plugins.example.com/index.json
```

| 字段 | 含义 |
|---|---|
| `authServerUrl` | 浏览器可见的认证服务源。 |
| `feedbackServerUrl` | `FEEDBACK_ONLY` 模式使用的完整 OTLP/HTTP 日志端点。 |
| `feedbackServerToken` | 反馈端点的可选 Bearer token。 |
| `pluginIndexUrls` | 按显示顺序排列的插件索引 URL；显式空数组会禁用内置索引。 |
| `updateServerUrl` | 供 Desktop Electron 更新器与强制更新策略使用的更新服务器源；保留打包时的 release、目标平台与渠道路径。 |

未在 patch 中填写的字段依次回退到打包内置 Desktop 默认值、`LEPAL_PORTAL_URL` 源码/开发派生值与本地开发默认值；运行时不再读取 `LEPAL_AUTH_SERVER_URL`、`LEPAL_FEEDBACK_SERVER_URL` 等逐服务环境变量。覆盖反馈 URL 时应同时提供自己的 `feedbackServerToken`；只有仍在选用打包内置端点时才会复用打包 token。`DSH_TELEMETRY_DISABLED` 仍是遥测强制关闭开关。

`updateServerUrl` 由 Desktop Electron 主进程从 profile 或 home `cordis.patch.yml` 的同一个 `lepal-services` 行读取，在启动时生效，并同步把强制更新策略源站指向该服务器。它要求已打包构建本身启用了更新；只有打包 test 策略允许不安全 HTTP 时才接受 HTTP。打包的 release 前缀、目标目录、渠道路径与 release ID 保持不变。

-----

<a id="understand-the-implementation"></a>
## 理解实现

<details>
<summary>实现细节 — 点击展开</summary>

`LePalServicesProvider.resolve` 是基于行配置与 `process.env` 的纯解析方法。`LePalServicesProvider` 继承 `Service`，把结果发布为 `ctx.lepalServices`。随附的 `packages/bundle/web-app/cordis.patch.yml` 与 `packages/experimental/plugin-market-bundle/cordis.patch.yml` 读取该服务；`ui-lepal-auth` 与 `session-telemetry-otel` 通过条目级依赖等待该服务可用后再求值配置表达式。

</details>

-----

<a id="model-experience"></a>
## 模型体验

无；本包只解析配置值，不接触提示词、消息、工具或模型供应商请求。

#### KV Cache effect

无；本包不组装或发送模型供应商请求。

## 已知限制与延后工作

<a id="known-limitations-and-deferred-work"></a>

- 更新地址覆盖只对包含打包更新源的 Desktop 构建生效；Web 与 CLI profile 忽略 `updateServerUrl`，修改更新 release ID 仍需打包配置。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>维护者工作上下文 — 点击展开</summary>

运行时覆盖入口是 `lepal-services` 行，而不是要求用户重述完整的认证、遥测或插件市场配置块。路径规则与打包约定见 [LePal 统一前置服务器域名](../../../lepal/LEPAL_PORTAL.md)。

</details>
