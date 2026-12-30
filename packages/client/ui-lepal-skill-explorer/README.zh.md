---
description: "提供 LePal Skill Explorer 包及其内置的 skill-creator。"
kind: "package-reference"
---

# @deepseek-ai/dsh-client-ui-lepal-skill-explorer

[English](README.md) | 中文

## 概述

本包负责 LePal Skill Explorer 的 Host 半边、随包提供的 skills 和浏览器面板。它通过 `ctx.skills` 注册 `skill-creator` 和 `skill-reviewer`，通过受认证路由提供分组元数据、受保护的文件操作和评审任务，并在 LePal Web 与 Desktop 中挂载卡片式技能库，以及由 skill-creator 引导的创建、编辑、带评审的本地导入、带评审的 ClawPartner 批量导入和 LePal 技能市场。

## 目录

- [使用本包](#use-this-package)
- [理解实现](#understand-the-implementation)
- [延伸阅读](#further-exploration)
- [模型体验](#model-experience)
- [已知限制与延后工作](#known-limitations-and-deferred-work)
- [开发备注](#dev-note)

-----

<a id="use-this-package"></a>
## 使用本包

LePal 的正式组合会挂载本包，无需配置；本地、技能市场和 ClawPartner 导入评审使用当前默认模型。

“技能市场”入口从配置的 LePal 门户服务获取已发布技能，以卡片式展示技能，并展示版本与更新说明、切换订阅，通过与本地导入一致的目标位置、可选 AI 评审、确认和结果向导安装所选版本。市场页提供“返回技能列表”回到本地技能卡片库。浏览、订阅、安装和分享都需要本地 LePal 账号；未登录时页面仅提示通过左下角账号菜单登录，不加载技能市场数据，也不重复显示当前登录用户信息。本地技能卡片只有在保存的 AI 评审状态为通过且结论为 `allow` 或 `allow-with-warnings` 时提供“分享”，Host 在上传前会再次核对结论与当前内容摘要。分享会发布技能本身或一个新的不可变 SemVer 版本。

### 选择本包的场景

当 LePal 构建需要提供内置 `skill-creator` 和原生 Skill Explorer 面板时使用本包。本包是增量组件，不替代上游 skill registry 或 filesystem provider。

### 最小配置

本包没有必填配置字段。可在 `cordis.yml` 调整评审限制、创建生成限制、技能市场请求超时和可选的显式模型路由：`reviewTimeoutMs`、`reviewTtlMs`、`maxCandidates`、`maxReviewFiles`、`maxReviewBytes`、`maxFileBytes`、`maxOutputTokens`、`createTimeoutMs`、`createTtlMs`、`createMaxInputBytes`、`createMaxOutputTokens`、`createMaxContentBytes`、`marketRequestTimeoutMs`（默认 `15000`）、`marketTransferTimeoutMs`（默认 `120000`）、`provider` 和 `model`。`provider` 与 `model` 必须同时提供；省略时使用 `agentDefaultModel`。

-----

<a id="understand-the-implementation"></a>
## 理解实现

<details>
<summary>实现内部细节 — 点击展开</summary>

Host 半边在 `BUNDLED_SKILL_RANK` 注册 `SkillProvider`。它读取内置的 `skill-creator` 和 `skill-reviewer` 指令，移除 YAML frontmatter，并暴露两个 skill 定义。文件及其 Apache-2.0 许可证和 NOTICE 随 `skills/` 发布。精确 Web 路由负责列出、读取、预览、创建、更新、启用、分类、导出、移入 `.trash`、导入和评审本地及 ClawPartner 导入；所有路由都经过 Connection 准入，写操作重新解析扫描路径。默认导入 zip；目录选择在浏览器中打包成同一归档。ClawPartner 页面列出 `~/.pal/workspaces/default/skills` 中的目录型技能包和单文件 Markdown 技能，预览单个候选的指令正文和有大小限制的文件清单，并导入勾选的批次。此页只显示已安装到 ClawPartnerDesktop 的技能；ClawPartner 技能市场中的下载技能可通过本地导入，或先安装到 ClawPartnerDesktop。每个候选在预览、评审和导入前都在 Host 重新核对，并使用同一套有大小限制的归档流程，导入结果逐项保留。选中的 ClawPartner 批次会合并成一个 Host 拥有的来源；最后一步评审该来源，已评审导入路由消费保留的快照。

技能市场路由为 `GET /api/lepal-skill-explorer/market/catalog`、`GET /api/lepal-skill-explorer/market/detail`、`POST /api/lepal-skill-explorer/market/subscribe`、`GET /api/lepal-skill-explorer/market/download` 和 `POST /api/lepal-skill-explorer/market/share`。它们通过 `ctx.lepalAuth.getAccessGrant()` 读取当前访问授权，并以 OAuth Bearer 令牌调用同级 LePal 门户的 `/portal-api/skills*` API；缺少、过期或被拒绝的授权返回 `LEPAL_LOGIN_REQUIRED`，刷新暂时失败返回 503 `LEPAL_AUTH_REFRESH_UNAVAILABLE` 并保留本地授权。浏览器不会收到令牌。下载的字节会交给与本地 zip 相同的导入评审、已评审提交和跳过评审导入路由。分享会解析可写本地路径，要求已跟踪评审为 `approved` 且结论为 `allow` 或 `allow-with-warnings`，并核对内容摘要，再导出有大小限制的归档并携带请求的 SemVer 版本以及可选的展示标题和更新说明发布。

本地或 ClawPartner 导入先选择保存位置，最后再执行可选的 AI 评审。调用模型之前，Host 对候选的每个文件执行确定性检查：凭据文件、可执行或启用宏的负载、嵌套归档、密钥、危险命令模式、动态执行和带脚本的 SVG 资源。本地发现高危会直接结束评审，不调用模型。其余情况由 Host 解析来源，在配置限制内把 `SKILL.md` 和每个本地有发现的文件分别放进独立的单文件请求，连同内置 `skill-reviewer` 指令发送给默认模型；通过本地检查的文件不发送。请求结论、发现、剩余风险和内置目录内的用途分类。Host 合并每个文件的结论和发现，并只采用 `SKILL.md` 请求的分类。无法放进 AI 评审限制的 `SKILL.md` 会使评审进入需要人工确认；因限制被省略的本地标记文本会保留本地发现并添加覆盖发现。评审发现带有本地或 AI 来源与规则摘要，运行中的评审会用单行显示当前文件和检查类型，并显示已评审技能数和 AI 文件数。浏览器轮询任务状态，可取消或手动跳过，并且只在用户显式确认后导入已评审的原始来源。评审通过（`allow` 或 `allow-with-warnings`）的技能自动启用；`block`、`needs-human-review`、模型失败或跳过的评审仍可导入，但 Host 会强制禁用。待评审来源和模型输出只在内存中保留到配置的 TTL 过期；每个技能的评审状态和内容摘要会持久化。

AI 分类只能返回内置目录中的 id：`office`、`content`、`data`、`research`、`development`、`collaboration`、`automation` 和 `other`。目录之外一律归为 `other`，模型不能新增分类。浏览器在确认导入、创建或编辑时只展示同一内置列表。可写技能的评审状态保存在 `$DSH_HOME/skill-explorer/reviews.json`，并记录被评审内容的摘要；摘要只忽略由界面管理的分类和启用状态 frontmatter 字段。启用操作经过 Host 门禁，未通过、跳过、出错或内容已变化的技能会被拒绝。技能卡片可以再次发起 AI 评审；复审会写回分类、更新摘要，并在通过时自动启用技能。

创建向导保留手动填写，但默认由 skill-creator 生成：用户描述工作流，Host 向默认模型请求结构化草稿，之后可以用补充要求继续优化。手动与生成草稿都进入与导入一致的最后 AI 评审和分类步骤。Host 在内存中保留同一份候选来源，只在确认后写入；评审失败、跳过或未通过时结果保持禁用。编辑也复用该步骤：Host 把现有资源和修改后的 SKILL.md 打包评审，提交时只使用保留的评审版本。通过的编辑自动启用技能；未通过或跳过的编辑仍会保存，但强制禁用。

创建、编辑、导入与评审共用同一个结果块，说明操作、最终启用状态和逐项导入结果；跳过的导入会列出原因。结果页是同一引导式步骤的最后一步，因此标准“上一步”会回到评审步骤并开始新的评审。向导会让最终确认保持可见，直到用户返回技能列表。返回列表（包括取消向导）会刷新列表，同时保留当前搜索、已启用的筛选和折叠的分组。写入成功但刷新失败时，确认会继续显示，并在旁边显示刷新错误和重试入口。

用途分类由 Host 裁决。可写技能的 `category` frontmatter 显式分类直接生效；没有显式分类的技能保持未分类，直到用户选择分类或评审分类给出结果。技能名称不参与分类。展示顺序为 `data`、`research`、`office`、`automation`、`content`、`development`、`collaboration`、`other`，随后是自定义分类和 `unclassified`。只读技能的分类选择写入 `$DSH_HOME/skill-explorer/categories.json`，不修改 provider 文件；写入串行化，避免覆盖同一文件里的其他分类。内置技能为只读，默认不展示；通过技能库的“筛选 → 显示 → 内置”开关查看。浏览器半边注册侧栏行、带 key 的中心页、按用途分组的卡片式技能库、分类筛选与编辑器，以及引导式子页面。保存位置先通过全局/工作区引导卡片选择，再显式选择工作区。卡片显示简要技能描述；其他详情默认隐藏在信息 HoverCard 中，触屏和键盘用户可以点击固定。导出和用途分类子菜单位于卡片更多菜单；可写技能的删除与二次确认也位于其中。信息详情不再展示用途分类。卡片按钮仍命名为 AI 评审，分类随该操作后台执行。

</details>

-----

<a id="further-exploration"></a>
## 延伸阅读

- [Skills 子系统](../../../docs/subsystems/skills.zh.md) — provider registry 与 skill 加载。
- [skill-filesystem](../../skill/skill-filesystem/README.zh.md) — 本包补充的文件系统 provider。
- [Skill Explorer 计划](../../../lepal/LEPAL_P1_PLAN.md) — P1 的 UI、导入和文件操作范围。

-----

<a id="model-experience"></a>
## 模型体验

间接通过 `dsh-tool-skill`，把本包内置 `skill-creator` 和 `skill-reviewer` 的目录条目及选中的指令正文交给模型。本地和 ClawPartner 导入、创建和编辑还会向默认模型发送独立辅助请求：内置评审指令、每次一个配置限制内的候选文件（`SKILL.md` 和本地标记文件）、内置分类目录，以及每个文件一个 JSON 评审结果请求。创建向导还会发送内置 skill-creator 指令、用户描述或当前草稿，并请求一个结构化技能草稿。

#### KV Cache effect

挂载本包时，两个内置 skill 的名称和描述进入 skill 目录。加载任一下正文会在 tool-skill 插入点改变请求前缀。只修改正文不会改变目录条目；修改描述才会。每个导入评审请求携带自己的候选内容；稳定的评审 system prompt 和内置分类目录可能共享 provider 缓存前缀，但候选文件文本独立变化。创建生成请求共享稳定的 skill-creator 指令，但每次携带新的描述或草稿。

## 已知限制与延后工作

<a id="known-limitations-and-deferred-work"></a>


本包有意只允许写入它扫描的四个根：项目和用户的 `.dsh/skills`，以及项目和用户的 `.agents/skills`。Harness 根由 `$DSH_HOME` 解析（默认 `~/.lepal`），共享 agent 根由 `$DSH_AGENTS_HOME` 解析（默认 `~/.agents`）。分类、编辑、评审、启用和删除都接受同一组根，因此被标记为可写的条目不会在写入时失败。

- **归档大小限制** — 导出、评审或导入单个技能包时，超过 20,000 个条目、64 MB 未压缩大小或 32 MB 压缩大小会被拒绝。
- **Provider 提供的 skill 只读** — bundled 和 provider-file 条目不提供编辑、删除或启用控件。
- **Registry 加本地根** — 列表合并 Host registry 与这四个扫描根；自定义 provider 根只使用 registry 路径，并保持只读。
- **导入只创建** — 归档和 ClawPartner 导入都会跳过已存在的名称；UI 报告原因，永不覆盖。
- **进行中的评审任务只在内存中** — 尚未完成的来源、进度和部分模型输出随配置的 TTL 过期，不写入 Session 日志。取消或过期的导入、创建或编辑必须重新评审；完成的写入只保留有界评审状态、摘要、发现和内容摘要。
- **历史未跟踪技能不设门禁** — 没有评审记录的技能（包括既有技能和手工创建技能）维持当前启用行为，直到一次被跟踪的导入、编辑或评审为其创建记录。
- **外部修改在启用时检测** — 在 Explorer 之外修改技能后，卡片会继续显示原评审状态；Host 在启用时执行摘要检查，并转为需要评审。
- **生成草稿只包含指令** — 创建向导不执行 creator 脚本或生成资源二进制；额外文件仍需手动编辑或导入。
- **两个内置 skill** — `skill-creator` 用于编写 skill；`skill-reviewer` 用于导入前的静态安全审查。
- **Python 辅助脚本是可选项** — `package_skill.py` 和 `aggregate_benchmark.py` 只使用 Python 标准库；没有 Python 时 skill 仍可使用。
- **Apache-2.0 资产** — `skills/skill-creator` 保留其上游许可证；包本身为 MIT。

<a id="dev-note"></a>
### 开发备注

内置 skill 是适配版本，不是原样 vendored copy。来源和修改见 `skills/skill-creator/NOTICE`。
