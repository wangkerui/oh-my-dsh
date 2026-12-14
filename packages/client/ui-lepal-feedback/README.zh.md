---
description: "从侧栏底部打开 LePal 反馈收集表。"
kind: "package-reference"
---

# @deepseek-ai/dsh-client-ui-lepal-feedback

[English](README.md) | 中文

## 概述

本包在侧栏底部、Settings 旁加入 LePal 自己的“意见反馈”入口。点击会在新标签页打开配置的 HTTPS 收集表。它不提供 Host 行为。

## 目录

- [使用本包](#use-this-package)
- [了解实现](#understand-the-implementation)
- [模型体验](#model-experience)
- [已知限制和后续工作](#known-limitations-and-deferred-work)

-----

<a id="use-this-package"></a>
## 使用本包

LePal 的发布组合会挂载本包。默认目标为 LePal 反馈收集表。

### 最小配置

部署需要其他收集表时，把 `url` 设为另一个 HTTPS 地址。非 HTTPS 值会在插件加载时失败。

-----

<a id="understand-the-implementation"></a>
## 了解实现

浏览器半边注册带图标和本地化标签的 `sidebar.footer.action` 条目。点击时以 `noopener,noreferrer` 打开配置的 URL；它不代理、不内嵌、也不读取目标页面。

-----

<a id="model-experience"></a>
## 模型体验

无，因为浏览器入口只打开外部收集表。

#### KV 缓存影响

无；入口不向模型请求增加提示、工具、skill 或上下文。

## 已知限制和后续工作

<a id="known-limitations-and-deferred-work"></a>

- **外部目标** — 收集表由部署方托管；LePal 不读取它的响应。
- **没有内嵌表单** — 入口打开独立标签页，不内嵌跨域页面。

<a id="dev-note"></a>
### 开发备注

None.
