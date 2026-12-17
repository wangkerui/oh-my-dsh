# LePal 法律与归属说明

[English](LEPAL_LEGAL.md) | 中文

本文记录 LePal 产品层的许可和归属事实，是工程说明，不构成法律意见。

## 上游许可

LePal 是 DeepSeek Harness 的独立 fork。继承的源码仍适用 [LICENSE](../LICENSE) 中的 MIT 许可，并保留 DeepSeek 版权声明；本页不替换、也不缩小该许可。

## LePal 新增内容

LePal 专属包、品牌资产、文档和修改的版权归 LePal 所有（Copyright (c) 2026 LePal），按 MIT 许可提供。根目录 [NOTICE](../NOTICE) 记录 fork 关系和上游版权。

## Anthropic 内容改编

Skill Explorer 随包提供改编自 Anthropic [skills 仓库](https://github.com/anthropics/skills/tree/main/skills/skill-creator) 的 `skill-creator`。原始作品版权归 Anthropic, PBC（2026），按 Apache-2.0 许可。改编内容、修改说明和 NOTICE 位于：

```text
packages/client/ui-lepal-skill-explorer/skills/skill-creator/
```

该目录中的 `LICENSE.txt` 和 `NOTICE` 会随 npm 包、Desktop 应用和 Skill Explorer 导出一起分发。`skill-reviewer` 由 LePal 独立编写，不复用 Anthropic 文本。

## 第三方软件

[THIRD_PARTY_NOTICES.md](../THIRD_PARTY_NOTICES.md) 列出直接的上游 npm 依赖，由 `scripts/gen-third-party-notices.ts` 生成，不要手工修改。[LEPAL_THIRD_PARTY_NOTICES.md](LEPAL_THIRD_PARTY_NOTICES.md) 补充 LePal 专属的 npm 依赖、资产和非 npm 组件。

Electron 和 Chromium 的许可文件由 Electron 随 Desktop 应用包分发。

## 商标与无背书

“DeepSeek”“DeepSeek Harness”及相关标识归 DeepSeek 所有。LePal 仅用该名称如实描述上游项目。LePal 与 DeepSeek 无关联，也未获其背书或赞助。上游标识的使用规则见继承的 [品牌指南](../BRAND_GUIDELINES.md)。

## 品牌资产

LePal 名称、`apps/desktop/resources/` 和 `packages/client/ui-lepal-brand` 下的蓝色菱形图形，以及 LePal 的 locale 文案，均为 LePal 产品资产，不来自上游 DeepSeek Harness 品牌集。

## 文档归属

继承的 README、包 README 和 `docs/` 页面描述共享引擎，版权和作者归属保持上游不变。LePal 差异记录在 `lepal/LEPAL*.md`、LePal 升级指南和新增包 README 中。文档地图见 [LEPAL.md](LEPAL.md)。

## 分发

LePal Desktop 在应用资源的 `legal/` 目录中附带根许可和 NOTICE，并在 `legal/lepal/` 中附带 LePal 法律和隐私说明。`packages/client/ui-lepal-*` 下的 LePal 专属包随 LePal 应用分发。

## 数据流向

本地数据、模型请求、遥测默认值、反馈入口和更新检查见 [LEPAL_PRIVACY.md](LEPAL_PRIVACY.md)。
