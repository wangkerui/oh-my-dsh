# Agent Note: Create wizard drafts with skill-creator and gates the result

Status: implemented

English | [中文](2026-12-14-lepal-skill-creator-create.zh.md)

## Problem

The create page collected a name, description, and instructions without using the bundled `skill-creator`. Users had to know the SKILL.md structure themselves, and generated or manually authored content had no common provenance or review behavior. The create step also needed to keep a manual fallback when no model is configured.

## Decision

The create wizard starts with a natural-language description. The Host runs an asynchronous generation task using the bundled `skill-creator` instructions and requests one strict JSON draft: name, description, optional when-to-use guidance, content, and a fixed-catalog category. The draft is editable, and the user can send the current draft plus an additional instruction for another pass. Generation jobs are bounded by timeout, TTL, input bytes, output tokens, and content bytes, and the browser can cancel them.

The Host validates the generated name, description, body, name length, and content bound. A category outside the fixed catalog becomes `other`; `skill-*` and `office*` names still win with fixed categories. The manual fill path skips generation but reaches the same review step.

Final confirmation builds the candidate on the Host, retains it in the shared review service, and writes the same source through the reviewed-import commit route. Manual and generated drafts both show verdicts, findings, and editable fixed-catalog categories before creation. A blocked, failed, or skipped review still creates the skill but forces it disabled for a later card review. The retained-source and mutation rules are recorded in [the staged mutation review note](2026-12-15-lepal-skill-mutation-review.md).

## Alternatives considered

- **Call the model from the browser.** Rejected because source writes, model credentials, category bounds, and review ownership belong to the Host.
- **Save the generated draft before the user confirms.** Rejected because the design requires an editable confirmation step.
- **Write an AI-generated skill directly enabled.** Rejected because a creator model is not a safety review; the pending record and automatic reviewer provide the enable gate.
- **Reuse the reviewer prompt for generation.** Rejected because creation needs the creator's workflow and a different structured output, while review remains a separate verdict contract.

## Consequences

Generation uses one model call when requested, and creation uses one review call unless the user skips it. Generation jobs and pending review sources are memory-only until their TTLs, while the created skill and its review record are durable. A model or review failure still leaves a disabled skill that can be reviewed or deleted. Manual creation remains available and follows the same review and enablement rules as a generated draft.

## Verification

Host tests cover generation and refinement, JSON validation, fixed and fallback categories, input bounds, cancellation, retained-source creation, and skipped creation. Client tests cover the prompt-to-draft flow, refinement, manual fallback, draft preservation, review classification, and reviewed creation. The assembled Web scenario generates a draft, reviews it, and checks the retained review commit.
