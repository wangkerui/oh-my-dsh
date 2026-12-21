# Agent Note: 让压缩余量随上下文窗口缩放

Status: implemented

[English](2026-12-21-scale-compaction-headroom-with-context-window.md) | 中文

## 问题

压缩在中小窗口上远早于 `thresholdRatio` 所述比例触发。`thresholdRatio: 0.8` 且默认 `headroomTokens: 65536` 时，触发条件为 `floor(min(W × 0.8, W − O − 65536))`，其中 `W` 是路由窗口，`O` 是生效请求输出上限。`O = 8192` 时，128,000 token 的窗口在 54,272 token（42%）而非 102,400（80%）达到触发点，200,000 token 的窗口在 126,272（63%）达到。对于所有约 368,640 token 以下的窗口，固定余量低于 `0.8 × W`，因此第二项决定了阈值。受影响路由在 42% 压缩；小于被遮蔽范围的摘要被替换校验拒绝，一个会话记录了 127 次无进展的压缩尝试。[路由模型的上下文与压缩策略](../architecture/2026-07-20-routed-model-context-and-compaction-policy.zh.md) 拥有该策略模型。缩减计价的单位问题和不缩减摘要的降级路径是独立问题，保持不变。

## 决策

`CompactionPolicyConfig` 接受 `headroomRatio?: number`：限制压力余量的窗口比例。`resolveConfig` 将其默认为 `0.05`，`resolveTargetPolicy` 按精确 `{ provider, model }` 继承或覆盖，`validatePolicy` 应用现有的 `assertRatio` 规则，因此顶层与按模型配置中超出 `(0, 1]` 或非数字的值都会让插件加载失败。[`src/index.ts`](../../../../packages/compaction/compaction-basic/src/index.ts) 中的 Schemastery schema 声明了该字段以供 Loader 规范化，生成的配置目录也包含它。

`resolveCompactSpec` 计算 `effectiveHeadroom = min(headroomTokens, floor(contextWindow × headroomRatio))`，并将其同时用于非正压力预算检查和阈值上限：

`threshold = floor(min(contextWindow × thresholdRatio, contextWindow − reservedCompletionTokens − effectiveHeadroom))`。

默认 `headroomRatio: 0.05`、`O = 8192` 时，解析出的阈值在 32,000 token 窗口为 22,208（69%），64,000 为 51,200（80%），128,000 为 102,400（80%），200,000 为 160,000（80%），1,000,000 为 800,000（80%），2,000,000 为 1,600,000（80%）；在 1,310,720 token 处窗口的 5% 达到 65,536，`headroomTokens` 重新生效。在 8,192 token 输出预留下，完整的 `0.8 × W` 项从约 54,613 token 起决定阈值。此前 73,728 token 下限以下的窗口现在可从约 8,710 token 起解析；更小的窗口仍会触发未改动的保留尾部校验失败。

`headroomTokens` 仍是该余量的绝对上限，也是 `maxTokens` 的默认来源。摘要输出上限不随 `headroomRatio` 缩放。由于该比例同样限制显式余量与默认余量，原本用更大的 `headroomTokens` 提早压缩的部署升级后会推迟压缩；可以改为降低 `thresholdRatio`，或设置 `headroomRatio: 1` 让 `headroomTokens` 作为固定缓冲生效。小窗口部署不再需要按模型覆盖 `headroomTokens`。破坏性的默认值变化与迁移步骤记录在[升级指南](../../../../docs/upgrade-guide/v0.3.0-rc.1/compaction-headroom/guide.zh.md)。

## 考虑过的替代方案

- **启用宿主层的 compaction-basic 配置行。** 不予采纳：宿主层按设计只保留共享 token meter，压缩后端属于各 preset，宿主层策略无法触达 preset 路由。
- **让适配器声明更大的上下文窗口。** 不予采纳：错报容量会导致提供方拒绝超限请求。
- **降低固定的 `headroomTokens` 默认值。** 不予采纳：更小的常量仍会限制低于其自身尺度的窗口，而且仍是魔法数字。
- **依赖每次安装时覆盖配置。** 不作为修复采纳：未重复设置覆盖的每个小窗口部署仍会面对损坏的默认值，不过覆盖仍然有效。
- **让 `maxTokens` 也随 `headroomRatio` 缩放。** 不予采纳：摘要输出上限是绝对生成预算，不属于触发余量；在小窗口上缩小它会限制摘要质量。
- **只对默认余量应用比例，显式值不加限制。** 不予采纳：显式 `headroomTokens` 会恢复与操作者 `thresholdRatio` 不一致的固定缓冲行为；`headroomRatio: 1` 才表达该选择。

## 影响

- 在输出预留与按比例余量留出空间的窗口上，窗口比例决定主动压缩；128k–200k 窗口默认在 80% 而非 42%–63% 触发。
- 新增一个经过校验的字段 `headroomRatio`，可在全局与按模型配置；`headroomTokens` 保留绝对上限角色及 `maxTokens` 默认来源。
- 对约 368,640 token 以下的每个部署，默认行为都会改变；小窗口上的显式大 `headroomTokens` 也会被限制。升级指南同时记录了 `thresholdRatio` 与 `headroomRatio: 1` 两种补救方式。
- 余量仍至多在触发点下方保留按窗口缩放的比例；token meter 每 token 四字符的启发式对 CJK 与 JSON 密集提示定价偏低，因此 0.05 默认值仍需要针对 CJK 密集流量验证。

## 测试

单元测试覆盖 32,000 至 2,000,000 token 窗口的解析阈值、`headroomTokens` 绝对上限、顶层与按模型 `headroomRatio` 的继承与校验，以及 `maxTokens` 默认值不缩放。Loader 组合测试解析该字段并拒绝无效比例。刻意固定余量的现有单元测试和实时冒烟用例设置 `headroomRatio: 1`；无需密钥的 headless 场景 [`compaction-headroom-scale`](../../../../snapshots/session/compaction-headroom-scale/snapshot.yml) 固定新默认值下的小窗口主动压缩。
