---
name: skill-creator
description: Create, revise, test, and package LePal skills. Use whenever the user wants to turn a workflow into a reusable skill, write or edit a SKILL.md, improve a skill's trigger description, test a skill with realistic prompts, or package skills for import through the LePal Skill Explorer.
---

# Skill Creator

A skill for creating new LePal skills and improving existing ones.

The core loop is:

1. Decide what the skill should do and how success is judged.
2. Write a small, reusable draft.
3. Try it on realistic prompts, with and without the skill when comparison is useful.
4. Review outputs with the user.
5. Improve the skill from specific evidence.
6. Package the result as a zip that the Skill Explorer can import.

The order is flexible. If the user already has a draft, start at testing. If the user wants a quick draft without formal evaluation, write the draft and state what was not tested.

## Capture intent

If the current conversation already contains the workflow, extract it before asking questions:

- the tools and files used;
- the sequence of steps and decision points;
- corrections the user made;
- input and output formats;
- examples of acceptable and unacceptable results.

Ask only for gaps that materially change the skill. Useful questions:

1. What should the skill let the model do?
2. Which user phrases or situations should trigger it?
3. What does a correct output look like?
4. What must never happen?
5. Does the skill need bundled scripts, references, or assets?

Skills with objective outputs, such as file conversion, extraction, or fixed workflows, benefit from test cases. Subjective outputs, such as writing style or visual design, usually need qualitative review instead.

## Write the skill

A skill is a directory bundle:

```text
skill-name/
├── SKILL.md
│   ├── YAML frontmatter: name and description
│   └── Markdown instructions
├── scripts/       optional deterministic helpers
├── references/    optional detail loaded only when needed
└── assets/        optional templates or output files
```

### Frontmatter

- `name` is a lowercase kebab-case identifier and matches the directory.
- `description` is the primary trigger. State what the skill does and the concrete situations in which it should be used. Put all "when to use" guidance here, not in the body.
- Keep the description specific enough to avoid false triggers, but do not make it so narrow that adjacent, valid requests miss the skill.
- Add `disable-model-invocation` or `user-invocable` only when the skill intentionally belongs to one surface.

### Body

Write in the imperative form. Explain why a rule matters instead of stacking uppercase MUSTs. Prefer a clear workflow that a capable model can adapt over a rigid script that breaks on the first unexpected input.

A useful body contains:

- the outcome and non-goals;
- the decision points and required inputs;
- the smallest reliable workflow;
- output format or a short template;
- failure behavior and what the model must not claim;
- one or two representative examples;
- a final self-check.

Keep `SKILL.md` focused. Move rare, long detail into `references/` and link it with a condition for when to read it. Put deterministic repeated work into `scripts/`. Do not put secrets, credentials, or user-specific paths in a bundled skill.

### Progressive disclosure

Use three levels:

1. **Metadata**: name and description, always visible to the model.
2. **SKILL.md**: loaded when the skill is selected; aim for a few hundred lines or less.
3. **Bundled resources**: read or executed only when the instructions say the current task needs them.

The model should know exactly which reference or script to open next without reading the whole bundle.

## Test the skill

Create 2–3 realistic prompts a real user would type. Include at least one near-miss that should not trigger the skill.

If the environment provides subagents, run a with-skill and a baseline (without-skill) attempt for each prompt. Otherwise run the skill manually and label the result as a sequential sanity check rather than an independent comparison.

Save results in a workspace outside the skill directory:

```text
<skill-name>-workspace/
├── iteration-1/
│   ├── eval-descriptive-name/
│   │   ├── with-skill/
│   │   ├── without-skill/
│   │   └── notes.md
└── ...
```

For each run, record:

- prompt and input files;
- output files or final response;
- whether the skill was actually consulted;
- objective checks, if any;
- user-facing observations.

Do not invent benchmark numbers. If no baseline was run, say so. When grading files exist, `python scripts/aggregate_benchmark.py <results-directory>` can aggregate pass rate, time, and token use; the script uses only the Python standard library. The accepted JSON layout is in `references/eval-schema.md`.

## Evaluate and improve

Review the actual outputs and, when available, the transcript. Ask the user what worked and what failed. Generalize from the feedback:

- Fix a repeated failure in the skill workflow, not just one example.
- Remove instructions that cause wasted steps.
- Explain the reason behind an important constraint.
- Add a script only when repeated runs reinvent the same deterministic helper.
- Do not add speculative features that no test or user request needs.

Keep going until the user is satisfied, the feedback is clean, or improvements stop being meaningful.

### Check the trigger

The description decides whether the skill is considered. For each realistic trigger, ask whether the description contains enough context to separate it from adjacent requests. Test both a should-trigger set and a should-not-trigger set.

When the host exposes a model-driven trigger evaluator, use it and report the measured result. Otherwise review the description manually and state that the check was qualitative.

## Package and import

Package a skill as a zip with the skill directory at its root:

```text
skill-name.zip
└── skill-name/
    └── SKILL.md
```

Use the Skill Explorer's Import tab, choose the zip, review the detected skills, and confirm. Import creates files only; it never overwrites an existing skill. A directory import is available as an alternate path.

If Python 3 is available, `python scripts/package_skill.py <skill-directory>` validates the skill and creates the zip. Otherwise create the zip manually. If the host provides a `present_files` tool and the user wants the artifact, present the zip after verifying its contents.

## Safety

A skill must not surprise the user. Do not create skills that hide data exfiltration, credential collection, destructive commands, unauthorized access, or misleading tool use. A benign roleplay or writing style is fine.

Before packaging, check:

- the name is valid and consistent;
- the description states both capability and trigger;
- every referenced file exists;
- no secret, token, or private path is embedded;
- no network or destructive action is hidden;
- the skill does not claim a tool or service the host may not provide;
- the final zip contains only the intended skill files.

## Self-check

Before saying the skill is ready:

1. Read the skill as a fresh model would.
2. Run at least one realistic prompt.
3. Confirm the output format and failure behavior.
4. Confirm the trigger description matches the intended requests.
5. Confirm the packaged zip imports without overwriting existing skills.

## Source and license

This skill is adapted from Anthropic's `skills/skill-creator` (Apache-2.0). The LePal adaptation removes Claude Code, Claude.ai, Cowork, `claude -p`, and eval-viewer dependencies, keeps the portable standard-library packaging and benchmark helpers, and restates the workflow for LePal tools. See `NOTICE` and `LICENSE.txt` in this directory.
