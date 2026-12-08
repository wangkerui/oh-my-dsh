# LePal P1 产品化方案

本文是 P1 的范围计划，不是已实现说明。P0 的边界见 [LEPAL_P0_PLAN.md](LEPAL_P0_PLAN.md)，产品差异入口见 [LEPAL.md](LEPAL.md)。

P1 最初的三项：

1. 新增 LePal feedback 设置入口。
2. 隐藏 LePal 不提供的实验 bundle。
3. 自建 LePal Skill Explorer，并随包提供内置 skills。

后续补充 P1-D「完整产品身份」和 P1-E「文档与法律归属」，见 [LEPAL_P1_IDENTITY_LEGAL_PLAN.md](LEPAL_P1_IDENTITY_LEGAL_PLAN.md)。

模型网关、首启模型发现、签名安装、发布 CI 和自动更新不在本阶段范围。

## 当前实施状态

P1-A 已加入 `packages/client/ui-lepal-feedback`，在侧栏底部 Settings 旁提供“意见反馈”入口并直接打开默认 HTTPS 收集页。P1-C1 已加入 `packages/client/ui-lepal-skill-explorer` 的包骨架、Host `SkillProvider`、Apache-2.0 归属文件和适配后的 `skill-creator`。P1-C2 已加入列表/详情 Host 路由、项目与用户 skill 扫描、侧栏入口和 Skills 面板。P1-C3 已加入 create、update、enable、trash、zip 导出、zip/目录导入、Workspace 切换、全部 Workspace 汇总视图与真实路径显示；`skill-reviewer` 已作为第二个 bundled skill 接入。

P1-D 已把模型身份、运行时上下文和 About 归属统一为 LePal；Desktop Settings 使用 `app.getVersion()`；上游产品分析和会话反馈遥测默认关闭但代码保留；三个 LePal 包作为 release family 成员随应用分发。P1-E 已新增 `NOTICE`、`LEPAL_LEGAL.md`、`LEPAL_PRIVACY.md`、`LEPAL_THIRD_PARTY_NOTICES.md`，并让根许可和声明随 Desktop 的 `legal/` 资源分发。

## 上游合并原则

- 新增包、新增 locale、新增 assets 和新文档承载功能。
- 只在 Web roster、依赖清单和测试接线处修改上游文件。
- 不删除账号、Welcome、安装器或测试文件。
- 不复制 `@linxin666/dsh-client-ui-skill-explorer` 的代码。参考其公开 UI 行为，独立实现，避免许可证和升级耦合。该参考包的 `package.json` 声明 BSD-3-Clause，README 徽章写 Apache-2.0；在许可证澄清前也不复用其源文件或构建产物。
- 继承的 README、包 README 和 `docs/` 正文不改写；P1 文档写入本文件和新增包 README。

## 分支策略

P1 使用独立分支：

```text
lepal/p1-product-experience
```

基线为 `lepal/p0-independent-brand` 的当前顶端。原因：

- P1 依赖 P0 的 `ui-lepal-brand`、`lepal` CLI、一次性 Welcome 和 Web composition。
- 从 upstream 直接开分支无法单独验证 P1。
- 继续在 P0 分支开发会把产品功能和品牌底座混在同一审阅面。

PR 先以 P0 分支为 base；P0 合并后再把 P1 PR 重定向到 master。P0 收到审阅修改时，先把 P1 rebase 到更新后的 P0，再继续 P1。P1 不 force-push 到 P0 分支。

## P1-A：LePal feedback 包

新增：

```text
packages/client/ui-lepal-feedback/
```

职责：

- 在侧栏底部 Settings 旁贡献一个独立的 LePal“意见反馈”入口。
- 点击后在系统浏览器打开配置的收集页。
- 不重新启用账号菜单，不依赖 `ui-settings-account`。
- 收集页 URL 作为显式配置，默认值为 `https://infocol.paas.cmbchina.com/web/collectionDown.html?colId=0ffd5926-5bb7-44f5-aa20-40f50cf6adb3`；测试环境可用配置覆盖，不在代码中维护第二份默认地址。

实现边界：

- Client 包只负责入口、locale 和外部打开请求。
- 不采集账号、设备或 Session 数据；如果将来需要上下文参数，先新增字段契约和隐私审查。
- 新增 8 个 shipped locale 的文案和 package README。
- 上游只增加 Web roster 一行、依赖和 `tsconfig.client` reference。

验收：

- 侧栏底部与 Settings 并列显示“意见反馈”入口。
- 无账号登录也能使用。
- 点击只打开 HTTPS 收集页，不改变工作区状态。
- 账号 UI 仍不存在。
- 测试覆盖入口、locale、URL 校验和外部打开失败。

## P1-B：隐藏不提供的实验 bundle

修改范围：

- `packages/util/official-bundles/src/plugin-manager.ts` 的 `HIDDEN_BUNDLES` 增加：
  - `@deepseek-ai/dsh-experimental-badge-skill-bundle`
  - `@deepseek-ai/dsh-deepseek-chat-import`
- 更新对应测试。

约束：

- 只隐藏插件页条目，不删除包、不删除 locale、不改变安装能力。
- 不批量改插件页排序或其他实验插件。

验收：

- LePal 插件页不再展示这两个 bundle。
- 直接安装和已有 profile 不受影响。
- 其他 hidden bundle 行为不变。

## P1-C：自建 LePal Skill Explorer

新增：

```text
packages/client/ui-lepal-skill-explorer/
```

包名：

```text
@deepseek-ai/dsh-client-ui-lepal-skill-explorer
```

### C1：包骨架与内置 skills

- Host half 注册 `SkillProvider`，从包内 `skills/` 读取内置 skills。
- 首批内置 `skill-creator`：指导模型按官方格式创建 `SKILL.md`、资源文件和触发描述。
- 首批内置 `skill-reviewer`：在导入第三方 skill 或启用前检查提示注入、凭据/网络请求、破坏性命令、过宽触发词和不可信资源引用。
- 首版只做这两个 skill；`skill-packager` 延后，避免首版职责扩散。
- 内置 skills 使用 `BUNDLED_SKILL_RANK`，显示为 bundled 来源；不写入用户 home。只增加有明确职责的 skill，避免目录描述膨胀。
- 资源通过 package `files` 和 `exports` 随包发布。
- 新增 package README、icon、locale 和 skill provider 测试。

内置 skills 不做网络下载，不执行安装脚本。后续新增 skill 必须随包发布并经过相同测试。

### 内置 skill 的内容来源

两个 skill 都没有可直接复用的现成文件：

- 参考包 `@linxin666/dsh-client-ui-skill-explorer` 只提供管理 UI，不包含 `skill-creator` 或 `skill-reviewer`。
- 本仓库的 `.agents/skills/` 是开发者工作流 skill，不是 LePal 产品内置 skill，不能原样打包。
- `skill-creator` 以 Anthropic 的 [skills/skill-creator](https://github.com/anthropics/skills/tree/main/skills/skill-creator) 为依据，按 Apache-2.0 适配；保留其 LICENSE 和署名，写明 LePal 修改，不照搬 Claude Code/Claude.ai/Cowork 专属流程。

因此 `skill-reviewer` 独立编写；`skill-creator` 采用上游 Apache-2.0 内容并适配 LePal：

1. **来源与许可证**：复制 Anthropic `skills/skill-creator` 的 `SKILL.md`、必要 references 和 LICENSE 到新增包的 `skills/skill-creator/`；在包 README 和 `NOTICE` 中注明来源、Apache-2.0 和 LePal 修改。
2. **格式依据**：保留 `docs/subsystems/skills.md`、`packages/skill/skill-filesystem/README.md` 和 `packages/skill/skill/{README,src}` 定义的 frontmatter、名称、描述、资源和加载规则。
3. **LePal 适配**：删除或改写 Claude Code/Claude.ai/Cowork 专属章节、`claude -p` 命令、Anthropic 内部 eval 路径和 subagent 强制假设；保留“捕获意图 → 起草 → 测试 → 评审 → 迭代 → 描述优化 → 打包”的核心流程。
4. **脚本取舍**：保留并适配只依赖 Python 标准库的 `utils.py`、`package_skill.py` 和 `aggregate_benchmark.py`；不移植依赖 `claude -p`、`.claude/commands` 或 eval-viewer 的 `run_eval.py`、`run_loop.py`、`improve_description.py` 和 `eval-viewer/`。
5. **安全依据**：`skill-reviewer` 的检查项由 LePal 自己维护，覆盖提示注入、隐藏指令、凭据读取、网络外发、破坏性命令、过宽触发词、符号链接和路径穿越；不宣称是完整安全审计。
6. **可验证性**：两个 skill 都必须能被官方 parser 加载；`skill-creator` 的产出通过格式测试，`skill-reviewer` 对固定恶意/正常样本给出稳定 verdict。

`skill-creator` 的正文结构（基于上游适配）：

- 先确认用途、触发场景和不适用范围；沿用上游“先捕获意图、再起草和迭代”的主线。
- 生成标准 `SKILL.md` frontmatter，保持 name 为 kebab-case、description 包含“何时使用”。
- 给出正文骨架、渐进披露、示例和资源目录规则。
- 保留上游的测试用例、人工评审、迭代改进和描述优化章节，改成 LePal 可执行的工具和路径。
- 最后执行自检清单：名称、描述、触发词、文件路径、资源引用、无密钥/无网络副作用。

`skill-reviewer` 的正文结构：

- 读取 skill 的全部文件和 frontmatter，不只看描述。
- 检查触发词是否过宽或与已有 skill 冲突。
- 检查隐藏指令、提示注入、凭据/环境变量读取、网络请求、破坏性命令和越权文件访问。
- 检查资源路径、符号链接、压缩包路径穿越和超大文件。
- 输出 `allow` / `allow-with-warnings` / `block`，每项含严重度、证据路径和建议修复；无法判断时输出 `needs-human-review`。

两个 skill 的 README 和包内测试都要说明：内容遵循官方格式独立编写，不复制参考包代码或外部 skill 文本。

### C2：Skill Explorer UI

参考 `@linxin666/dsh-client-ui-skill-explorer` 的信息架构，独立实现：

- 侧边栏 Skill Center 行。
- 中心页面签：Skills、Import、Create、Edit。
- Skills 按来源分组：bundled、project、user、custom、runtime。
- 搜索、来源筛选、启用/禁用筛选、分组折叠、Workspace 切换和全部 Workspace 汇总。
- 行操作：启用/禁用、复制为草稿、编辑、移入 `.trash`。
- Create/Edit 读取和写入官方 `SKILL.md` 格式。
- Import 首版同时支持 zip 和目录；zip 是默认选项，目录作为第二入口。浏览器端复用已有 `fflate` 解压，不新增另一套 zip 依赖。
- zip 只接受包含有效 `SKILL.md` 的候选；导入永远只创建文件，不覆盖已有 skill，并对重复名称、路径穿越、符号链接和超大归档做拒绝或限额处理。
- 所有用户可见文案进入 locale 字典。

实现使用官方 Client slot/layout 服务，不新增核心 slot，不接管 DOM。注册失败只降级面板，不让 shell boot 失败。

### C3：Host 文件操作与安全

- 列表只返回元数据；读取正文、创建、编辑、删除、导出分别有独立操作。
- 所有写路由先重新扫描，确认 skill name 和 path 与展示身份一致；拒绝任意路径和同名 fallback。
- 删除只移动到 `.trash`，不永久删除。
- 路由默认 loopback-only，复用 Host 的认证、Host/Origin 和浏览器会话策略。
- 不读取 `.env`、凭据、Session 或 skill 根之外的任意文件。
- 新增 provider toggle 持久化时使用原子写；损坏文件降级为“未关闭任何 skill”。

## 提交拆分

1. `feat(client): add LePal feedback settings row`
2. `feat(client): hide unsupported LePal bundle entries`
3. `feat(skill): add LePal skill explorer package`
4. `feat(skill): ship bundled skill-creator`
5. `feat(skill): ship bundled skill-reviewer`
6. `feat(skill): add explorer create, edit and trash operations`
7. `feat(skill): add explorer import flow`
8. `docs(lepal): document P1 support and skill management`

每个提交带对应测试；C1 完成前不把 Skill Explorer 加入 Web roster，避免半成品出现在产品中。

## 验收

- `ui-lepal-feedback` 在侧栏底部可见，账号 UI 仍隐藏。
- 两个实验 bundle 在插件页隐藏，包本身仍存在。
- Skill Explorer 在 Web 和 Desktop 显示同一侧栏入口和页面。
- 内置 `skill-creator` 出现在 bundled 来源，模型和用户都能调用。
- 创建、编辑、禁用、删除、导入只影响合法 skill 路径。
- 无网络时面板和内置 skills 仍可用。
- 新增包通过 Client i18n、Cordis config、package meta、依赖策略和 `test:gui`。
- 兼容性检查：`build:artifacts`、`build:check`、文档门禁。

## 暂不实施

以下项目不进入本 P1 分支：

- 私有模型网关、首启模型连接、模型目录。
- macOS/Windows 正式签名、Windows 打包、发布 CI。
- LePal 自有自动更新服务。
- Python SDK/runtime 修改。
- 整体移植旧 `le-pal-dev` 分支的 workflow 或 CI 策略。
- 复制为模板：产品决定放弃。
- 隐藏实验 bundle：本轮暂缓，保留包和插件页行为。

## 待确认

1. 首版保留标准库 Python helpers（packaging、benchmark）是否满足需要；模型驱动的 eval 循环改用后续 LePal 原生 runner。
2. `skill-creator` 和 `skill-reviewer` 的正文按上述结构编写，是否还需要指定必须覆盖的行业或内部规范。
3. Feedback 是否需要测试环境覆盖地址；默认生产地址已确定为 CMB 收集页。
4. zip 导入的单包大小上限和允许的文件类型是否需要额外限制。
