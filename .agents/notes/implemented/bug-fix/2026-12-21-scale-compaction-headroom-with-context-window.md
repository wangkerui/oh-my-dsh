# Agent Note: Scale compaction headroom with the context window

Status: implemented

English | [中文](2026-12-21-scale-compaction-headroom-with-context-window.zh.md)

## Problem

Compaction triggered well before `thresholdRatio` documented on small and medium windows. With `thresholdRatio: 0.8` and the default `headroomTokens: 65536`, the trigger was `floor(min(W × 0.8, W − O − 65536))`, where `W` is the routed window and `O` the effective request output cap. With `O = 8192`, a 128,000-token window met the trigger at 54,272 tokens (42%) instead of 102,400 (80%), and a 200,000-token window at 126,272 (63%). The fixed buffer fell below `0.8 × W` for every window under about 368,640 tokens, so the second term decided the threshold. The affected route compacted at 42%; a summary that was not smaller than its shadowed span was rejected by the replacement guard, and one session recorded 127 compaction attempts without progress. The [routed-model compaction policy](../architecture/2026-07-20-routed-model-context-and-compaction-policy.md) owns the policy model. Shrink-pricing units and a degrade path for non-shrinking summaries are separate concerns and remain unchanged.

## Decision

`CompactionPolicyConfig` accepts `headroomRatio?: number`: the window fraction capping the pressure headroom. `resolveConfig` defaults it to `0.05`, `resolveTargetPolicy` inherits or overrides it by exact `{ provider, model }`, and `validatePolicy` applies the existing `assertRatio` rule, so values outside `(0, 1]` or non-numbers fail plugin load for both top-level and per-model configuration. The Schemastery schemas in [`src/index.ts`](../../../../packages/compaction/compaction-basic/src/index.ts) declare the field for Loader normalization, and the generated configuration catalog includes it.

`resolveCompactSpec` computes `effectiveHeadroom = min(headroomTokens, floor(contextWindow × headroomRatio))` and uses it for both the nonpositive pressure-budget guard and the threshold cap:

`threshold = floor(min(contextWindow × thresholdRatio, contextWindow − reservedCompletionTokens − effectiveHeadroom))`.

With the default `headroomRatio: 0.05` and `O = 8192`, the resolved threshold is 22,208 tokens for a 32,000-token window (69%), 51,200 for 64,000 (80%), 102,400 for 128,000 (80%), 160,000 for 200,000 (80%), 800,000 for 1,000,000 (80%), and 1,600,000 for 2,000,000 (80%); `headroomTokens` binds again from 1,310,720 tokens, where 5% of the window reaches 65,536. The full `0.8 × W` term starts to decide the threshold from about 54,613 tokens with an 8,192-token reservation. Windows below the previous 73,728-token floor now resolve from about 8,710 tokens; smaller windows fail the unchanged retained-tail check.

`headroomTokens` remains the absolute cap on that buffer and the default source of `maxTokens`. The summarization output cap is not scaled by `headroomRatio`. Because the ratio caps explicit as well as default headroom, a deployment that set a larger `headroomTokens` to compact early now compacts later; it can lower `thresholdRatio` instead, or set `headroomRatio: 1` to let `headroomTokens` act as a fixed buffer. Small-window deployments no longer need a per-model `headroomTokens` override. The breaking default and the migration are recorded in the [upgrade guide](../../../../docs/upgrade-guide/v0.3.0-rc.1/compaction-headroom/guide.md).

## Alternatives considered

- **Enable the host-plane compaction-basic row.** Rejected: the host plane deliberately holds only the shared token meter, and compaction backends are per-preset by design, so no host-plane policy could reach a preset route.
- **Have the adapter declare a larger context window.** Rejected: misreporting capacity makes the provider reject over-limit requests.
- **Lower the fixed `headroomTokens` default.** Rejected: a smaller constant still limits windows below its own scale and remains a magic number.
- **Rely on a per-install override.** Rejected as the fix: the default would stay broken for every small-window deployment that did not repeat the override, though the override remains valid.
- **Scale `maxTokens` with `headroomRatio`.** Rejected: summary output cap is an absolute generation budget, not part of the trigger buffer; shrinking it on small windows would limit summary quality.
- **Apply the ratio only to default headroom and leave explicit values uncapped.** Rejected: explicit `headroomTokens` would then restore the fixed-buffer behavior inconsistent with the operator's `thresholdRatio`; `headroomRatio: 1` expresses that choice instead.

## Consequences

- The window fraction decides proactive compaction on windows where the output reservation and proportional headroom leave room; 128k–200k windows default to 80% instead of 42%–63%.
- One validated field, `headroomRatio`, is configurable globally and per model; `headroomTokens` keeps its absolute-cap role and `maxTokens` default.
- Default behavior changes for every deployment below about 368,640 tokens, and explicit large `headroomTokens` values are capped on small windows. The upgrade guide records both and the `thresholdRatio` / `headroomRatio: 1` remedies.
- The headroom still leaves at most the window-scaled ratio below the trigger; the token meter's four-characters-per-token heuristic under-prices CJK and JSON-heavy prompts, so the 0.05 default still needs validation against CJK-heavy traffic.

## Testing

Unit tests cover resolved thresholds for 32,000 through 2,000,000 token windows, the absolute `headroomTokens` cap, top-level and per-model `headroomRatio` inheritance and validation, and that `maxTokens` defaults stay unscaled. Loader composition tests parse the field and reject an invalid ratio. Existing unit and live-smoke cases that deliberately pin a fixed headroom set `headroomRatio: 1`; the keyless headless scenario [`compaction-headroom-scale`](../../../../snapshots/session/compaction-headroom-scale/snapshot.yml) pins a small-window proactive compaction under the new default.
