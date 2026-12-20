# LePal 第三方声明补充

本文件补充 [THIRD_PARTY_NOTICES.md](../THIRD_PARTY_NOTICES.md)。后者由工作区清单生成，覆盖上游 npm 依赖。本文件记录由 LePal 自行维护的专属 npm 依赖、资产和非 npm 组件声明。不要手工修改生成的 THIRD_PARTY_NOTICES.md。

## Anthropic `skills/skill-creator`

- 来源：<https://github.com/anthropics/skills/tree/main/skills/skill-creator>
- 原始作品：Copyright 2026 Anthropic, PBC.
- 许可：Apache License, Version 2.0。
- LePal 改编：替换 Claude Code、Claude.ai 和 Cowork 专用说明；移除评估查看器和驱动模型的 `claude -p` 命令行工具；保留并适配标准库打包与基准测试辅助脚本；按 LePal 工具和 LePal Skill Explorer 重写工作流程。
- 文件：`packages/client/ui-lepal-skill-explorer/skills/skill-creator/LICENSE.txt`、`NOTICE`、`SKILL.md`、`references/` 和 `scripts/`。
- 分发：npm 包、Desktop 应用和 Skill Explorer 导出均包含该许可和 NOTICE。

`skill-reviewer` 由 LePal 独立编写，不复用 Anthropic 文本。

## LePal 品牌素材

Desktop 应用和 LePal 品牌包使用的蓝色菱形图形来自 LePal 产品层（`le-pal-dev` 工作）。它不属于上游 DeepSeek Harness 品牌集。版权 (c) 2026 LePal。

## 反馈收集页

反馈入口会链接到由第三方运营的收集页。LePal 不复制或再分发该页面的内容，也不会在 URL 后追加账号、设备、工作区或 Session 数据。

## 参考包

`@linxin666/dsh-client-ui-skill-explorer` 仅作为公开 UI 行为的参考。LePal 不复制其源文件或构建产物。其 `package.json` 声明 BSD-3-Clause，而 README 徽章写 Apache-2.0；LePal 的实现不依赖其中任一许可。

## WeKnora 知识库插件

- 包：[`@wxg-prc-cpg/dsh-weknora`](https://github.com/Tencent/WeKnora/tree/main/packages/dsh-weknora)，版本 0.1.0。
- 许可：MIT。
- 分发：作为 `@deepseek-ai/dsh-web-app` 和 `@deepseek-ai/dsh-client-ui-lepal-weknora-config` 的直接运行时依赖声明，并通过内置的 `weknora` 行加载。

`packages/client/ui-lepal-weknora-config` 中的配置页改编自独立的 `dsh-weknora-config` 插件源码。该源码采用 MIT 许可；改编实现仍归 LePal 的 MIT 许可。

## Electron 与 Chromium

Desktop 应用内嵌 Electron 和 Chromium。Electron 在应用包内附带它们的许可文件。这些许可不在此处重复。

## 上游 DeepSeek Harness

LePal 按 MIT 许可继承 DeepSeek Harness。上游版权声明位于根目录 `LICENSE` 和 [NOTICE](../NOTICE)。
