---
description: "在设置中编辑内置 WeKnora 知识库插件行。"
kind: "package-reference"
---

# @deepseek-ai/dsh-client-ui-lepal-weknora-config

[English](README.md) | 中文

## 概述

本包在 LePal 设置中增加一个页面，用于读取、校验并写入内置 `weknora` 插件行。页面可编辑服务地址、API Key、租户 ID、知识库范围、Agent ID、工具开关、超时、引用链接和工具名前缀，可用未保存的值测试连接，并通过 `configEditor` 让保存的配置无需重启即可生效。API Key 不会返回浏览器；页面只收到是否已配置以及末四位。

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

LePal 的发布组合会挂载本包，无需安装、启用或配置。

### 何时选择它

当 LePal 构建内置 WeKnora 插件并需要在设置中暴露其配置时选择本包。页面只编辑唯一的 `weknora` 行；其他 id 的 WeKnora 行仍需手动配置。本包本身不增加模型工具。

### 最小配置

本包没有配置字段。没有 profile 覆盖时，内置 `weknora` 行会读取 `WEKNORA_BASE_URL`、`WEKNORA_API_KEY`、`WEKNORA_TENANT_ID`、`WEKNORA_KNOWLEDGE_BASE_IDS` 和 `WEKNORA_AGENT_ID`。

-----

<a id="understand-the-implementation"></a>
## 了解实现

<details>
<summary>实现细节——点击展开</summary>

Host 半边注册一个需要认证的 `/weknora-config` 前缀路由，提供 `GET state`、`POST save` 和 `POST test` 三个动作。状态按 profile、环境变量、默认值的顺序解析生效值，并报告每个字段的来源；API Key 只保留末四位。保存时先使用 WeKnora 插件自己的 `resolveConfig` 校验候选配置，再调用 `configEditor.edit()`，由 Loader 校验并重新挂载该行。测试连接以较短超时请求 `GET /knowledge-bases`，并返回稳定的失败码供浏览器侧本地化显示。请求体和响应共享 `src/contract.ts` 中的 Zod 定义。

浏览器半边注册一个 `settings.section` 贡献（`id: 'weknora-config'`，order 80）及其 `settings.section.icon` 图标。页面在挂载时加载状态，提交完整表单值，并用本地化文案显示连接结果。两套字典位于 `src/client/locales.ts`。

</details>

-----

<a id="further-exploration"></a>
## 进一步探索

- [配置编辑器](../../boot/config-editor/README.zh.md) — 持久化 profile 配置并协调 Loader。
- [设置](../../client/ui-settings/README.zh.md) — 声明 `settings.section` 槽契约。
- [LePal 产品补充](../../../lepal/LEPAL.md) — 记录共享引擎之上的产品层。

-----

<a id="model-experience"></a>
## 模型体验

无；本包只贡献浏览器界面与 profile 配置，模型可见工具由 `dsh-weknora` 提供。

#### KV Cache 影响

无；本包不组装或发送模型请求。保存后重新挂载该行时，`dsh-weknora` 注册的工具可能变化。

## 已知限制与延后事项

<a id="known-limitations-and-deferred-work"></a>

- **整块写入** — 保存会把当前生效的完整配置写入 profile 补丁，之后通过环境变量修改的字段仍停留在保存时的值。
- **只处理一行** — 页面只定位唯一的 `weknora` 行；额外的 WeKnora 行需要手动配置。
- **探测范围** — 测试连接只调用 `GET /knowledge-bases`，不测试检索、文档阅读或问答。
- **Key 存储** — 保存会把当前生效的 API Key 以明文写入 profile 补丁，包括来自环境变量的 Key；清除已保存的 Key 会从补丁中移除它。
- **需要 profile 组合** — 没有 `configEditor` 时页面只读；`weknora` 行不存在时会报告缺失。
- **两种语言** — 页面提供英文与简体中文；其他语言回退到英文。

<a id="dev-note"></a>
### 开发备注

页面改编自独立的 `dsh-weknora-config` 插件。上游变化时同步维护 `src/contract.ts` 与 WeKnora 插件的默认值及 `resolveConfig` 契约。
