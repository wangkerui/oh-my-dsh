# LePal 技能市场

内置技能浏览器 `@deepseek-ai/dsh-client-ui-lepal-skill-explorer` 新增“技能市场”入口和本地技能“分享”功能。技能市场服务由同级 `lepal-portal`（成员端 `/skills` 静态界面与 Nginx 入口）和 `lepal-server`（`/portal-api/skills*` API 与存储）提供；LePal 客户端不保存技能市场凭据，只复用本地 LePal 登录授权。

## 登录要求

浏览、订阅、安装和分享都要求本地 LePal 已登录。浏览器端的技能市场页面在加载任何技能市场数据前读取 `/lepal-auth/api/state`；未登录时只提示通过左下角账号菜单登录并定时刷新登录状态，不提供额外的浏览器登录按钮。Host 端通过 `ctx.lepalAuth.getAccessGrant()` 读取当前 OAuth access token（由 `ui-lepal-auth` 暴露，只存在于 Host 进程，不返回浏览器），再以 `Authorization: Bearer <access_token>` 调用 `lepal-server`。未登录、令牌缺失或失效时 Host 返回 `401 LEPAL_LOGIN_REQUIRED`；认证服务暂时不可用导致访问令牌无法刷新时返回 `503 LEPAL_AUTH_REFRESH_UNAVAILABLE`，保留本地授权供稍后重试。

`lepal-server` 的 `/portal-api/skills` 及子路径同时接受浏览器 Cookie 会话和 OAuth Bearer 令牌。Bearer 令牌通过内嵌认证服务的 `/oauth/userinfo` 校验，按返回用户的角色复用与网页相同的技能市场权限；其他 `/portal-api/*` 路由仍不接受 Bearer。Cookie 写操作继续要求 `X-Portal-CSRF`，Bearer 写操作不需要该头。

## 浏览、订阅与安装

技能市场页面以卡片式网格展示已发布技能、发布者、最新版本、订阅数和下载数，顶部显示汇总统计并可返回技能列表；支持搜索以及按最近更新、订阅最多、下载最多排序。页面不重复展示当前登录用户身份。点击卡片或“版本记录”可查看版本历史、各版本更新说明、文件数和大小，并可切换订阅状态（`POST`/`DELETE /portal-api/skills/<name>/subscribe`）。

安装最新版本或指定历史版本时，Host 从 `/portal-api/skills/<name>/versions/<version>/download` 下载并校验归档大小，客户端随后进入与本地导入一致的引导流程：选择全局或工作区保存位置、可选的 AI 评审与分类、未通过评审时的确认/跳过、最终结果与自动启用状态。安装复用现有的 `import/review/start`、`import/review/commit` 和 `import/review/skip` 路由，不创建另一套评审或写入逻辑；同名技能仍然跳过且不覆盖。

## 分享本地技能

本地技能卡片提供“分享”操作。只有存在已跟踪 AI 评审记录、评审状态为 `approved` 且结论为 `allow` 或 `allow-with-warnings`、同时当前内容摘要与评审摘要一致的可写本地技能可以分享；未通过、被阻止、需要人工确认、未评审或内容已变更的技能均被 UI 禁用并被 Host 拒绝。Host 先重新解析受信任路径并核对评审结论和摘要，再导出有大小限制的技能归档，携带版本号、可选的展示标题和更新说明上传到 `POST /portal-api/skills?version=<semver>`。已存在的技能会按不可变 SemVer 发布新版本，重复版本由服务端拒绝。

## Host 路由与配置

新增路由均经过 Connection 准入：

| 路由 | 方法 | 说明 |
|---|---|---|
| `/api/lepal-skill-explorer/market/catalog` | `GET` | 技能市场列表、订阅状态与汇总统计 |
| `/api/lepal-skill-explorer/market/detail` | `GET` | 单个技能及版本历史 |
| `/api/lepal-skill-explorer/market/subscribe` | `POST` | 订阅或取消订阅 |
| `/api/lepal-skill-explorer/market/download` | `GET` | 下载指定版本归档 |
| `/api/lepal-skill-explorer/market/share` | `POST` | 校验评审后分享本地技能 |

插件配置新增 `marketRequestTimeoutMs`（默认 `15000`）和 `marketTransferTimeoutMs`（默认 `120000`），分别用于技能市场 JSON 请求和归档下载/分享上传。

## 测试与验证

- `packages/client/ui-lepal-skill-explorer/tests/marketplace.host.spec.ts`：登录门禁、Bearer 转发、列表/详情/订阅/下载、错误映射和分享评审门禁及摘要失效。
- `packages/client/ui-lepal-skill-explorer/tests/market.client.spec.tsx`：未登录门禁、订阅、安装复用导入评审、已评审分享和未评审禁用。
- `packages/client/ui-lepal-auth/tests/auth-host.host.spec.ts`：`getAccessGrant()` 返回安全授权、并发刷新合并、刷新失败区分和退出登录。
- `lepal-server/test/skill-market-bearer.test.mjs`：技能市场 Bearer 鉴权、角色权限、无 CSRF 写操作以及 Cookie 会话 CSRF 仍生效。
