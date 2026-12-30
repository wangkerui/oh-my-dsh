---
description: "从一个侧边栏账号菜单登录 LePal、提交反馈并进入设置。"
kind: "package-reference"
---

# @deepseek-ai/dsh-client-ui-lepal-auth

[English](README.md) | 中文

## 概述

本包把 LePal 侧边栏底部收拢为一个账号菜单。入口显示当前登录者；菜单提供“设置”、配置的意见反馈表单以及“登录”或“退出登录”。登录会在系统浏览器中打开 LePal 认证服务，通过回环回调接收一次性授权码，在本地 Host 使用 PKCE 换取令牌，并通过 credentials 服务保存授权。浏览器界面只收到安全的账号状态。Host 还通过进程内 `ctx.lepalAuth` 服务让内置 Host 插件读取当前访问授权，但不会提供 refresh token。

## 目录

- [使用本包](#use-this-package)
- [了解实现](#understand-the-implementation)
- [进一步探索](#further-exploration)
- [模型体验](#model-experience)
- [已知限制与延后事项](#known-limitations-and-deferred-work)
- [开发备注](#dev-note)

-----

<a id="use-this-package"></a>
## 使用本包

LePal 的 Web 与 Desktop 发布组合会挂载本包，并占用侧边栏的 `settings.launcher` 席位。已登录时，入口显示账号头像和名称，向上弹出的菜单包含“设置”“意见反馈”和“退出登录”；未登录时，入口显示“登录”，菜单包含“设置”“意见反馈”和“登录”。点击菜单里的“登录”打开账号登录对话框，其中的“使用浏览器登录”会打开配置的 LePal 认证服务。用户在浏览器中注册或登录后，浏览器回到本地回调，入口随即显示账号名称。账号由认证服务保存，不在 LePal 本地保存。“退出登录”会删除本地授权，并请求服务撤销它。

### 何时选择它

当 LePal 构建需要通过自建 `lepal-auth-server` 提供自有账号菜单和浏览器登录时选择本包。它不是模型供应商的凭证流程，也不会替代模型 API Key 设置。本包注册 `settings.launcher` 占用者、账号菜单和登录对话框、需要认证的本地账号 API 和匿名回环回调。

### 最小配置

发布组合从 `@deepseek-ai/dsh-lepal-services` 提供的 `lepalServices` 服务读取 `issuer`。服务运行在其他地址时，在 profile 或 home 的 `cordis.patch.yml` 的 `lepal-services` 行设置 `authServerUrl`（或直接在本插件的 profile 配置中设置 `issuer`）。打包内置默认值与源码运行的 `LEPAL_PORTAL_URL` 派生值是回退；若都没有设置，默认连接本地开发栈 `http://127.0.0.1:8080`。`issuer` 必须是不含凭据、路径、查询或片段的 HTTP(S) 源。

Host 还接受 `feedbackUrl`，它必须是 HTTPS 地址，默认指向 LePal 意见反馈收集表。该值同步到浏览器账号菜单，并作为“意见反馈”菜单项的打开目标。

Host 还接受 `requestTimeoutMs`（默认 `15000`）、`attemptTimeoutMs`（默认 `600000`）和 `revokeTimeoutMs`（默认 `3000`）。浏览器标签页与本地 Host 必须在同一台机器上：Host 使用 `${webServer.getOrigin()}/lepal-auth/callback`，该地址必须是带显式端口的回环 HTTP 或 HTTPS 源。

-----

<a id="understand-the-implementation"></a>
## 了解实现

<details>
<summary>实现细节——点击展开</summary>

浏览器半边注册 `lepalAuth` 字典和 `settings.launcher` 占用者。注册这个单占用席位会替换默认的 Settings 触发行内容，因此“设置”由菜单承载。该占用者以 priority 1 注册，因此同时启用上游账号启动器的组合会保留上游菜单。已登录时入口显示头像首字母和显示名称；菜单显示身份头、“设置”（带 owner 提供的快捷键）、“意见反馈”和账号操作。Host 同步的 `feedbackUrl` 在点击“意见反馈”时读取。Desktop 在本地 Host 创建尝试后，对授权 URL 调用 `window.open`，由现有 Electron 窗口打开处理器交给系统默认浏览器。普通浏览器在点击时预开标签页，并在 start 返回后跳转；如果弹窗被拦截，对话框保留可点击的授权链接。尝试处于等待或换取阶段时，对话框每秒轮询一次本地状态。

Host 注册需要认证的 `GET /lepal-auth/api/state`、`POST /lepal-auth/api/start`、`/cancel`、`/logout`，以及匿名的精确回调 `/lepal-auth/callback`。`start` 生成随机 state 和 PKCE verifier，派生 S256 challenge，只返回授权 URL、尝试 id、阶段和过期时间。回调使用定长比较校验 state，消费当前唯一尝试，在 `/oauth/token` 用 verifier 换取授权码，再读取 `/oauth/userinfo`，并把授权保存到凭证键 `lepal-auth/account`。回调 HTML 是不含凭证材料的静态本地化完成页。

保存的授权包含 access token、refresh token、过期时间、issuer 和显示身份，这些字段不会出现在路由状态中。`getState()` 会在 access token 过期前刷新它，合并并发刷新调用以避免轮换 refresh token 被重复提交；服务拒绝刷新时清除本地授权。临时刷新失败保留授权供以后重试。退出登录即使无法访问服务端撤销接口，也会删除本地授权。读取时重新检查 issuer，来自其他认证服务的授权会被丢弃。

Host 半边同时把同一个 `LePalAuthHost` 实例注册为进程内 Cordis 服务 `lepalAuth`，向同进程的随附 Host 插件提供 `getState()` 与 `getAccessGrant()`；`getAccessGrant()` 复用同一刷新器，返回访问令牌、到期时间与安全身份（不含 refresh token），只在已登录时可用，绝不注册返回令牌的 HTTP 路由。登录成功、刷新成功和退出登录后触发 `lepal-auth/changed` 事件，供插件清理用户相关缓存；令牌与刷新错误不会通过事件泄漏。

</details>

-----

<a id="further-exploration"></a>
## 进一步探索

- [侧边栏](../../client/ui-sidebar/README.zh.md)——拥有侧边栏页脚和设置启动席位。
- [凭证](../../credentials/credentials/README.zh.md)——拥有本地授权记录。
- [LePal 产品补充说明](../../../lepal/LEPAL.md)——记录产品层及认证部署。

-----

<a id="model-experience"></a>
## 模型体验

无。本包只提供账号展示与登录传输，不增加提示词、工具、技能或模型上下文。

#### KV Cache 影响

无；账号状态不会进入模型请求。

## 已知限制与延后事项

<a id="known-limitations-and-deferred-work"></a>

- **需要回环 Host**——浏览器回调必须能访问本地 Host，因此远程或非回环 Web 绑定会提示浏览器登录不可用。
- **两种语言**——账号菜单和对话框提供英文与简体中文，其他语言回退到英文。
- **独立账号服务**——账号注册、密码重置、邮箱验证与多因素认证由 `lepal-auth-server` 负责，本包不包含账号数据库。
- **未接入模型供应商**——LePal 登录状态不会换取模型 API Key，模型供应商仍在“设置 → 模型”中配置。

<a id="dev-note"></a>
### 开发备注

配套服务位于本仓库之外的兄弟目录 `lepal-auth-server`。回环回调路径、客户端 id `lepal-desktop` 和 `/oauth/*` 字段必须与该服务及其 README 保持一致。
