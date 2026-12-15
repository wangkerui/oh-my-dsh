# LePal third-party notices supplement

This file supplements [THIRD_PARTY_NOTICES.md](../THIRD_PARTY_NOTICES.md), which is generated from workspace manifests and covers upstream npm dependencies. It records LePal-specific npm dependencies, assets, and non-npm components whose declarations are owned here rather than by that generator. Do not edit the generated file by hand.

## Anthropic `skills/skill-creator`

- Source: <https://github.com/anthropics/skills/tree/main/skills/skill-creator>
- Original work: Copyright 2026 Anthropic, PBC.
- License: Apache License, Version 2.0.
- LePal adaptation: replaces Claude Code, Claude.ai, and Cowork specific instructions; removes the eval viewer and the `claude -p` model-driving CLI; retains and adapts the standard-library packaging and benchmark helpers; restates the workflow for LePal tools and the LePal Skill Explorer.
- Files: `packages/client/ui-lepal-skill-explorer/skills/skill-creator/LICENSE.txt`, `NOTICE`, `SKILL.md`, `references/`, and `scripts/`.
- Distribution: the package, Desktop application, and Skill Explorer export include the license and notice.

`skill-reviewer` is independently written by LePal and does not reuse Anthropic text.

## LePal brand artwork

The blue-diamond artwork used by the Desktop application and the LePal brand package comes from the LePal product layer (the `le-pal-dev` work). It is not part of the upstream DeepSeek Harness brand set. Copyright (c) 2026 LePal.

## Feedback collection page

The feedback entry links to a collection page operated by a third party. LePal does not copy or redistribute that page's content and does not append account, device, workspace, or session data to the URL.

## Reference package

`@linxin666/dsh-client-ui-skill-explorer` was used only as a reference for public UI behavior. LePal does not copy its source files or build artifacts. Its `package.json` declares BSD-3-Clause while its README badge says Apache-2.0; LePal does not rely on either grant for its own implementation.

## WeKnora knowledge-base plugin

- Package: [`@wxg-prc-cpg/dsh-weknora`](https://github.com/Tencent/WeKnora/tree/main/packages/dsh-weknora), version 0.1.0.
- License: MIT.
- Distribution: declared as a direct runtime dependency of `@deepseek-ai/dsh-web-app` and `@deepseek-ai/dsh-client-ui-lepal-weknora-config`, and loaded through the built-in `weknora` row.

The configuration page in `packages/client/ui-lepal-weknora-config` adapts the standalone `dsh-weknora-config` plugin source. That source is MIT-licensed; the adapted implementation remains under LePal's MIT license.

## Electron and Chromium

The Desktop application embeds Electron and Chromium. Electron ships their license files inside the application bundle. Those licenses are not repeated here.

## Upstream DeepSeek Harness

LePal inherits DeepSeek Harness under the MIT License. The upstream copyright notice is in the root `LICENSE` and in [NOTICE](../NOTICE).
