# LeKnora 知识库插件集成方案：LePal 登录身份传递与三端改造清单

状态：已按本方案实施核心改造（2026-12-27 起）：`ui-lepal-auth` 提供 `lepalAuth` 服务与 `lepal-auth/changed` 事件、`lepal-auth-server` 提供 `/oauth/introspect` 与 `email`/`external_subject`、LeKnora Core 支持 `auth.mode=lepal|hybrid`、插件改为 Bearer 令牌并移除 Cookie 网关转发。真实环境联调与验收仍待完成，本地验证见各仓库测试与 `leknora/plugins/leknora-knowledge/README.md`。

涉及仓库与目录：

| 端 | 目录 | 角色 |
|---|---|---|
| LePal 客户端与 Host | `oh-my-dsh/`（核心改动在 `packages/client/ui-lepal-auth/`、`packages/bundle/web-app/`） | 登录、令牌保管、向插件提供当前用户授权 |
| LePal 认证服务 | `lepal-server/services/lepal-auth-server/`（以及 `lepal-server/` 的配置与部署模板） | 签发与校验授权、令牌自省、返回用户资料 |
| LeKnora 后端 | `leknora/`（Core，Go） | 校验用户令牌、投影身份、按用户授权知识库 |
| LeKnora 知识库插件 | `leknora/plugins/leknora-knowledge/`（包 ID `@local/leknora`，Host 行 ID `leknora`） | 在 LePal Host 内取得当前用户令牌并携带到 Core |

术语：下文“LePal Host”指运行在 LePal Web/Desktop 内的本地 Node 进程（插件 Host 半边与 `ui-lepal-auth` Host 半边同进程）；“Core”指 LeKnora 后端；`weknora-knowledge` 是插件目录的旧称，现为 `leknora-knowledge`。

## 1. 结论摘要

推荐方案（方案 A）：**把 LePal 登录得到的 OAuth 访问令牌作为 LeKnora 的用户级 Bearer 凭据，彻底替换插件的“公司网关 SSO Cookie 转发”链路。**

1. **LePal 侧**：`ui-lepal-auth` 的 Host 半边在现有凭据保管与刷新逻辑之上对外提供一个进程内 Cordis 服务 `lepalAuth`（例如 `getAccessGrant()`，内部自动刷新，绝不把令牌发给浏览器）。这样插件与 `ui-lepal-auth` 共用唯一的刷新器，避免刷新令牌轮换重放导致整个授权族被撤销。
2. **LePal 认证服务**：保留现有 OAuth 2.0 授权码 + PKCE 流程；新增资源服务器用的 `POST /oauth/introspect`（RFC 7662 风格，要求客户端凭据），并在 `userinfo`/自省结果中补充 `email` 和稳定外部主体 `external_subject`（招乎 `sub`，缺失时回退 LePal 账号 `sub`）。若希望第一阶段零改动认证服务，可先复用现有 `GET /oauth/userinfo`。
3. **LeKnora Core**：新增 `auth.mode: "lepal"`（及可选的 `hybrid`），从 `Authorization: Bearer <access_token>` 提取令牌，调用 LePal 认证服务的自省/用户资料端点校验，把结果投影成 `principal.Principal`，继续复用现有 `auth_users`、角色绑定、所有权、订阅与 `authz`。不再信任插件传来的任何身份头。保留现有 `gateway` 模式以兼容旧部署与网关管理台。
4. **插件**：Host 在每次请求和每次模型工具调用时通过 `lepalAuth` 取得当前用户的访问令牌，向 Core 发送 `Authorization: Bearer …` 与既有的 `X-Requested-With: XMLHttpRequest`。移除 Cookie 白名单转发、`lastGatewaySession` 内存会话、网关 Cookie 配置项与相关错误码；浏览器仍只访问本机 Host 路由，永远看不到令牌。模型工具不再依赖“最近一次浏览器请求转发的会话”，只要 LePal 已登录即可工作，退出登录后立即失败并提示先登录。

如果部署上要求 Core 完全不变（继续只接可信代理注入的 `X-Auth-User-*`），可采用备选方案 B：由 `lepal-server` 作为认证后的反向代理/身份网关转发到 Core。但方案 A 链路更短、无需让 LePal 服务端代理大文件上传，且允许 Core 独立于公司网关部署，因此作为主方案。

## 2. 现状分析

### 2.1 LePal 登录机制

相关实现：

- 授权服务：`lepal-server/services/lepal-auth-server/src/app.mjs`、`auth.mjs`、`store.mjs`、`remote-store.mjs`
- LePal Host 凭据保管与刷新：`oh-my-dsh/packages/client/ui-lepal-auth/src/auth-host.ts`、`contract.ts`、`index.ts`
- 浏览器账号入口：`oh-my-dsh/packages/client/ui-lepal-auth/src/client/`

关键事实：

| 项 | 现状 |
|---|---|
| 授权流程 | `lepal-desktop` 公开客户端，授权码 + S256 PKCE，回环重定向 `http://127.0.0.1:<port>/lepal-auth/callback`；浏览器跳转 `GET /oauth/authorize`，经招乎统一认证回调 `GET /oauth/zhaohu/callback` 后签发一次性授权码 |
| 换取令牌 | Host 调 `POST /oauth/token`（`grant_type=authorization_code`），再用访问令牌调 `GET /oauth/userinfo` 读取资料 |
| 令牌形态 | **不透明随机令牌**；认证服务只保存 SHA-256 摘要，没有 JWT/JWKS，也没有令牌自省端点 |
| 默认有效期 | 访问令牌 1 小时，刷新令牌 30 天；刷新时访问令牌与刷新令牌一起轮换，重放已轮换的刷新令牌会撤销整个授权族；浏览器登录会话 7 天 |
| 本地存储 | Host 通过 `ctx.credentials` 保存到凭据记录 `lepal-auth/account`（`kind: grant`），字段包含 `issuer/accessToken/refreshToken/accessExpiresAt/refreshExpiresAt/user`；`user` 仅 `id/username/displayName` |
| 刷新时机 | `LePalAuthHost.getState()` 在距到期 30 秒内用刷新令牌换新；`commitRefreshedGrant()` 在 `locked` 串行队列内用“期望的旧刷新令牌相等”做比较后写入 |
| 退出登录 | 先删除本地凭据记录，再尽力调用 `POST /oauth/revoke` 撤销整个授权族；服务不可达不恢复本地凭据 |
| 浏览器可见面 | `/lepal-auth/api/state|start|cancel|logout` 只返回安全状态（`signedIn/issuer/user/attempt`），**从不返回令牌** |
| 用户资料 | `userinfo` 返回 `sub/username/displayName/role/roleLabel`；其中 `sub` 是 LePal 本地账号 `user.id`（`randomToken(18)`，按招乎 `zhaohuSub` 查重后复用，只要认证存储保留就稳定）；当前**不返回 `email` 和招乎 `sub`**；`role` 为 `admin/developer/user` |
| 服务嵌入 | `lepal-server` 单进程内嵌 auth 模块，所有 `/oauth/*` 路径已由 `lepal-portal` Nginx 代理；`/oauth/introspect` 若新增会自动落在既有 `location ^~ /oauth/` 规则内 |

与集成相关的缺口：

1. `ui-lepal-auth` 目前只注册 HTTP 路由（回调与浏览器 API），**没有提供可被其他 Host 插件注入的 Cordis 服务**，其他插件拿不到当前用户的访问令牌。
2. `LePalAuthHost` 只在浏览器/Host 主动调用 `getState()` 时刷新令牌；仅到期后长期不打开账号对话框时，凭据记录中的访问令牌可能是过期的，不能直接读取凭据记录使用。
3. 没有面向下游资源服务的令牌校验入口（无自省端点，只有面向客户端的 `userinfo`）。
4. `userinfo` 缺少 `email` 和跨 LePal 存储重置仍稳定的外部主体标识（招乎 `sub`）。

### 2.2 LeKnora 插件与 Core 的当前鉴权

相关实现：

- 插件 Host：`leknora/plugins/leknora-knowledge/index.js`、`host/service.js`、`host/leknora-client.js`
- 插件浏览器：`leknora/plugins/leknora-knowledge/client.js`
- Core 鉴权：`leknora/internal/transport/httpapi/v1/gateway_auth.go`、`server.go`、`internal/bootstrap/compose.go`、`internal/platform/principal/principal.go`、`internal/platform/config/config.go`

关键事实：

| 项 | 现状 |
|---|---|
| 插件浏览器 → Host | 调用仅所有者可用的本地 Fetch 路由 `/api/weknora/rpc`、`/api/weknora/upload`（DSH 自身先鉴权） |
| Host → Core | 从浏览器请求头中只取白名单 Cookie（如 `weknora_sso`）原样转发到配置的“公司网关地址”；不发送 `Authorization`，不构造 `X-Auth-User-*`；所有写请求带 `X-Requested-With: XMLHttpRequest` |
| 模型工具 | `leknora_search`、`leknora_kb_catalog` 在 HTTP 请求之外执行，使用 Host 进程内存中“最近一次浏览器转发的会话 Cookie”；从未有浏览器请求则报 `gateway_session_required` |
| Core 身份入口 | 只接受来自 `auth.gateway.trusted_proxy_cidrs` 的来源并读取 `X-Auth-User-Id/Name/Email`（公司网关校验 SSO 会话后注入）；`auth.mode` 目前只允许 `gateway`；每请求经 `OnAuthenticate` 调 `AuthSvc.TouchUser` 投影到 `auth_users` |
| Core 授权 | 角色固定为 `system_admin/kb_admin/kb_editor/kb_viewer`，只从 Core `auth_role_bindings` 计算；不采信外部传来的角色头 |
| CSRF | `csrf.mode=header` 下所有 `/api/v1` 写请求必须带 `X-Requested-With: XMLHttpRequest`，有 `Origin` 时需在 `allowed_origins`，有 `Sec-Fetch-Site` 时须为 `same-origin` |
| 主体键 | Core 的用户、角色绑定、知识库所有者（`owner_subject_id`）、订阅都以 `subject_id` 字符串为键 |

当前链路与 LePal 登录不兼容的地方：

1. LePal 用户在浏览器里完成的是招乎/LePal 登录，浏览器**不一定持有公司网关的 SSO Cookie**；在 LePal Web/Desktop 场景下依赖网关注入身份不可行。
2. 插件把“最近一次浏览器转发会话”存在内存里给模型工具复用，隐含假设“一个 Host 进程只有一个用户”，且纯 CLI/定时会话从未有浏览器请求时直接不可用。
3. 身份真实性完全依赖公司网关；LePal 登录已经是统一身份入口，继续维护第二套网关会话与 Cookie 白名单只会增加配置负担与泄漏面。

## 3. 方案选型

| 方案 | 做法 | 优点 | 缺点 | 结论 |
|---|---|---|---|---|
| **A. LePal 访问令牌 + Core 自省校验** | 插件 Host 通过 `lepalAuth` 服务取得访问令牌，以 `Authorization: Bearer` 调 Core；Core 调 LePal 认证服务校验令牌并投影身份 | 与 LePal 登录同源；浏览器不接触令牌；无需公司网关 Cookie；支持 Web/Desktop；模型工具天然可用；Core 可独立部署；撤销/过期语义清晰 | 需改造 Core 鉴权与插件；Core 校验请求多一次内网调用（可缓存）；需确认主体映射 | **推荐** |
| B. `lepal-server` 作为身份代理 | 插件调 `lepal-server` 的转发端点，`lepal-server` 校验自己的访问令牌后向 Core 注入 `X-Auth-User-*`（Core 仅把 `lepal-server` 地址加入可信 CIDR） | Core 网关鉴权几乎不改；认证服务无需自省端点 | 多一跳；`lepal-server` 要代理大文件上传与流式响应；需给 `lepal-server` 配置 Core 内网地址；Core 仍无法脱离可信代理独立部署；身份头需依赖网络隔离 | 备选/过渡 |
| C. LePal 改签 JWT 访问令牌 | 认证服务签发 RS256/HS256 JWT，Core 用 JWKS/公钥离线校验 | Core 校验无网络依赖、延迟低 | 改动认证服务令牌模型最大；撤销与刷新轮换需额外设计（短 TTL + 黑名单），密钥管理复杂 | 暂不采用，后续可演进 |
| D. 插件直接传 `X-Auth-User-*` 或共享静态密钥 | 插件读取本地用户信息后写入身份头，或携带双方共享的密钥冒充用户 | 改动最小 | 任何能访问 Core 或拿到插件密钥的进程都能伪造任意用户，**不可接受**（违反 Core 现有“不信任客户端身份头”原则） | **否决** |

## 4. 目标架构与调用链

```text
┌────────────────────── LePal Host（本机 Node 进程）──────────────────────┐
│  ui-lepal-auth Host 半边                                                  │
│    ├─ 凭据记录 lepal-auth/account（access/refresh token，仅 Host 可见）     │
│    ├─ 唯一的刷新器（serialize + CAS 写回）                                 │
│    └─ Cordis 服务 lepalAuth：getState() / getAccessGrant() / 变更事件       │
│                                                                          │
│  leknora 插件 Host 半边                                                    │
│    ├─ 浏览器路由 /api/weknora/rpc、/api/weknora/upload（DSH 所有者鉴权）     │
│    ├─ 模型工具 leknora_search、leknora_kb_catalog                         │
│    └─ 每次出站请求：ctx.get('lepalAuth').getAccessGrant() → Bearer 头      │
└──────────────────────────────────────────────────────────────────────────┘
        │                                  │
        │ 浏览器同源请求（无令牌）            │ HTTPS：Authorization: Bearer <access_token>
        ▼                                  ▼
   LePal 浏览器 UI                    LeKnora Core（Go）
                                        ├─ lepal 认证中间件：提取 Bearer
                                        ├─ 调用 LePal 认证服务自省/用户资料（带短暂内存缓存）
                                        ├─ 生成 principal（subject/displayName/email）
                                        ├─ TouchUser 投影 → auth_users
                                        └─ 原有 authz / 角色绑定 / 所有者 / 订阅 / CSRF
                                                  │
                                                  │ 内网 HTTPS POST /oauth/introspect
                                                  ▼
                                       lepal-server（内嵌 lepal-auth-server）
                                       ├─ 校验自省客户端凭据
                                       ├─ 按 token SHA-256 查授权记录（含撤销/过期）
                                       └─ 返回 active + sub/username/displayName/role/email/external_subject
```

### 4.1 主要时序

**登录后发起知识库请求（浏览器 UI）**

1. 用户在 LePal 账号菜单完成浏览器登录；`ui-lepal-auth` 将授权记录保存到 `lepal-auth/account`。
2. LeKnora 插件浏览器半边调用本地 Host 路由 `/api/weknora/rpc` 或 `/api/weknora/upload`（DSH 自身认证先执行）。
3. Host 调用 `lepalAuth.getAccessGrant()`；若访问令牌距到期不足 30 秒，`ui-lepal-auth` 在同一刷新器中用刷新令牌换新并写回凭据，其他并发调用等待同一个 Promise。
4. 未登录或刷新被拒绝时，Host 返回稳定的 `lepal_login_required`（HTTP 401）；界面提示用户从 LePal 账号菜单登录。认证服务不可达导致无法刷新时返回 `lepal_auth_unavailable`（HTTP 503），提示稍后重试，不清除本地凭据。
5. Host 用访问令牌调用 Core 对应 API，附加 `Authorization: Bearer <access_token>` 与写请求的 `X-Requested-With: XMLHttpRequest`；**不转发任何 Cookie，不设置 `X-Auth-User-*`**。
6. Core 认证中间件校验令牌（见 5.2.3），构造 `principal` 并调用 `TouchUser`，随后按原有授权逻辑处理请求。
7. Core 返回 `401`（令牌无效/已撤销/过期）时，插件 Host 映射为 `lepal_login_required` 并提示重新登录；Core 返回 `403` 仍表示权限不足。

**模型工具检索**

1. 模型调用 `leknora_search` / `leknora_kb_catalog`，工具在 Host 内执行。
2. 工具同样调用 `lepalAuth.getAccessGrant()` 获取当前账号令牌；不再依赖浏览器请求或内存中的“最近一次会话”。
3. 已登录即正常检索；未登录返回 `lepal_login_required`，不匿名、不伪造身份。

**退出登录 / 切换账号**

1. 用户退出时，`ui-lepal-auth` 删除本地授权并请求 `/oauth/revoke` 撤销整个授权族，并发出变更事件（见 5.1.1）。
2. 插件订阅变更事件（或在下次请求比对令牌/主体），清空目录缓存，并把会话知识库范围按主体隔离或清理；之后的请求与工具调用立即因无有效授权失败并提示登录。
3. LeKnora Core 侧已缓存的令牌校验结果最多存活一个缓存 TTL（默认 30 秒，见 5.2.2）；之后自省返回 `active=false`（或访问记录已撤销）而被拒绝。追求即时撤销可把写请求或全部请求的缓存 TTL 设为 0。

**访问令牌过期与刷新**

- 访问令牌默认 1 小时。刷新**只由 `ui-lepal-auth` 的刷新器执行**；插件只调用 `lepalAuth.getAccessGrant()`，绝不自行读取刷新令牌或直接调 `/oauth/token`。原因：刷新令牌旋转时旧令牌立即失效，两个独立刷新者并发会导致重放检测并撤销整个授权族。

## 5. 详细设计

### 5.1 LePal 侧改造

#### 5.1.1 `ui-lepal-auth` 提供进程内 `lepalAuth` 服务

涉及文件：`oh-my-dsh/packages/client/ui-lepal-auth/src/auth-host.ts`、`src/index.ts`、`src/contract.ts`、`tests/auth-host.host.spec.ts`。

1. **服务形态**：按仓库 Cordis 服务模式（参考 `packages/account/deepseek-auth/src/index.ts` 的 `Service` 子类与 `declare module '@deepseek-ai/cordis' { interface Context { lepalAuth: ... } }`；或保留现有 `apply` 并通过 `Service` 暴露）注册服务名 `lepalAuth`。`ui-lepal-auth` 的 Host 半边继续承担现有路由注册，同时把同一个 `LePalAuthHost` 实例作为服务方法的后端，必须共用同一把刷新锁与 `refreshing` 去重状态。

2. **新增 Host 内部方法**（不注册任何返回令牌的 HTTP 路由）：

   ```ts
   type LePalAccessGrant = {
     accessToken: string
     issuer: string
     expiresAt: number
     user: AuthUser        // { id, username, displayName }
   }

   interface LePalAuthService {
     /** 浏览器可安全使用的状态（复用现有 getState）。 */
     getState(): Promise<AuthState>
     /** 仅限同进程 Host 消费者；必要时在同一刷新器内刷新。未登录返回 undefined。 */
     getAccessGrant(): Promise<LePalAccessGrant | undefined>
   }
   ```

   - `getAccessGrant()` 复用 `readGrant()` 与 `ensureFresh()`：`issuer` 不匹配时仍按现有逻辑清理记录并返回 `undefined`；刷新被拒（`invalid_grant`）或刷新令牌已过期时清理本地授权并返回 `undefined`；认证服务不可达/响应异常时保留凭据并抛出稳定错误（如 `LePalAuthRouteError` 代码 `LEPAL_AUTH_REFRESH_UNAVAILABLE`），供插件区分“未登录”与“暂时无法校验/刷新”。
   - 返回对象不得包含 `refreshToken`；调用方不得持久化、记录日志或发送到浏览器。
   - 在 `LePalAuthHost` 中把刷新逻辑收敛为一个共享入口，确保浏览器 `GET /lepal-auth/api/state` 与插件 `getAccessGrant()` 并发时只发出一次 `POST /oauth/token`，且 `commitRefreshedGrant()` 的旧刷新令牌比较逻辑保持不变。

3. **变更事件（推荐）**：声明并触发 `'lepal-auth/changed'`（原因如 `signed-in`、`signed-out`、`refreshed`、`account-changed`），在回调成功写入授权、`logout()` 完成、刷新换新、检测到 `issuer` 不同清理记录时触发。插件据此清空目录缓存与用户相关内容；即使不订阅事件，插件以令牌指纹/主体作为缓存键也能保证正确性，事件只是让失效更及时。

4. **测试**：
   - 并发 `getAccessGrant()` 与 `getState()` 只触发一次刷新，写回新访问/刷新令牌；
   - `GET /lepal-auth/api/state` 的响应不包含 `accessToken`/`refreshToken`；
   - 未登录返回 `undefined`；刷新被拒后本地记录被清除；刷新网络失败保留记录并抛可区分的错误；
   - 退出后 `getAccessGrant()` 立即返回 `undefined`；
   - 切换账号/重新登录后返回新用户与令牌。

5. **不做什么**：不给浏览器新增任何返回令牌的端点；不让插件直接读 `lepal-auth/account` 凭据记录（见安全设计）。

#### 5.1.2 `lepal-auth-server` 新增令牌自省与资料字段

涉及文件：`lepal-server/services/lepal-auth-server/src/app.mjs`、`auth.mjs`、`store.mjs`、`remote-store.mjs`、`cli.mjs`、`README.md`、`test/`，以及 `lepal-server/src/config.mjs`、`src/main.mjs`、`deploy/*.env.example`、`README.md`。

1. **新增 `POST /oauth/introspect`（推荐，供资源服务器使用）**

   - 认证与配置：新增独立自省客户端凭据（例如环境变量 `LEPAL_AUTH_INTROSPECT_CLIENT_ID` 与 `LEPAL_AUTH_INTROSPECT_CLIENT_SECRET`，默认客户端 id `leknora-core`；未配置时端点返回 404 或 403，不开放匿名自省）。客户端用 HTTP Basic 或表单 `client_id`/`client_secret` 认证，密钥使用定长比较。**不复用** `LEPAL_SERVER_ADMIN_TOKEN`（该令牌是 lepal-server 内部 admin 边界，不应外发给 Core）。
   - 请求：`application/x-www-form-urlencoded`，字段 `token`（必填）、可选 `token_type_hint`。响应 `Cache-Control: no-store`。
   - 响应（有效）：`{"active":true,"sub":...,"username":...,"displayName":...,"role":...,"roleLabel":...,"email":...,"external_subject":...,"client_id":...,"scope":"profile","iss":...,"iat":...,"exp":...}`；无效/过期/已撤销：`{"active":false}`（HTTP 200，符合 RFC 7662 约定）。令牌格式不合法时返回 `active:false` 即可，避免探测细节。
   - 实现：`AuthService` 增加 `introspect(token)`；`AuthStore` 与 `RemoteAuthStore` 增加按 `tokenHash` 查找访问令牌记录的能力（包括已过期/已撤销记录，以区分 `active`），并返回对应 `user`。`active` 条件为记录存在且 `revokedAt === null` 且 `expiresAt > now`，且用户仍存在。`exp`/`iat` 由记录的 `expiresAt`/`createdAt` 换算为秒。
   - 约束：租户/客户端校验由自省客户端（Core）做，或在服务端可选配置 `introspect_allowed_client_ids`（默认允许所有有效访问令牌，Core 再按 `allowed_client_ids` 限定到 `lepal-desktop`）。路由已位于 `/oauth/` 前缀下，现有 Nginx 模板无需修改；但应确认 `limit_except GET POST` 允许 POST（已允许）。

2. **补充 `GET /oauth/userinfo` 字段（与自省保持同一资料投影）**

   - 增加 `email`（用户记录已有，来自招乎），以及 `external_subject`（优先返回招乎 `zhaohuSub`，本地密码账号等缺失时回退为 `user.id`）。
   - 保持既有字段与 `roleLabel` 不变，向后兼容；`ui-lepal-auth` 的 `userInfoSchema` 默认会忽略未知字段，但应补充测试确认解析不受影响。
   - 若第一阶段不改认证服务，Core 可直接用现有 `/oauth/userinfo` 校验令牌（只有 `sub/username/displayName/role`，无 `email`/`external_subject`，主体只能取 `sub`），列为阶段性降级方案。

3. **配置与部署**

   - `parseAuthConfiguration` / 环境变量模板增加自省客户端配置；`lepal-server/deploy/lepal-server.env.example`、`/etc/lepal/server.env` 部署文档说明该密钥只交付给 LeKnora Core，不进入浏览器和桌面打包。
   - 确认 Core 所在网络能访问 `lepal-server` 的 `issuer`（公网或内网地址均可，建议内网 HTTPS）；若只能内网访问，Core 配置单独的 `introspection_url`。

#### 5.1.3 LePal 插件组合与打包

涉及文件：`oh-my-dsh/packages/bundle/web-app/cordis.patch.yml`、`packages/bundle/web-app/package.json`、`leknora/plugins/leknora-knowledge/package.json`、`cordis.patch.yml`。

1. 当前 Web/Desktop 组合同时存在：
   - 外部包 `@wxg-prc-cpg/dsh-weknora`（行 ID `weknora`，API Key + 租户配置）及设置页 `@deepseek-ai/dsh-client-ui-lepal-weknora-config`；
   - 本方案要集成的本地插件 `@local/leknora`（行 ID `leknora`，工具 `leknora_search`、`leknora_kb_catalog`，独立工作台 UI）。

   两者同时启用会出现重复的知识库工具与两套配置入口。建议在 LePal 组合中**禁用/移除 `weknora` 行与旧设置页**（或明确改名与只保留其一），由本插件接管知识库能力；若必须并存，工具名前缀与设置页需明确区分。
2. 把 `leknora-knowledge` 以 LePal 随附插件方式分发（加入组件组合依赖与 profile，或通过内部插件索引打包）；建议将包名改为正式 scope（`@local/leknora` 不适合发布）。行配置中增加默认 Core 地址（例如 `apiBaseUrl`，可由打包注入的 `LEPAL_PORTAL_URL` 派生或单独环境变量 `LEKNORA_API_BASE_URL` 提供），减少用户手工配置。
3. `ui-lepal-auth` 的 `lepalAuth` 服务需在 Web 与 Desktop 组合中同样可用（两者都挂载 `ui-lepal-auth`）；纯 `lepal --profile headless`/未包含 `ui-lepal-auth` 的组合下插件会得到“需要 LePal 登录”的结果，需在文档中说明。

### 5.2 LeKnora Core（Go）改造

#### 5.2.1 认证配置与模式

涉及文件：`leknora/internal/platform/config/config.go`（及测试）、`config/config.example.yaml`、`deploy/k8s/*.example`、`deploy/docker-compose*.yml`、`deploy/local.env`、`docs/runbook.md`。

```yaml
auth:
  # gateway | lepal | hybrid
  # gateway：保持现有公司网关模式（兼容旧部署与管理台）
  # lepal：只接受 Authorization: Bearer <LePal 访问令牌>
  # hybrid：有 Bearer 时先按 lepal 校验（失败即拒绝，不回退）；无 Bearer 时按 gateway 可信代理规则校验
  mode: "lepal"
  lepal:
    issuer: "https://lepal.example.com"          # 必须为 HTTPS 源；开发环境显式允许回环 HTTP
    introspection_url: ""                        # 省略时为 <issuer>/oauth/introspect
    userinfo_url: ""                             # 仅当 introspection 不可用时回退，默认 <issuer>/oauth/userinfo
    client_id: "leknora-core"
    client_secret: "${LEPAL_AUTH_INTROSPECT_CLIENT_SECRET}"
    allowed_client_ids: ["lepal-desktop"]        # 只接受 LePal 桌面/Web Host 签发的令牌
    subject_claim: "external_subject"            # external_subject | sub
    subject_prefix: ""                           # 需要命名空间隔离时例如 "lepal:"
    cache_ttl: "30s"                             # 0 表示每次请求都自省
    timeout: "3s"
    allow_loopback_http: false                   # 仅本地联调可打开
  gateway:                                       # 保留现有结构
    user_id_header: "X-Auth-User-Id"
    user_name_header: "X-Auth-User-Name"
    user_email_header: "X-Auth-User-Email"
    trusted_proxy_cidrs: ["10.0.0.0/8"]
    bootstrap_system_admins: ["<subject_id>"]
    csrf:
      mode: "header"
      header_name: "X-Requested-With"
      header_value: "XMLHttpRequest"
      allowed_origins: ["https://leknora.example.com"]
```

校验规则：

- `auth.mode` 允许 `gateway`、`lepal`、`hybrid`，其他值启动失败；默认仍为 `gateway` 以兼容旧配置。
- `lepal`/`hybrid` 下：`issuer` 必填且为合法 HTTP(S) 源（非回环必须 HTTPS），`client_id`/`client_secret` 必填，`allowed_client_ids` 非空，`cache_ttl >= 0`、`timeout > 0`；`hybrid` 还要求现有 `trusted_proxy_cidrs` 合法。`gateway` 模式继续要求 `trusted_proxy_cidrs`。
- `config.Redacted()` 必须清空 `Auth.LePal.ClientSecret`（现有测试覆盖敏感字段脱敏）。
- 环境变量覆盖沿用现有约定，新增如 `AUTH_LEPAL_ISSUER`、`AUTH_LEPAL_INTROSPECTION_URL`、`AUTH_LEPAL_CLIENT_ID`、`AUTH_LEPAL_CLIENT_SECRET`、`AUTH_LEPAL_ALLOWED_CLIENT_IDS`、`AUTH_LEPAL_SUBJECT_CLAIM`、`AUTH_LEPAL_SUBJECT_PREFIX`、`AUTH_LEPAL_CACHE_TTL`、`AUTH_LEPAL_TIMEOUT`。
- `bootstrap_system_admins` 语义仍是一次性引导，注意其中写的是**最终 Core subject 字符串**（含前缀配置）；在 `lepal` 模式下建议放在 `auth.lepal.bootstrap_system_admins` 或通用 `auth.bootstrap_system_admins`，并兼容读取旧的 `auth.gateway.bootstrap_system_admins`。

#### 5.2.2 令牌校验器（Verifier）

建议新增 `leknora/internal/adapters/lepal/verifier.go`（或 `internal/app/auth/lepal`），对外暴露：

```go
type Identity struct {
    Subject     string // 原始 sub
    ExternalSub string // external_subject（可能为空）
    Username    string
    DisplayName string
    Email       string
    Role        string // LePal 角色，仅可用于审计/展示，不自动成为 Core 角色
    ExpiresAt   time.Time
    ClientID    string
}

type Verifier interface {
    // ErrInvalidToken 表示令牌无效/过期/已撤销/客户端不被允许（应映射 401）。
    // ErrUpstreamUnavailable 表示认证服务不可达或响应异常（应映射 503，不清除用户登录态）。
    Verify(ctx context.Context, token string) (Identity, error)
}
```

校验流程（自省优先）：

1. 拒绝空令牌、过长令牌（例如 > 4096 字节）、含非法字符的令牌。
2. 计算 `key = hex(sha256(token))`，查内存缓存；命中且未超过 `min(token exp, now+cache_ttl)` 时直接返回缓存的 `Identity`。
3. 未命中时调用自省：
   - `POST introspection_url`，`Content-Type: application/x-www-form-urlencoded`，表单 `token=<token>`；客户端认证用 `Authorization: Basic base64(client_id:client_secret)`（与 lepal-server 实现保持一致）。
   - HTTP 客户端：不跟随重定向（或限制同源），设置 `timeout`，响应体限制（例如 64 KiB），校验状态码为 2xx 且为 JSON。
   - 解析 `active/exp/client_id/sub/username/displayName/email/external_subject/role`；必须 `active == true`、`exp` 存在且未过期、`client_id` 在 `allowed_client_ids` 内；字段按现有 `sanitizeIdentityValue` 规则做 UTF-8/去空白/长度截断。
   - 只有 `active == true` 且校验通过才写入缓存；缓存容量设上限（例如 10000 条），接近上限时淘汰最早条目；不缓存无效结果和上游错误。对同一 `key` 的并发请求在进程内合并为一次上游调用（可用简单的 `sync.Mutex` + in-flight map），避免突发流量打爆认证服务。
   - 仅限内存缓存，多副本各自缓存；不使用 Redis 等新依赖。
4. 回退用户资料模式（`introspection_url` 明确停用或配置 `use_userinfo: true` 时）：`GET userinfo_url` 带 `Authorization: Bearer <token>`；2xx 视为有效，401 视为无效，其他/网络错误视为上游不可用。该模式无法获得 `client_id`、`exp` 与 `email`（除非认证服务已补充字段），缓存 TTL 仍需限制撤销延迟，并在文档注明。
5. 日志与指标：日志只记录结果类别、主体（校验成功后）与请求 id，**绝不记录令牌、令牌哈希原文或自省请求体**；可增加指标如 `auth_lepal_verify_total{result=ok|invalid|upstream_error|cache_hit}`。

错误映射：

| 情况 | 返回 | 插件表现 |
|---|---|---|
| 无 Bearer 且模式为 lepal | 401 `unauthorized` | `lepal_login_required` |
| 令牌无效/过期/已撤销/客户端不允许 | 401 `unauthorized`，响应头 `WWW-Authenticate: Bearer error="invalid_token"` | 提示重新登录 LePal |
| 认证服务不可达/超时/畸形响应 | 503（新增领域错误码，如 `auth_upstream_unavailable`） | 提示认证服务暂不可用，可重试 |
| 有 Bearer 但无效，同时在 hybrid 模式下也不能回退到网关头 | 401 | 同上，避免混用两条认证路径 |

#### 5.2.3 认证中间件与 principal

涉及文件：`leknora/internal/transport/httpapi/v1/gateway_auth.go`、`server.go`、`errors.go`、`internal/domain/errors.go`、`internal/bootstrap/compose.go`、`bootstrap.go`。

1. 把现有 `gatewayAuthMiddleware` 扩展为组合认证中间件（可命名为 `authMiddleware`），保持 `/healthz`、`/readyz`、`/metrics` 免认证。
2. 判定顺序：
   - 若请求带 `Authorization` 头（任意 scheme；`Bearer` 之外或格式错误都按无效令牌处理）：仅走 LePal 路径（`lepal` 或 `hybrid` 模式），验证失败立即拒绝，**绝不回退**到 `X-Auth-User-*`。`gateway` 模式下收到 `Authorization` 也不接受（保持现状：网关模式不认 Bearer）。
   - 否则，若模式为 `gateway` 或 `hybrid`：执行现有可信代理 CIDR 检查与 `X-Auth-User-*` 提取，逻辑与错误码保持不变。
   - 否则（`lepal` 模式无 Bearer）：返回 401。
3. 构造 principal：
   - `SubjectID = subject_prefix + (subject_claim == "external_subject" ? (id.ExternalSub || id.Subject) : id.Subject)`，长度校验沿用现有 `<= 128` runes 上限；
   - `DisplayName = id.DisplayName`，`Email = id.Email`；
   - `WorkspaceID = principal.DefaultWorkspaceID`；
   - 不把 LePal `role` 写入 principal（principal 不带角色是 Core 的不变量）；角色仍需由 Core 绑定表决定（见 5.2.4）。
   - 调用现有 `OnAuthenticate`（`TouchUser`）投影到 `auth_users`，失败只告警不阻塞请求（与现状一致）。
4. 错误响应：`WriteError` 当前统一写 JSON；在写出 401 前设置 `WWW-Authenticate` 头；新增 `CodeAuthUpstreamUnavailable = "auth_upstream_unavailable"` 并映射 503。
5. CSRF：保持不变。插件 Host 的写请求继续携带 `X-Requested-With: XMLHttpRequest`；Host 发起的请求通常没有 `Origin`/`Sec-Fetch-Site`，不会触发同源限制。Bearer 本身不是浏览器自动携带的凭据，但保留统一校验可避免出现两套写契约。
6. 管理台 `/admin/`：浏览器不持有访问令牌。若继续使用 Core 自带管理台，建议部署选择 `hybrid` 并让管理台继续经公司网关（可信代理注入身份）访问；纯 `lepal` 模式下 `/admin/` 的浏览器访问会返回 401，需要在文档与部署清单中明确（或由反向代理做额外处理）。注意管理台经网关使用的 `X-Auth-User-Id` 与 LePal 主体需通过 5.2.4 的 `subject_claim` 设置对齐，否则同一人的角色绑定会落在两个不同 subject 上。
7. `GET /api/v1/me` 返回结构无需改变；身份来自新的 principal 投影，插件用 `subject_id/display_name/email/system_admin` 展示即可。
8. OpenAPI（`leknora/docs/openapi.yaml`）：增加 `bearerAuth` securityScheme 与说明；`docs/dsh-m1-integration.md`、`docs/runbook.md`、`config/config.example.yaml` 同步更新认证章节。

#### 5.2.4 主体映射与角色策略

- **主体选择**：
  - `sub`：LePal 本地账号 id（`randomToken(18)`），对同一认证存储稳定，但认证存储重建后会变化；仅用 `sub` 时能与 `userinfo` 直接对齐。
  - `external_subject`（推荐默认）：招乎统一认证 `sub`（如 Mock 的 `zh-10001`），跨 LePal 认证存储重建稳定；若现有 Core 数据/角色/知识库所有者之前由公司网关按招乎 `sub` 写入 `X-Auth-User-Id`，选它并把 `subject_prefix` 设为空字符串即可**原位保持既有绑定**。认证服务需按 5.1.2 暴露该字段。
  - 新部署或希望身份命名空间隔离时，可选 `sub` 并设 `subject_prefix: "lepal:"`，避免与历史网关主体冲突。
  - 采用新前缀/切换主体后，旧绑定不会自动迁移：需要管理员在 Core 管理台重新授权，或按 `auth_users/auth_role_bindings/knowledge_bases.owner_subject_id/subscriptions` 做一次受控数据迁移脚本；迁移前保留只读备份。
- **角色策略**：LePal 的 `admin/developer/user` 是登录侧角色，Core 的 `system_admin/kb_admin/kb_editor/kb_viewer` 是知识库授权模型。**默认不根据 LePal `role` 自动授予任何 Core 角色**，保持“角色只从 Core 绑定表计算”的不变量。初始管理员通过一次性 `bootstrap_system_admins`（填写最终 subject 字符串）引导；其余由 `system_admin` 在 Core 管理接口/管理台按需分配成员角色。任何已认证用户仍保留 Core 的自助能力（新建自己的知识库并成为所有者）。如需未来自动映射（例如 LePal `admin` 自动 `system_admin`），应作为单独的显式配置项设计并处理撤销语义，本期不纳入。

### 5.3 知识库插件改造（`leknora-knowledge`）

#### 5.3.1 Host 半边

涉及文件：`index.js`、`host/service.js`、`host/leknora-client.js`、`host/tool.js`、`host/errors.js`、`cordis.patch.yml`、`test/host.test.mjs`、`test/mock-leknora.mjs`、`test/ui/*`。

1. **取得令牌**：
   - 通过 `ctx.get('lepalAuth')`（读取服务但不强制声明依赖，见 `docs/cordis-api/context.md`）或把 `lepalAuth` 加入注入并配合部署要求，在每次 `dispatch`、上传与模型工具调用前调用 `lepalAuth.getAccessGrant()`。
   - 服务缺失（非 LePal 组合/CLI）、返回 `undefined`（未登录/授权失效）、或抛刷新被拒错误：统一转换为新错误码 `lepal_login_required`（HTTP 401），消息提示“请先通过 LePal 账号菜单登录”。
   - 刷新暂时不可用（认证服务网络错误）：转换为 `lepal_auth_unavailable`（HTTP 503），提示稍后重试，不提示重新登录（本地授权仍在）。
   - 不再调用 `ctx.credentials.readRecord('lepal-auth/account')`，不读取刷新令牌，不自行刷新。

2. **出站请求与错误映射**（`host/leknora-client.js`）：
   - 构造参数由 `sessionCookie` 改为 `accessToken`（或异步令牌提供器）；请求头增加 `Authorization: Bearer <accessToken>`；**删除 `Cookie` 头设置**；保留 `X-Requested-With: XMLHttpRequest`。
   - 仍不设置 `X-Auth-User-*`、`X-API-Key` 或任何身份头；不因 401/3xx 跳转登录页。3xx 视为部署配置问题（API 地址指向了登录页/旧网关），给出明确错误而不是误报会话过期；Core 返回 401 时映射为 `lepal_login_required` 并刷新失败提示。
   - 日志、错误消息、请求 id 中不得出现令牌；错误对象只保留状态码与后端错误码。

3. **移除网关 Cookie 链路**（`host/service.js`）：
   - 删除 `CONNECTION_KEY` 记录中的 `sessionCookieNames` 语义、`normalizeCookieNames`、`extractGatewaySessionCookie`、`runWithGatewayRequest`、`lastGatewaySession`、`sessionContext` 中与 Cookie 相关的部分，以及 `gateway_session_required` 错误码与所有 Cookie 相关配置项（`sessionCookieNames` / `cordis.patch.yml` 中对应配置）。
   - `connection` 记录改为只保存 `{ baseUrl }`（Core API 基址，例如 `https://leknora.example.com`）；优先读取插件配置中的默认 `apiBaseUrl`（可由环境变量或 LePal 门户地址派生），用户在连接页可覆盖。读取旧记录时自动清洗：删除 `token` 与 `sessionCookieNames`（与现有 M0→M1 清洗保持同样风格），仅保留 `baseUrl`，并提示用户确认地址指向 Core API 而非旧网关。旧静态 Token 永不使用。
   - `status()` 返回结构调整：去掉 `sessionCookieNames`，可增加 `authMode: 'lepal'`、`signedIn`（仅从 `lepalAuth.getState()` 读取的非秘密信息，如用户名/显示名）、`apiBaseUrl`；`testConnection()` 仍调用 `/api/v1/me` 与列表接口验证连通与身份。

4. **缓存与范围隔离**：
   - 目录缓存键从 `baseUrl + SHA-256(cookie) + query` 改为 `baseUrl + SHA-256(accessToken) + query` 或 `baseUrl + subject + SHA-256(token) + query`（只存指纹，不存令牌）；也可直接按当前 `subject` 与令牌指纹失效。
   - 订阅 `lepal-auth/changed`（若可用）并清空目录缓存；若事件不可用，每次请求取到的令牌指纹或 `/api/v1/me` 主体变化时清空。
   - 会话知识库范围 `SCOPES_KEY`（`weknora-knowledge/scopes`）建议按当前用户主体分命名空间（例如 `bySubject: { [subject]: { bySession: … } }`），或在主体变化时清空旧范围；同时兼容读取现有 `bySession` 结构并迁移，避免账号切换后把上一个用户的显式范围带入新会话。Core 仍会按新用户重新授权，范围失效逻辑保持现有 `kb_unavailable/scope_pruned` 行为。
   - 模型工具在未登录时返回 `lepal_login_required`（不返回旧 `gateway_session_required`）；工具输出不包含任何令牌。

5. **浏览器路由**（`index.js`）：
   - `/api/weknora/rpc`、`/api/weknora/upload` 不再从 `request.headers.get('cookie')` 提取网关 Cookie，也不再传 `cookieHeader`；请求体/响应格式保持不变。DSH 对这两个本地路由的所有者鉴权保持不变。

#### 5.3.2 浏览器半边

涉及文件：`client.js`、`locale/*.json`、`docs/DETAIL.md`、`docs/DETAIL.en.md`、`docs/TECHNICAL.md`、`README.md`。

1. 连接/设置界面：
   - 删除“公司网关会话 Cookie 名称”输入与提示、Cookie 相关错误文案；保留/简化“LeKnora 服务地址（Core API 基址）”配置；若部署已通过插件配置内置默认地址，用户无需填写。
   - 显示当前 LePal 登录身份（来自 Host `status`/`me.get` 或 `lepalAuth` 安全状态），未登录时显示“请先登录 LePal”引导（说明在 LePal 侧边栏账号菜单登录），登录后自动可刷新状态（可在打开页面或失败后重新调用状态接口）。
   - 删除/替换所有 `gateway_session_required`、SSO Cookie 明文警告、网关重定向登录相关文案与分支；新增 `lepal_login_required`、`lepal_auth_unavailable` 的本地化错误映射。
2. 令牌永远不进入浏览器状态、本地存储、会话日志、模型上下文或引用数据；浏览器仍只与 Host 本地路由通信。
3. 文档与插件描述：更新 `README.md` 认证章节（M1 网关 Cookie 改为 LePal 登录令牌）、`docs/TECHNICAL.md` 的“认证、隐私与单用户边界”（新链路、单账号假设解除、令牌仅在 Host、撤销延迟说明）、`docs/DETAIL.md`/`docs/DETAIL.en.md` 中用户可感知的连接步骤（改为“登录 LePal 后打开知识库”）；`test/registration.test.mjs` 等对文案的断言同步更新。

#### 5.3.3 测试与 Mock

- `test/mock-leknora.mjs`：从“校验 SSO Cookie + 网关注入身份”改为“校验 `Authorization: Bearer <token>`，按令牌映射固定用户，拒绝缺失/错误令牌与 `X-Auth-User-*` 伪造头”，保留全部 Core M1/M1.6/M1.7/P0/P1 业务夹具与角色/权限/CSRF 断言；新增错误的 `Authorization`/过期令牌/撤销令牌用例。
- 新增测试用 LePal 登录桩或直接注入假的 `lepalAuth` 服务（`getAccessGrant()` 返回/拒绝/未登录/切换用户/刷新失败），覆盖：
  - 所有出站请求带 Bearer、无 Cookie、无身份头、写请求带 CSRF 头；
  - 未登录（服务返回 `undefined`）时 RPC/上传/工具均报 `lepal_login_required` 且不发出网络请求；
  - 401 映射为 `lepal_login_required`；503 `auth_upstream_unavailable` 映射为 `lepal_auth_unavailable`；
  - 用户切换/退出后目录缓存不串用户，旧令牌指纹缓存不再命中；旧连接记录清洗掉 Cookie 白名单与 token；
  - 令牌不出现在错误、工具输出、范围记录、日志中；
  - 无浏览器请求时模型工具可用（登录状态下）。

### 5.4 部署与网络拓扑

```text
LePal 桌面/Web Host（用户机器）
   ├─ 浏览器 UI ──本地回环──▶ Host（插件 + ui-lepal-auth）
   ├─ HTTPS ──▶ lepal-server 公网/内网 origin（/oauth/*：登录、刷新、撤销、自省、userinfo）
   └─ HTTPS ──▶ LeKnora Core 对外 API 入口（建议经 LeKnora 自己的反向代理或 lepal-portal 新增独立 location，仅转发 API，不剥离 Authorization）

LeKnora Core（服务端）
   └─ HTTPS（可走内网）──▶ lepal-server 的 issuer（/oauth/introspect 或 /oauth/userinfo）
```

要点：

- 插件到 Core 的地址必须是 Core 的 API 入口（不再是必须经公司网关的 SSO 入口）；若经公司网关，网关必须**透传** `Authorization: Bearer` 且不得要求/篡改 SSO Cookie 或注入 `X-Auth-User-*`。建议为 Core 配置独立域名/路径并启用 TLS。
- Core 到 LePal 认证服务的调用使用服务端凭据（自省 client_id/client_secret），不要把该密钥写进插件配置或随桌面打包。
- 如 Core 与 LePal 认证服务不在同一网络，`issuer` 与 `introspection_url` 支持分开配置；防火墙只允许 Core 实例访问自省端点。
- 现有 `lepal-portal` Nginx 只代理 `lepal-server`；LeKnora 可保持独立入口。若希望统一经由 `lepal-portal` 暴露，需在模板新增 location（例如 `/leknora/`）并补充 e2e/渲染测试；注意该 location 不应套用登录页重定向。

## 6. 安全设计

| 威胁/边界 | 设计约束 |
|---|---|
| 令牌泄露到浏览器/模型/日志 | 令牌只存在 `lepal-auth/account` 凭据记录与 Host 内存；浏览器路由只返回安全状态；插件不把令牌放入错误、工具输出、范围记录、目录缓存键（仅 SHA-256 指纹）或日志；Host 不新增返回令牌的 HTTP 端点 |
| 刷新令牌重放导致授权族撤销 | 只有 `ui-lepal-auth` 的单一刷新器可刷新；`getAccessGrant()` 与 `getState()` 共用锁与去重；插件禁止直接调用 `/oauth/token` 或自行读取刷新令牌 |
| 伪造用户身份 | Core 只信 LePal 认证服务的校验结果；不采信任何客户端身份头；`Authorization` 存在但无效时拒绝，不回退网关头；`lepal` 模式下即使来源在可信代理 CIDR 也忽略 `X-Auth-User-*`（`hybrid` 下仅无 Authorization 时走网关路径） |
| 令牌被用于其他客户端/资源 | Core 校验 `allowed_client_ids`（默认仅 `lepal-desktop`）；未来可扩展资源/scope 限制；自省端点要求客户端凭据，公开访问返回 404/403 |
| 撤销/退出后的窗口期 | 退出时快速撤销授权族；Core 缓存 TTL 默认 30 秒，上限可配置；写操作或高安全部署可设 `cache_ttl: 0`；不缓存无效结果与上游错误 |
| 认证服务不可用 | 返回 503 `auth_upstream_unavailable` 而非 401，避免把服务故障误判为登出；Core 故障关闭、不匿名放行 |
| 传输安全 | Core API 与认证服务使用 HTTPS（仅显式开发开关允许回环 HTTP）；自省客户端不跟随跨站重定向；限制响应体与超时 |
| CSRF | 保留 Core `X-Requested-With` 校验与 Origin/Sec-Fetch-Site 限制；Host 写请求继续带该头；不依赖浏览器 Cookie 认证 Core |
| 多账号/切换用户 | 令牌每次请求实时取自 `lepalAuth` 当前授权；缓存键含令牌指纹/主体；范围按主体隔离或清除；Core 继续按当前主体重新授权 |
| 角色提权 | 不把 LePal `role` 直接当作 Core 权限；角色仍只来自 Core 绑定表；管理员一次性引导写最终 subject；日志记录主体与动作 |
| 主体混淆/残留数据 | 明确 `subject_claim` 与 `subject_prefix`；迁移前核对 `external_subject` 与旧网关主体是否一致；提供迁移与回滚说明 |
| 恶意/畸形上游响应 | 自省/用户资料响应严格解析、字段长度与 UTF-8 清洗、只接受允许的字段；未知字段忽略而不是透传 |
| 插件代码与凭据边界 | 插件与 `ui-lepal-auth` 同处 Host 进程，插件可调用 `lepalAuth` 但拿不到刷新令牌；凭据记录所有权仍归 `ui-lepal-auth`，其他插件不得直接读写 |

## 7. 兼容、迁移与回滚

1. **共存期**：Core 保留 `gateway` 模式与现有测试；新增 `lepal`/`hybrid`。插件移除 Cookie 链路后对旧 Core（仅 gateway 模式）不再可用；若需过渡，可在插件保留一个明确的 `authMode: 'gateway-cookie' | 'lepal'` 配置分支（默认 `lepal`），或直接要求插件与 Core 同步升级（推荐后者，减少两套认证面）。
2. **数据迁移**：Core 用户/角色/所有者/订阅按 `subject_id` 存储。选择 `external_subject` + 空前缀且旧网关 `X-Auth-User-Id` 也是招乎 `sub` 时无需迁移；否则需在维护窗口迁移键或重新授权。
3. **连接记录迁移**：插件首次读取旧 `weknora-knowledge/connection` 时清除 `token` 与 `sessionCookieNames`，仅保留 `baseUrl`；若 `baseUrl` 是旧网关地址，提示用户改为 Core API 地址或由部署默认值覆盖。会话范围记录迁移见 5.3.1。
4. **实施顺序**（降低风险）：
   1. `ui-lepal-auth` 提供 `lepalAuth` 服务并测试（不影响现有行为）；
   2. `lepal-auth-server` 增加自省与资料字段（向后兼容）并部署；
   3. Core 发布 `lepal`/`hybrid` 支持，配置自省凭据与主体策略，先用测试令牌/联调环境验证；
   4. 插件发布 LePal 令牌版本并接入 LePal 组合，关闭旧 `weknora` 行；
   5. 生产切换 Core 模式（或保持 `hybrid` 兼顾网关管理台），联调验收。
5. **回滚**：
   - 插件回退到旧版本并恢复网关 Cookie 模式（若 Core 仍保留 gateway/hybrid 且公司网关可访问）；
   - Core 把 `auth.mode` 改回 `gateway` 即可恢复旧链路（主体策略变化时注意旧绑定是否受影响）；
   - 认证服务新增端点与字段不影响旧客户端，无需回滚即可保留。

## 8. 改造清单（按仓库）

### 8.1 `oh-my-dsh`（LePal 客户端与 Host）

| 文件 | 改动 |
|---|---|
| `packages/client/ui-lepal-auth/src/auth-host.ts` | 新增 `getAccessGrant()`；复用/收敛 `ensureFresh`、`locked` 与刷新去重；区分刷新被拒与刷新不可用；触发变更事件 |
| `packages/client/ui-lepal-auth/src/index.ts` | 以 Cordis `Service`/服务方式注册 `lepalAuth`，与现有路由共享同一 `LePalAuthHost` 实例；补充 `Context` 类型声明 |
| `packages/client/ui-lepal-auth/src/contract.ts` | 增加内部授权类型与事件类型声明（不改变客户端可见 schema） |
| `packages/client/ui-lepal-auth/tests/auth-host.host.spec.ts` | 并发刷新、登录/退出/切换、错误分类、状态接口无令牌等测试 |
| `packages/bundle/web-app/cordis.patch.yml`、`packages/bundle/web-app/package.json` | 接入 `leknora` 插件行与默认配置；禁用/移除旧 `weknora` 行与 `ui-lepal-weknora-config`（或明确并存策略）；确保 `ui-lepal-auth` 在所有含知识库插件的组合中启用 |
| `lepal/LEPAL.md` | 已链接本文档；实现后在变更日志记录 |

### 8.2 `lepal-server`（认证服务与配置）

| 文件 | 改动 |
|---|---|
| `services/lepal-auth-server/src/app.mjs` | 新增 `POST /oauth/introspect` 路由（客户端凭据校验、表单解析、`Cache-Control: no-store`）；`/oauth/userinfo` 返回扩展字段 |
| `services/lepal-auth-server/src/auth.mjs` | `AuthService.introspect(token)`；`userProfile`/自省资料增加 `email` 与 `external_subject`（`zhaohuSub` 回退 `id`） |
| `services/lepal-auth-server/src/store.mjs`、`remote-store.mjs` | 新增按令牌摘要查询访问令牌记录（含过期/撤销状态）的方法 |
| `services/lepal-auth-server/src/cli.mjs`、`lepal-server/src/config.mjs`、`src/main.mjs` | 自省客户端 id/secret 配置读取、校验与传入 `createAuthApp` |
| `lepal-server/deploy/*.env.example`、`.env.example`、`docs/DEPLOYMENT.md`、`README.md` | 新增自省凭据配置说明与交付边界（仅 Core 持有） |
| `services/lepal-auth-server/test/*` | 自省端点（成功/无效/过期/撤销/错误客户端凭据/未配置禁用）、userinfo 新字段、存储查询、远程存储一致性测试 |
| `README.md`（服务端） | 更新接口表与令牌说明 |

### 8.3 `leknora`（Core 后端）

| 文件 | 改动 |
|---|---|
| `internal/platform/config/config.go`（及测试） | 新增 `AuthConfig.LePal` 结构、模式校验、环境变量覆盖、密钥脱敏、bootstrap admins 兼容 |
| `internal/adapters/lepal/verifier.go`（新增） | 自省/用户资料客户端、严格解析、缓存与并发去重、错误分类、指标与日志 |
| `internal/transport/httpapi/v1/gateway_auth.go` | 认证中间件扩展为 gateway/lepal/hybrid；Bearer 优先级与不回退；principal 构造（`subject_claim`/`subject_prefix`）；`WWW-Authenticate` |
| `internal/transport/httpapi/v1/server.go`、`errors.go`、`internal/domain/errors.go` | 中间件装配、`auth_upstream_unavailable` 错误码与 503 映射、401 响应头 |
| `internal/bootstrap/compose.go`、`bootstrap.go` | 构造 verifier 并注入 `Server.Auth`；初始化管理员引导使用通用 subject 列表 |
| `config/config.example.yaml`、`deploy/k8s/11-configmap.yaml.example`、`10-secret.yaml.example`、`deploy/docker-compose*.yml`、`deploy/local.env` | 新增认证模式与 LePal 配置示例、secret 占位 |
| `docs/openapi.yaml`、`docs/dsh-m1-integration.md`、`docs/runbook.md` | Bearer 鉴权契约、调用示例、部署/主体/缓存/管理台说明 |
| `internal/transport/httpapi/v1/*_test.go`、`internal/e2e/*`、`internal/adapters/lepal/*_test.go` | httptest 假 LePal 认证服务覆盖有效/过期/撤销/客户端不允许/上游不可用/缓存/缓存隔离/主体映射/不回退；混合模式与旧网关模式回归 |

### 8.4 `leknora/plugins/leknora-knowledge`（插件）

| 文件 | 改动 |
|---|---|
| `index.js` | 获取 `lepalAuth` 服务；路由不再透传 Cookie；调整错误状态映射（401/503） |
| `host/service.js` | 令牌提供与错误分类；删除 Cookie 转发、白名单、最近会话；连接记录迁移；缓存键与范围隔离；`status/testConnection` 调整 |
| `host/leknora-client.js` | `Authorization: Bearer` 替代 Cookie；3xx/401 处理；不记录令牌 |
| `host/tool.js`、`host/errors.js` | 新错误码与工具错误文案；未登录提示 |
| `client.js`、`locale/*.json` | 删除 Cookie 配置与 SSO 文案；显示 LePal 登录身份与“请先登录 LePal”引导；新增错误映射 |
| `cordis.patch.yml`、`package.json` | 配置默认 `apiBaseUrl`，移除 `sessionCookieNames`；包名/分发调整 |
| `test/host.test.mjs`、`test/mock-leknora.mjs`、`test/ui/*` | 按 Bearer + 假 `lepalAuth` 重写认证相关候选夹具与断言；新增登录/退出/切换/上游不可用/缓存隔离测试 |
| `README.md`、`docs/TECHNICAL.md`、`docs/DETAIL.md`、`docs/DETAIL.en.md`、`docs/M1-VERIFICATION.md` | 更新认证模型、单用户边界解除说明、用户操作指引与验证记录 |

## 9. 验证计划

### 9.1 单元与集成测试

- `lepal-server`：`node scripts/test.mjs` 覆盖自省端点、userinfo 扩展字段、本地/远程存储。
- `leknora`：`go test ./...`；新增适配器与 HTTP 中间件测试（假认证服务），覆盖：
  - 有效 Bearer 投影出正确 subject/displayName/email；`external_subject` 缺省回退 `sub`；前缀配置生效；
  - 无效/过期/撤销/客户端 id 不允许 → 401（含 `WWW-Authenticate`）；认证服务 500/超时 → 503；无效 Bearer 不回退网关头；
  - `gateway` 模式回归与 `hybrid` 模式管理台经可信代理仍可用；
  - 缓存命中、TTL 过期、令牌到期边界、容量淘汰、并发同令牌只调一次自省、不缓存无效结果；
  - 日志与错误中无令牌；配置校验与脱敏。
- `oh-my-dsh`：`pnpm run test:gui` 聚焦 `ui-lepal-auth` 与 `ui-lepal-weknora-config` 相关测试；`pnpm run build:check` 等按仓库规则；插件与本地 bundle 组合测试。
- `leknora-knowledge`：`node --check`、`test/host.test.mjs`、`test/client-timeout.test.mjs`、`test/registration.test.mjs`、`test/routing-eval.test.mjs` 及 UI/CDP 测试（按插件 README 说明使用新 Mock）。

### 9.2 本地端到端联调

1. 启动 `lepal-server npm run dev`（storage + 招乎 Mock + lepal-server + Nginx，统一入口 `http://127.0.0.1:8080`）。
2. 启动 `leknora`（配置 `auth.mode: "lepal"`，`issuer: "http://127.0.0.1:8080"`，自省客户端凭据与 lepal-server 对齐；本地可显式允许回环 HTTP）。
3. 在 LePal Web/Desktop 通过 Mock 身份（张伟/李娜/王芳）登录，安装并启用 `leknora-knowledge` 插件。
4. 验证：
   - 登录后插件自动显示当前 LePal 用户，`/api/v1/me` 与界面角色正确；
   - 张伟与李娜分别创建/查看知识库、上传文档、检索测试，互相看不到私有库与个人范围；
   - 模型工具 `leknora_search`/`leknora_kb_catalog` 在不打开业务页面时（独立会话）也可用，结果按当前用户授权；
   - 退出 LePal 后插件与模型工具立即报“请先登录 LePal”，不再发出 Core 请求；重新登录另一账号后缓存与范围不串用户；
   - 等待/模拟访问令牌过期后，插件请求触发一次刷新且成功后继续工作（不出现授权族撤销）；
   - 停掉认证服务后请求得到 503/`lepal_auth_unavailable`，恢复后无需重新登录即可继续；
   - Core 收到 `Authorization: Bearer`、无 Cookie、无 `X-Auth-User-*`、写请求带 `X-Requested-With`；日志与工具输出无令牌。
5. 真实环境验收另需确认：真实招乎登录与角色、真实 `lepal-server` 部署域名/证书、Core 到认证服务的网络可达性、真实管理员引导与主体映射、`hybrid` 模式下管理台可用性。

## 10. 待确认决策

| 编号 | 问题 | 建议 | 影响面 |
|---|---|---|---|
| 1 | 令牌校验入口用自省还是仅 `userinfo` | 推荐新增 `/oauth/introspect`（可返回 `active/exp/client_id/email/external_subject`，便于审计与撤销语义）；若排期紧可先用现有 `userinfo` 作为阶段一 | lepal-server 改造量、Core 缓存与错误语义 |
| 2 | Core 主体采用 `external_subject` 还是 `sub`，是否加前缀 | 默认 `external_subject` + 空前缀（与旧网关按招乎 sub 注入的身份兼容）；新部署可用 `lepal:` 隔离 | 角色/所有权/订阅绑定与迁移 |
| 3 | 是否允许 LePal `role` 自动映射 Core 角色 | 默认不映射；由 Core 绑定表与一次性管理员引导管理 | 权限边界与运营 |
| 4 | Core 运行模式选 `lepal` 还是 `hybrid` | 需要浏览器访问 Core 自带管理台时选 `hybrid`（管理台走公司网关）；否则选 `lepal` | 管理台可用性、安全面 |
| 5 | 是否彻底移除插件 Cookie 网关模式 | 推荐彻底移除（推翻旧鉴权逻辑）；若需灰度，插件保留显式 `authMode: gateway-cookie` 分支 | 插件代码复杂度与测试量 |
| 6 | 旧 `@wxg-prc-cpg/dsh-weknora` 行与 `ui-lepal-weknora-config` 如何处理 | 禁用/移除，由本插件统一提供知识库能力；若并存需明确工具名区分 | LePal 组合、设置页与用户体验 |
| 7 | 认证服务是否公开返回 `email` 与 `external_subject` 给 `userinfo` | 建议在自省与 `userinfo` 一并补充；需确认隐私合规（仅资源服务与已登录用户可见） | 主体映射与展示 |
| 8 | 缓存 TTL 与撤销延迟容忍度 | 默认 30 秒；写操作/高安全场景 0；上限需运维确认 | 负载与安全平衡 |
| 9 | 传输拓扑：Core 是否经统一门户域名/独立域名，是否强制 HTTPS，是否需新增 Nginx location | 独立 HTTPS API 入口；仅本地开发允许回环 HTTP | 部署与证书 |
| 10 | 插件随 LePal 的分发方式（内置组合/内部插件索引/无节点） | 随 LePal 发布组合内置并配置默认 API 地址；包名迁移出 `@local` scope | 打包与升级流程 |
