# Agent Note: LePal skill 分类使用可写 metadata 与只读覆盖

Status: implemented

[English](2026-12-14-lepal-skill-category-ownership.md) | 中文

## 问题

LePal skill 来自可写的项目与全局根目录，也来自只读的内置和 provider 条目。用户需要从卡片技能库为每个 skill 修改一个用途分类，但这两类所有权模型不能共用同一个存储位置。只把分类写进 `SKILL.md` 可以随导出移动、并跟随直接文件编辑，却无法在不修改 provider 文件的前提下为内置 skill 分类。只存在本地 catalog 能覆盖所有 provider，却会让可写 skill 的导出丢失分类，并忽略直接在 skill 文件里修改的分类。

分类还有两类生产者。固定名称规则必须在没有模型时生效，而后续 LLM 分类必须通过同一份持久化分类写入，不能引入第二个事实来源。浏览器不能拥有这个决定，因为它无法判断 provider 所有权，也无法安全写入源文件。

## 决策

可写 skill 在 `SKILL.md` frontmatter 中保存显式分类。只读 skill 使用 `$DSH_HOME/skill-explorer/categories.json` 中的串行化覆盖；provider 文件保持不变。覆盖写入是原子的、权限为 `0o600`，并在 Host 插件实例内串行化，因此并发修改分类不会丢弃同一文件里的其他条目。

可写范围覆盖 Explorer 扫描的四个根：项目和用户的 `.dsh/skills`，以及项目和用户的 `.agents/skills`。发现与受保护写入共享同一份根定义，因此列表返回的 `writable` 标记与分类、编辑、评审、启用、删除路由接受的集合不会漂移。Harness 根由 `$DSH_HOME` 解析，共享 agent 根由 `$DSH_AGENTS_HOME` 解析。

分类解析优先级如下：

1. 可写 skill 的显式分类，或只读 skill 的覆盖值。
2. 固定名称规则：`skill-`、`personalized-pages` 和 `official-plugins` 归为 `meta`，`office` 归为 `office`。
3. `unclassified`。

选择自动会清除显式值，之后重新回落到固定规则。列表路由同时返回解析后的分类及其来源（`fixed`、`explicit` 或 `unclassified`）。分组按分类生成、排序和计数，而不是按存储来源。浏览器只负责本地化内置分类 ID，不自行推断分类。

展示顺序为 `data`、`research`、`office`、`automation`、`content`、`development`、`collaboration`、`other`、`meta`，随后是自定义分类和 `unclassified`。同一目录顺序驱动 Host 分组、浏览器筛选和分类选择器。

未来的 LLM 分类器通过同一个 `set-category` 路径写入显式分类，不另建分类存储，也不绕过固定规则优先级。

## 考虑过的备选方案

- **把所有分类都存进本地覆盖文件。** 拒绝，因为导出的可写 skill 会丢失分类，直接在 `SKILL.md` 中修改的分类也会被忽略。
- **把所有分类都存进 frontmatter。** 拒绝，因为内置和 provider 拥有的 skill 是只读的，修改其文件会破坏 provider 所有权。
- **只在浏览器计算分类。** 拒绝，因为 Host 才掌握可写根、provider 身份和串行化持久化；浏览器缓存会丢失覆盖值，并在多个窗口间产生分歧。
- **只从目录名或存储根推导分类。** 拒绝，因为存储是来源，不是用途；技能库必须按使用目的分组。

## 后果

可写 skill 的导出会保留分类，而只读分类只存在于本机，不会随导出的 provider bundle 移动。只读分类需要一个小型 JSON 文件，每次修改需要一次串行写入。

覆盖文件损坏时列表请求会失败，而不是静默丢弃用户分类。自定义分类保持自由文本；两个固定规则和未分类状态保留稳定 ID。

在 LLM 分类上线前，未命中固定规则的名称保持未分类，直到用户修改；卡片技能库会显示这一状态，而不是用猜测的分类隐藏它。

## 验证

由固定规则与覆盖文件测试、针对 `.dsh` 与 `.agents` 根的可写 frontmatter 路由测试、只读覆盖路由测试、共享 `.agents` 技能的评审路由测试、卡片重新分组与分类编辑组件测试，以及桌面和窄屏下的组装 Web 场景覆盖。`build:artifacts`、`build:check`、本地化、翻译配对、客户端包和包依赖检查覆盖集成面。
