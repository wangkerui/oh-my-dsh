# 压缩余量按上下文窗口缩放

本补充文件记录 LePal fork 中 compaction-basic 压力余量的当前行为。上游 `packages/compaction/compaction-basic/README.md` 与 `packages/llm/llm-deepseek/README.md` 的中英文版本仍按上游 0.3.0-rc.1 的固定余量公式描述；当前合并包含下列改动，实际默认值以本文件、源码和[升级指南](../docs/upgrade-guide/v0.3.0-rc.1/compaction-headroom/guide.zh.md)为准。

## 问题

上游触发条件为 `floor(min(W × thresholdRatio, W − O − headroomTokens))`，其中 `W` 是路由模型窗口，`O` 是生效请求输出上限，默认 `thresholdRatio: 0.8`、`headroomTokens: 65536`。固定余量在所有约 368,640 token 以下的窗口都低于 `0.8 × W`，因此第二项实际决定阈值：`O = 8192` 时，128,000 token 窗口在 54,272 token（42%）就触发，200,000 token 窗口在 126,272 token（63%）触发。过早压缩产生的小摘要无法通过“摘要必须小于被遮蔽范围”的替换校验，会话会反复压缩而无法推进。

## 当前行为

`@deepseek-ai/dsh-compaction-basic` 新增可选配置 `headroomRatio`（默认 `0.05`，取值 `(0, 1]`），可在顶层设置，也可在 `modelPolicies` 中按精确 `{ provider, model }` 覆盖。有效余量与触发阈值改为：

```
effectiveHeadroom = min(headroomTokens, floor(W × headroomRatio))
threshold = floor(min(W × thresholdRatio, W − O − effectiveHeadroom))
```

非正压力预算校验同样使用 `effectiveHeadroom`。默认 `headroomRatio: 0.05`、`O = 8192` 时，各窗口的默认阈值如下：

| 窗口 `W` | 有效余量 | 触发阈值 | 占窗口 |
|---:|---:|---:|---:|
| 32,000 | 1,600 | 22,208 | 69% |
| 64,000 | 3,200 | 51,200 | 80% |
| 128,000 | 6,400 | 102,400 | 80% |
| 200,000 | 10,000 | 160,000 | 80% |
| 1,000,000 | 50,000 | 800,000 | 80% |
| 2,000,000 | 65,536（封顶） | 1,600,000 | 80% |

`headroomTokens` 仍是余量的绝对上限（窗口约 1,310,720 token 起封顶生效），也是 `maxTokens` 的默认来源；`maxTokens` 不随 `headroomRatio` 缩放。默认配置现在能从约 8,710 token 的窗口开始解析（此前 73,728 token 以下因固定余量直接报压力预算错误），更小的窗口由原有的保留尾部校验拒绝。显式设置大于 `floor(W × headroomRatio)` 的 `headroomTokens` 也会被比例封顶。

## 调优与迁移

- 要提早压缩，降低 `thresholdRatio`，不要依赖放大 `headroomTokens`。
- 要保留固定余量行为，在对应配置行或 `modelPolicies` 条目上设置 `headroomRatio: 1`，再设置所需 `headroomTokens`。
- 只对部分路由调优时，在 `modelPolicies` 中设置该路由的 `headroomRatio` 或 `headroomTokens`；顶层值保持默认。
- 该默认值变化属于对外可感知的破坏性变更，完整迁移步骤见[升级指南](../docs/upgrade-guide/v0.3.0-rc.1/compaction-headroom/guide.zh.md)，决策理由见 [Agent Note](../.agents/notes/implemented/bug-fix/2026-12-21-scale-compaction-headroom-with-context-window.zh.md)。

## 验证

[compaction-basic 单元测试](../packages/compaction/compaction-basic/tests/compaction-basic.spec.ts)覆盖各窗口阈值、`headroomTokens` 绝对上限、按模型覆盖、比例校验与 8,710/8,709 边界；[Loader 组合测试](../packages/compaction/compaction-basic/tests/loader-composition.spec.ts)覆盖配置解析与非法值拒绝。无需密钥的 headless 场景 [compaction-headroom-scale](../snapshots/session/compaction-headroom-scale/snapshot.yml) 固定默认比例下的小窗口主动压缩；依赖固定余量调优的既有场景与实时冒烟用例显式设置 `headroomRatio: 1`。
