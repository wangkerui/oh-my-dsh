---
kind: upgrade-guide
description: "Compaction-basic now scales pressure headroom with the context window, so default compaction triggers later on small and medium windows."
---

# Compaction headroom scales with the context window

English | [中文](guide.zh.md)

## Change

`@deepseek-ai/dsh-compaction-basic` used `floor(min(W × thresholdRatio, W − O − headroomTokens))` for its proactive compaction trigger, with `headroomTokens` defaulting to 65,536. For a routed model window `W` and effective request output cap `O`, the fixed buffer fell below `0.8 × W` on windows under about 368,640 tokens. With `O = 8,192`, a 128,000-token window compacted at 54,272 tokens (42%) instead of 102,400 (80%), and a 200,000-token window at 126,272 (63%).

The new optional `headroomRatio` field, default `0.05`, caps the headroom by the window: `effectiveHeadroom = min(headroomTokens, floor(W × headroomRatio))`. The trigger is `floor(min(W × thresholdRatio, W − O − effectiveHeadroom))`. With default values and `O = 8,192`, the 128,000-token window now triggers at 102,400 tokens and the 200,000-token window at 160,000; windows of about 55,000 tokens or more reach the 80% fraction. `headroomTokens` remains the absolute cap and the default for `maxTokens`; the summary output cap does not scale. Windows that previously failed because the default fixed headroom exceeded their budget now resolve; a window small enough that its retained tail cannot sit below the trigger still fails with the existing retention error.

Deployments that rely on an explicit `headroomTokens` larger than `floor(W × headroomRatio)`, or on the old default trigger, compact later after upgrading. Deployments that set `headroomTokens` at or below that share are unchanged.

## Migration

1. To compact earlier, lower `thresholdRatio` on the `@deepseek-ai/dsh-compaction-basic` row of `cordis.yml` or on the affected `modelPolicies` entry. For example, `thresholdRatio: 0.7` triggers at 70% of the window where the output reservation and headroom leave room.
2. To keep a fixed headroom buffer, keep `headroomTokens` and set `headroomRatio: 1` on the same row or model policy. `headroomTokens` then caps the buffer only by its own value. `headroomRatio` accepts numbers in `(0, 1]`.
3. Set `headroomRatio` per model under `modelPolicies` when only some routes need a different buffer; the top-level value remains the default.
4. Run `dsh --profile <name> --dump-config` and confirm the `compaction-basic` row shows the intended `thresholdRatio` and `headroomRatio`. Then continue a conversation that previously compacted at the old threshold and confirm compaction waits until the new threshold is reached.
