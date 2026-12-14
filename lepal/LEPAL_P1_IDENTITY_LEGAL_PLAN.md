# LePal P1-D / P1-E 方案：完整产品身份与文档法律归属

状态：已确认并实施。基线为 `lepal/p1-product-experience` 顶端；实施分支为 `lepal/p1-identity-legal`。

最终决策（2026-12-03）：

1. 不引入独立产品版本；Desktop Settings 和 About 使用 `app.getVersion()`。
2. 模型身份默认使用 LePal，不再自称 DeepSeek Harness。
3. 上游遥测默认关闭，代码和配置保留。
4. 版权和发布主体使用 `LePal`。
5. 三个 LePal 包是 release family 成员，并随 LePal 应用分发。

D1 中“独立产品版本”的备选方案未采用；其余工作包按本文范围实施。D2 的模型身份句和运行时上下文已改为 LePal；Creator 预设和 `dsh-doc` 仍以 DeepSeek Harness 指代被定制的上游引擎。

## 范围

P1-D「完整产品身份」：让 LePal 在用户界面、模型上下文、操作系统、安装器和发布产物中表现为一个独立产品，同时保留与上游共享的引擎标识。

P1-E「文档与法律归属」：补齐 fork 来源、上游 MIT、Anthropic Apache-2.0、第三方依赖、商标、数据流向和发布边界的说明，并确保这些文件随包分发。不重写继承的 README 和 `docs/`。

不在本阶段：

- 私有模型网关、首启模型发现、模型目录。
- macOS/Windows 正式签名、公证、Windows 打包执行、发布 CI。
- LePal 自有自动更新服务和遥测收集端。
- PWA origin 身份（P0-D3 已决定暂不处理）。
- 对上游账号、Welcome 或 Python SDK 的删除式改造。

## 现状

已经成立的身份面：

| 面 | 现状 |
| --- | --- |
| Web | `apps/web/index.html` 标题、PWA manifest、Apple title 和图标均为 LePal。 |
| Desktop | `productName`、`appId`、`lepal://`、exe/app 名、artifact 名、菜单、托盘、安装器文案、userData 和 PATH shim 均为 LePal。 |
| CLI | 只安装 `lepal`，不安装 `dsh` 别名；帮助和错误文案已改为 `lepal`。 |
| 品牌 | `ui-lepal-brand` 提供侧栏标记、名称和首页品牌位；Welcome 为纯品牌页。 |
| 技能 | `skill-creator` 的 Apache-2.0 `LICENSE.txt` 和 `NOTICE` 已随包内 `skills/` 保存。 |

尚未收口：

| 编号 | 缺口 | 位置 | 影响 |
| --- | --- | --- | --- |
| D1 | 对外显示的版本仍是上游引擎版本 `0.2.2-rc.5`；没有 LePal 产品版本。`resolveDesktopBuildVersion` 不允许跨主版本，P0 计划中的 Desktop `0.1.0` 目前无法构建。 | `packages/client/ui-settings-general/src/client/CurrentVersionRow.tsx`、`apps/desktop/src/main.ts`、`apps/desktop/scripts/desktop-build-version.mjs` | 用户看到的是引擎版本，不是 LePal 发布版本；版本策略自相矛盾。 |
| D2 | 模型被告知自己是 DeepSeek Harness，而不是 LePal。 | `packages/core/system-prompt/src/index.ts`、`packages/context/harness-dev-context/src/index.ts`、`packages/bundle/web-app/presets/cordis.patch.yml` | 模型自我介绍、定制说明和运行时上下文与产品名不一致。 |
| D3 | Desktop 产品分析默认启用，默认端点是上游 `dsh-otel-collector.deepseeksvc.com`，`serviceName` 为 `deepseek-harness-desktop`；会话反馈遥测也默认指向同一收集端。 | `packages/bundle/web-app/cordis.patch.yml`、`packages/bundle/base/cordis.patch.yml`、`packages/host/product-telemetry-otel/src/index.ts` | LePal 品牌下的数据仍可能发往上游；这是身份问题，也是隐私和归属问题。 |
| D4 | About 面板名称为 LePal，但版权为空，没有版本分层、许可或上游归属说明。 | `apps/desktop/src/main.ts` | 正式发布包缺少可读的产品与许可信息。 |
| D5 | 三个 LePal 包的 `repository` 指向上游仓库，`publishConfig` 为 public，没有 `author`/`homepage`；这些包名属于 `@deepseek-ai` scope。 | `packages/client/ui-lepal-*/package.json` | 来源归属不准确；存在误发布到上游 npm scope 的风险。 |
| D6 | PWA manifest 没有 `id`、`description`、`lang`；同 origin 的旧安装身份问题仍存在。 | `apps/web/public/manifest.webmanifest` | PWA 身份不完整；origin 问题按 P0-D3 继续暂缓。 |
| D7 | 没有身份不变量门禁；身份字段靠人工检查。 | `scripts/`、桌面和 Web 测试 | 后续改动可能重新引入上游名称或品牌。 |
| E1 | 根目录只有上游 `LICENSE`，没有 `NOTICE`、法律归属或商标说明。 | 仓库根 | 缺少对 fork 来源、修改声明和无背书的集中说明。 |
| E2 | 没有隐私/数据流向文档；遥测、反馈入口、模型请求和本地数据的边界没有面向用户的说明。 | 仓库根、`LEPAL.md` | 用户和发布评审无法判断数据去了哪里。 |
| E3 | Desktop 打包的 `files` 和 `extraResources` 不包含根 `LICENSE`、`NOTICE`、`THIRD_PARTY_NOTICES.md`；MIT 要求在分发副本中保留许可文本。 | `apps/desktop/scripts/electron-builder-config.mjs` | 安装包可能缺少自身许可和第三方声明。 |
| E4 | `skill-creator` 的 `LICENSE.txt`/`NOTICE` 已存在，但没有测试保证它们进入 npm tarball、Desktop asar 和导出包。 | `packages/client/ui-lepal-skill-explorer/skills/skill-creator/` | Apache-2.0 归属可能在某条分发路径丢失。 |
| E5 | `THIRD_PARTY_NOTICES.md` 由生成器维护，只覆盖 npm 依赖；Anthropic skill、图标和反馈页不在其中，文件本身也没有随 Desktop 分发。 | `scripts/gen-third-party-notices.ts`、`THIRD_PARTY_NOTICES.md` | 非 npm 资产的归属没有落点。 |
| E6 | `LEPAL.md` 的文档地图没有法律和隐私入口；P1 计划没有这两个工作包。 | `LEPAL.md`、`LEPAL_P1_PLAN.md` | 文档归属和阶段状态不完整。 |
| E7 | 蓝色菱形图标的来源只在 P0 计划中一句带过，没有资产来源和许可记录。 | `apps/desktop/resources/`、`LEPAL_P0_PLAN.md` | 品牌资产的权利链不可审计。 |

## P1-D：完整产品身份

### D1 版本身份

目标：区分「LePal 产品版本」和「上游引擎版本」，两者都可见，但不再把引擎版本当作 LePal 发布版本。

方案：

1. 新增仓库根 `lepal-product.json`，只保存产品身份，不改各包 `package.json` 的上游对齐版本：

   ```json
   {
     "productName": "LePal",
     "productVersion": "<待定>",
     "engineVersion": "0.2.2-rc.5"
   }
   ```

2. Desktop 打包用 `productVersion` 生成 artifact 名、`app.getVersion()`、About 和安装器显示版本；`verifyDesktopRuntime` 继续用 `engineVersion` 校验随包 runtime。
3. Client 增加 `DSH_PRODUCT_VERSION` 构建变量；Settings 的版本行显示「LePal `<product>` · engine `<engine>`」，不改 `DSH_CLIENT_VERSION` 在账号、遥测和协议中的现有含义。
4. 更新 `desktop-build-version` 的校验：测试构建可以扩展 `productVersion`，但不再要求它与引擎主版本相同。
5. 升级指南记录版本口径变化；如果决定继续使用引擎版本，则不新增产品版本，只补「engine」标签。

验收：

- About、Settings 和 artifact 名使用产品版本；runtime 校验仍使用引擎版本。
- 测试覆盖产品版本、测试版本后缀、artifact 名和 runtime 校验。
- 不改变 npm 包版本，不改变 Session 格式和 wire 协议。

### D2 模型可见身份

目标：模型在 LePal 产品中自称 LePal，同时保留「基于 DeepSeek Harness」的事实归属。

方案：

1. `system-prompt` 增加 `productName` 配置，默认仍为 `DeepSeek Harness`，身份句改为 `You are an AI agent powered by ${productName}.`。
2. `harness-dev-context` 增加 `productName` 配置，替换 checkout、Web GUI 和 source prompt 中的硬编码名称。
3. LePal Web composition 将两处设为 `LePal`；上游默认值不变，避免影响上游快照。
4. Creator 预设的 `You help the user customize DeepSeek Harness itself.` 改为可配置产品名，或在 LePal 预设中覆盖；优先选择参数化，不复制整份预设。
5. 统一措辞为「LePal, built on DeepSeek Harness」，既表明产品身份，也保留引擎归属。

验收：

- 上游默认配置的模型文本不变，现有快照通过。
- LePal composition 的模型上下文出现 LePal，不出现「DeepSeek Harness 是本产品」的表述。
- 新增/更新 LePal 相关模型输出快照。

### D3 遥测身份

目标：LePal 不在用户不知情时把产品分析或会话内容发往上游 DeepSeek 收集端。

方案：

1. 在 LePal composition 中禁用 `desktop-product-telemetry` 和 `product-analytics` 默认收集；保留行和代码，用 `disabled`/`enabled: false` 关闭，符合「隐藏而非删除」。
2. 会话反馈遥测单独决策：要么在 LePal 中禁用上游 exporter，要么改成仅本地记录并明确提示；在 LePal 自有收集端就绪前，不保留默认上游端点。
3. 如果未来启用产品分析，使用 LePal 自有 endpoint、`serviceName: lepal-desktop` 和独立 channel；配置项显式，不内置第二份默认地址。
4. 增加测试：Desktop 默认 composition 不包含 `deepseeksvc.com`，遥测行处于禁用状态，反馈入口仍可用。
5. 隐私文档披露模型请求、反馈入口和遥测的实际边界。

验收：

- 全新安装的 Desktop 不向上游发送产品分析或反馈遥测。
- 代码和测试中不存在 LePal 默认启用上游收集端的路径。
- 不删除遥测包，不破坏上游未启用该关闭项的 profile。

### D4 About、安装器与包元数据

方案：

1. About 面板补齐产品名、产品版本、引擎版本、版权和「LePal is an independent fork of DeepSeek Harness, licensed MIT.」；macOS 使用 `credits`，Windows 使用对话框 detail。
2. 版权主体按决策使用发布主体或 `LePal contributors`；不使用会暗示 DeepSeek 授权的表述。
3. Desktop `package.json` 的 `author` 与安装器 publisher 占位保持一致；正式签名仍由发布环境提供。
4. 三个 LePal 包补 `author`、`homepage`，并修正 `repository`；如果暂不发布，标记 `private: true` 或移除 `publishConfig`，防止误发布到 `@deepseek-ai` scope。
5. macOS category 评估是否从 `developer-tools` 改为更符合通用工作区的类别；该项只影响 Finder/Launchpad 分类。

验收：

- About 和安装器显示 LePal、产品版本、版权和上游归属。
- 新包元数据不再指向上游仓库，或明确标记为不发布。
- 打包测试断言 About 字段和包元数据。

### D5 Web 与 PWA 身份

方案：

1. 补 `manifest.webmanifest` 的 `id`、`description`、`lang`、`dir` 和 `categories`；`name`/`short_name`/图标保持 LePal。
2. 不改变默认端口，不处理 P0-D3 的同 origin 旧安装身份。
3. 检查 `apple-mobile-web-app-title`、favicon、theme color 与品牌色一致。

验收：

- 新安装的 PWA 使用 LePal 名称、图标和稳定 `id`。
- 已有官方 DSH PWA 不被修改；限制写入 P0-D3。

### D6 身份不变量门禁

新增 `scripts/verify-lepal-identity.ts` 及测试，检查：

- Web 标题、manifest、Apple title 为 LePal。
- Desktop `productName`、`appId`、协议、artifact 名、About 和安装器显示名为 LePal。
- 只注册 `lepal://`，真实打包拒绝 `com.deepseek.*`。
- LePal composition 的模型身份为 LePal，遥测默认不指向上游。
- 用户可见的 shipped 文案中没有上游产品名；引擎标识、技术目录、测试和继承文档使用允许列表。

门禁接入现有 `hygiene` 或 `doc-sync` 聚合，并在 CI 中执行；不新增运行时依赖。

验收：

- 门禁在干净树通过，并能对故意改回 `DeepSeek Harness` 的 fixture 失败。
- 允许列表只包含真实引擎标识，不包含产品文案。

## P1-E：文档与法律归属

### E1 根级 NOTICE

新增 `NOTICE`（纯文本，英文）：

- LePal 是 DeepSeek Harness 的独立 fork；继承代码仍受根 `LICENSE` 的 MIT 条款约束，保留 DeepSeek 版权声明。
- LePal 新增代码的版权与许可（按决策使用发布主体或 contributors）。
- Anthropic `skill-creator` 的 Apache-2.0 归属和修改说明，指向包内 `LICENSE.txt`/`NOTICE`。
- 第三方依赖指向 `THIRD_PARTY_NOTICES.md`。
- 商标声明：DeepSeek 和 DeepSeek Harness 是 DeepSeek 的商标；LePal 与 DeepSeek 无关联，也未获其背书。
- 反馈入口会离开应用，进入第三方收集页。

### E2 法律与隐私文档

新增双语文件，沿用根文档的 `*.md` / `*.zh.md` / `*.i18n.yaml` 结构：

- `LEPAL_LEGAL.md` / `.zh.md`：许可地图、fork 来源、Anthropic 归属、第三方依赖、商标、品牌资产来源、文档归属、发布边界。
- `LEPAL_PRIVACY.md` / `.zh.md`：本地数据 `~/.lepal`、模型请求、产品遥测、会话反馈、反馈入口、更新检查、插件与网络工具、用户如何清除数据。

文档只描述工程事实，不冒充法律意见；发布主体和最终条款由发布负责人确认。

### E3 许可和声明随包分发

1. Desktop `extraResources` 增加根 `LICENSE`、`NOTICE`、`THIRD_PARTY_NOTICES.md`、`LEPAL_LEGAL.md`、`LEPAL_PRIVACY.md`。
2. 增加打包测试，断言这些文件出现在安装包 Resources 中。
3. 验证 Electron/Chromium 自带许可文件仍在；如果缺失，补充打包配置。
4. npm 包的 `files` 确保包含包内法律文件；`skill-creator` 的 `LICENSE.txt`/`NOTICE` 随 `skills/` 发布。

### E4 Anthropic 归属完整性

1. 保持 `skills/skill-creator/LICENSE.txt` 和 `NOTICE` 原样。
2. 测试覆盖：npm tarball、Desktop asar、Skill Explorer 导出 zip 三条路径都包含两份文件。
3. 包 README 的 Apache-2.0 说明与 `NOTICE` 一致；不声称 LePal 对上游内容拥有版权。

### E5 第三方声明补充

新增 `LEPAL_THIRD_PARTY_NOTICES.md`，只记录非 npm 资产：

- Anthropic `skills/skill-creator`（Apache-2.0，修改说明）。
- 蓝色菱形图标来源和权利记录（按 E7）。
- CMB 反馈收集页只作为外部链接，不复制其内容。
- 明确 `@linxin666/dsh-client-ui-skill-explorer` 未被复制，仅参考公开 UI 行为。

不手改 `THIRD_PARTY_NOTICES.md`；生成器门禁继续通过，LePal 补充文件单独维护。

### E6 文档地图与升级指南

1. 更新 `LEPAL.md` / `LEPAL.zh.md` 的文档地图，加入 `NOTICE`、法律和隐私文档。
2. 更新 `LEPAL_P1_PLAN.md`：记录 P1-D/P1-E 的范围、完成状态和暂缓项。
3. 如果 D1 改变版本口径，新增 `docs/upgrade-guide/v0.2.2-rc.5/lepal-product-version/guide.md` 及 `.zh.md`/`.i18n.yaml`。
4. 保持上游 README、包 README 和 `docs/` 正文不改写；只在新增文档和 LePal 计划中记录差异。

### E7 品牌资产来源

在 `LEPAL_LEGAL.md` 和包 README 中记录蓝色菱形图标的来源（`le-pal-dev`）、作者/权利方和使用范围；如果来源或授权不明确，先按发布主体确认，不把未确认资产标记为已授权。

## 决策清单

以下决策会直接影响实现范围，需要先确认：

| 编号 | 问题 | 建议 | 影响 |
| --- | --- | --- | --- |
| 1 | 是否引入独立 LePal 产品版本？版本号用什么？ | 不引入；Settings 和 About 使用 `app.getVersion()`（已定）。 | D1、artifact 名、About。 |
| 2 | 模型自称 LePal，还是继续称 DeepSeek Harness？ | 默认 LePal，保留对上游引擎的如实说明（已定）。 | D2、模型快照。 |
| 3 | 上游产品分析和会话反馈遥测如何处理？ | 默认全部关闭，代码保留（已定）。 | D3、隐私文档、反馈数据。 |
| 4 | 版权/发布主体是谁？ | `LePal`（已定）。 | NOTICE、About、安装器 publisher。 |
| 5 | 三个 LePal 包是否发布到 npm？ | 保留在 release family 中，并随 LePal 应用分发（已定）。 | D5、E5、包元数据。 |
| 6 | 隐私文档是公开材料还是内部说明？ | 公开双语版本，措辞保守。 | E2、发布评审。 |
| 7 | 图标权利链是否已经确认？ | 先确认来源和授权，再写入法律文档。 | E7、品牌资产。 |

## 分支与提交

分支 `lepal/p1-identity-legal` 已从 `lepal/p1-product-experience` 顶端切出。建议提交拆分：

1. `docs(lepal): plan product identity and legal attribution`
2. `test(lepal): add product identity invariants`
3. `feat(lepal): separate the product version from the engine version`
4. `feat(prompt): make the product identity configurable`
5. `fix(telemetry): disable upstream analytics in LePal`
6. `docs(lepal): add notices, legal, and privacy documents`
7. `build(desktop): ship license and notice files`
8. `docs(lepal): record identity and legal decisions`

如果审阅面过大，可拆成两个 stack：

- `lepal/p1-product-identity`：D1-D6。
- `lepal/p1-docs-legal`：E1-E7，基于 identity 分支。

P1 仍以 P0 为底座；这两个分支不直接改 upstream 分支。

## 验收

身份：

- 打包后的 macOS `Info.plist`：`CFBundleIdentifier=com.lepal.harness`，名称和显示名为 LePal，协议只有 `lepal`。
- Windows 安装包：显示名 LePal，卸载项和快捷方式为 LePal，真实打包拒绝 `com.deepseek.*`。
- About、Settings 和 artifact 名使用产品版本；runtime 校验使用引擎版本。
- 模型上下文出现 LePal，并保留「built on DeepSeek Harness」归属。
- 全新 Desktop 不向上游发送产品分析或会话反馈遥测。
- 身份门禁通过，并能拒绝回归。

法律与文档：

- 根 `LICENSE` 保持上游原文；新增 `NOTICE`。
- `LEPAL_LEGAL.md`、`LEPAL_PRIVACY.md` 及中文对照通过翻译配对。
- `skill-creator` 的 `LICENSE.txt`/`NOTICE` 在 npm tarball、Desktop asar 和导出 zip 中存在。
- Desktop 安装包 Resources 包含 `LICENSE`、`NOTICE`、`THIRD_PARTY_NOTICES.md`、法律和隐私文档。
- `THIRD_PARTY_NOTICES.md` 生成器门禁通过；LePal 补充文件不手改生成内容。
- `LEPAL.md` 文档地图和 P1 计划已更新。

建议执行：

```sh
pnpm run build:artifacts
pnpm run build:check
pnpm run test:gui -- <focused>
pnpm run doc-sync
pnpm run verify-third-party-notices
pnpm run verify-translation-pairing
pnpm run verify-md-links
pnpm run verify-package-meta
pnpm run verify-cordis-config
pnpm run verify-client-ui-i18n
```

打包验证由发布负责人在真实 macOS/Windows 环境执行；本阶段只输出命令，不把未执行的安装验收标记为通过。

## 不做什么

- 不改写上游 README、包 README 和 `docs/` 正文。
- 不重命名 `@deepseek-ai/dsh-*`、`DSH_HOME`、`dsh-app://`、Session 格式和 wire 协议。
- 不删除账号、Welcome、通知和测试代码。
- 不做正式签名、公证、Windows 打包或发布 CI。
- 不接 LePal 自有遥测或自动更新服务。
- 不改变 PWA 默认端口和同 origin 旧安装身份。
- 不把工程合规文档写成法律意见，不声称 DeepSeek 背书。

## 风险

- 模型身份是 model-visible 变更，会影响快照和期望输出；用默认值保持上游不变，只在 LePal composition 覆盖。
- 版本拆分触及打包、更新和 runtime 校验测试；更新已禁用，但仍需覆盖 artifact 名和 `app.getVersion()`。
- 关闭遥测会影响现有反馈数据链路，需要产品确认；关闭前先确认没有依赖上游收集端的运营流程。
- 发布主体未定时，版权和 NOTICE 只能使用占位；正式发布前必须替换。
- `@deepseek-ai` scope 的 public 包存在误发布风险；在发布策略确认前不执行任何 npm publish。
