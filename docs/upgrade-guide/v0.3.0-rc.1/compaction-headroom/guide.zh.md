---
kind: upgrade-guide
description: "compaction-basic 现在按上下文窗口缩放压力余量，因此默认压缩在中小窗口上会推迟到更晚的阈值触发。"
---

# 压缩余量改为按上下文窗口缩放

[English](guide.md) | 中文

## 变更

`@deepseek-ai/dsh-compaction-basic` 的主动压缩触发条件原为 `floor(min(W × thresholdRatio, W − O − headroomTokens))`，其中 `headroomTokens` 默认 65,536。设路由模型窗口为 `W`、生效请求输出上限为 `O`，在约 368,640 token 以下的窗口中，固定余量会低于 `0.8 × W`。当 `O = 8,192` 时，128,000 token 的窗口会在 54,272 token（42%）触发而非 102,400（80%），200,000 token 的窗口则在 126,272 token（63%）触发。

新的可选字段 `headroomRatio` 默认 `0.05`，按窗口限制余量：`effectiveHeadroom = min(headroomTokens, floor(W × headroomRatio))`。触发条件为 `floor(min(W × thresholdRatio, W − O − effectiveHeadroom))`。采用默认值且 `O = 8,192` 时，128,000 token 的窗口现在在 102,400 token 触发，200,000 token 的窗口在 160,000 token 触发；约 55,000 token 及以上的窗口达到 80% 比例。`headroomTokens` 仍是绝对上限，也是 `maxTokens` 的默认值；摘要输出上限不缩放。此前因默认固定余量超过预算而失败的窗口现在可以解析；窗口小到保留尾部无法低于触发阈值时，仍会以原有的保留预算错误失败。

升级后，依赖显式 `headroomTokens`（且其值大于 `floor(W × headroomRatio)`）或依赖旧默认触发点的部署会推迟压缩。显式将 `headroomTokens` 设置在不高于该比例的部署不受影响。

## 迁移

1. 若要提早压缩，请在 `cordis.yml` 的 `@deepseek-ai/dsh-compaction-basic` 配置行或受影响的 `modelPolicies` 条目上降低 `thresholdRatio`。例如在输出预留与余量允许时，`thresholdRatio: 0.7` 会在窗口的 70% 触发。
2. 若要保留固定余量缓冲，请保留 `headroomTokens` 并在同一配置行或模型策略上设置 `headroomRatio: 1`。此时 `headroomTokens` 仅按其自身数值限制余量。`headroomRatio` 接受 `(0, 1]` 内的数值。
3. 若只有部分路由需要不同的余量，可按模型在 `modelPolicies` 中设置 `headroomRatio`；顶层值仍是默认值。
4. 运行 `dsh --profile <name> --dump-config`，确认 `compaction-basic` 配置行显示预期的 `thresholdRatio` 与 `headroomRatio`。然后继续一段此前会在旧阈值压缩的对话，确认压缩会等到新阈值才触发。
