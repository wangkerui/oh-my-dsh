---
description: "提供 LePal Skill Explorer 包及其内置的 skill-creator。"
kind: "package-reference"
---

# @deepseek-ai/dsh-client-ui-lepal-skill-explorer

[English](README.md) | 中文

## 概述

本包负责 LePal Skill Explorer 的 Host 半边、随包提供的 skills 和浏览器面板。它通过 `ctx.skills` 注册 `skill-creator` 和 `skill-reviewer`，通过受认证路由提供分组元数据和受保护的文件操作，并在 LePal Web 与 Desktop 中挂载技能浏览、创建、编辑、归档导入和 ClawPartner 导入页面签。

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

LePal 的正式组合会挂载本包，无需配置。

### 选择本包的场景

当 LePal 构建需要提供内置 `skill-creator` 和原生 Skill Explorer 面板时使用本包。本包是增量组件，不替代上游 skill registry 或 filesystem provider。

### 最小配置

本包没有配置字段。

-----

<a id="understand-the-implementation"></a>
## 理解实现

<details>
<summary>实现内部细节 — 点击展开</summary>

Host 半边在 `BUNDLED_SKILL_RANK` 注册 `SkillProvider`。它读取内置的 `skill-creator` 和 `skill-reviewer` 指令，移除 YAML frontmatter，并暴露两个 skill 定义。文件及其 Apache-2.0 许可证和 NOTICE 随 `skills/` 发布。精确 Web 路由负责列出、读取、创建、更新、启用、导出、移入 `.trash` 和导入 skill；所有路由都经过 Connection 准入，写操作重新解析扫描路径。默认导入 zip；目录选择在浏览器中打包成同一归档。ClawPartner 页面签列出 `~/.pal/workspaces/default/skills` 中的目录型技能包和单文件 Markdown 技能，支持单项导入和勾选批量导入。此页只显示已安装到 ClawPartnerDesktop 的技能；ClawPartner 技能市场中的下载技能可通过归档导入，或先安装到 ClawPartnerDesktop。每个候选都在 Host 重新核对并使用同一套有大小限制的归档流程，导入结果逐项保留。浏览器半边注册侧栏行、带 key 的中心页和各页面签。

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

间接通过 `dsh-tool-skill`，把本包内置 `skill-creator` 和 `skill-reviewer` 的目录条目及选中的指令正文交给模型。

#### KV Cache effect

挂载本包时，两个内置 skill 的名称和描述进入 skill 目录。加载任一下正文会在 tool-skill 插入点改变请求前缀。只修改正文不会改变目录条目；修改描述才会。

## 已知限制与延后工作

<a id="known-limitations-and-deferred-work"></a>


本包有意只允许写入扫描到的用户和项目 skill；这些是当前约束，不是隐藏行为。

- **Provider 提供的 skill 只读** — bundled 和 provider-file 条目不提供编辑、删除或启用控件。
- **Registry 加本地根** — 列表合并 Host registry 与项目、用户 skill 根；自定义 provider 根只使用 registry 路径。
- **导入只创建** — 归档和 ClawPartner 导入都会跳过已存在的名称；UI 报告原因，永不覆盖。
- **两个内置 skill** — `skill-creator` 用于编写 skill；`skill-reviewer` 用于导入前的静态安全审查。
- **Python 辅助脚本是可选项** — `package_skill.py` 和 `aggregate_benchmark.py` 只使用 Python 标准库；没有 Python 时 skill 仍可使用。
- **Apache-2.0 资产** — `skills/skill-creator` 保留其上游许可证；包本身为 MIT。

<a id="dev-note"></a>
### 开发备注

内置 skill 是适配版本，不是原样 vendored copy。来源和修改见 `skills/skill-creator/NOTICE`。
