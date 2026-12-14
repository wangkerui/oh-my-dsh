import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { Context } from '@deepseek-ai/cordis'
import SkillRegistry from '@deepseek-ai/dsh-skill'
import { describe, expect, it } from 'vitest'
import * as SkillExplorer from '../src/index.ts'

const DESCRIPTION = 'Create, revise, test, and package LePal skills. Use whenever the user wants to turn a workflow into a reusable skill, write or edit a SKILL.md, improve a skill\'s trigger description, test a skill with realistic prompts, or package skills for import through the LePal Skill Explorer.'

describe('LePal bundled skill-creator', () => {
  it('registers and disposes the bundled skill', async () => {
    const ctx = new Context()
    await ctx.plugin(SkillRegistry)
    const fiber = await ctx.plugin(SkillExplorer)
    const skillPath = fileURLToPath(new URL('../skills/skill-creator/SKILL.md', import.meta.url))
    const resourcePath = fileURLToPath(new URL('../skills/skill-creator/', import.meta.url))

    expect(await ctx.skills.list()).toEqual([{
      name: 'skill-creator',
      description: DESCRIPTION,
      invocation: { modelInvocable: true, userInvocable: true },
      provider: 'lepal-skill-creator',
      source: 'bundled',
      path: skillPath,
      resourceBase: { kind: 'directory', path: resourcePath },
    }, {
      name: 'skill-reviewer',
      description: 'Review a LePal skill before importing, enabling, or relying on it. Use when the user asks whether a SKILL.md or skill directory is safe, when a skill comes from an untrusted source, or when a skill asks for credentials, network access, shell commands, filesystem writes, or broad permissions.',
      invocation: { modelInvocable: true, userInvocable: true },
      provider: 'lepal-skill-reviewer',
      source: 'bundled',
      path: fileURLToPath(new URL('../skills/skill-reviewer/SKILL.md', import.meta.url)),
      resourceBase: { kind: 'directory', path: fileURLToPath(new URL('../skills/skill-reviewer/', import.meta.url)) },
    }])

    const loaded = await ctx.skills.get('skill-creator')
    const reviewer = await ctx.skills.get('skill-reviewer')
    expect(reviewer?.content).toContain('# Skill Reviewer')
    expect(reviewer?.content).toContain('static review')
    expect(loaded?.content).not.toContain('---\nname: skill-creator')
    expect(loaded?.content).toContain('# Skill Creator')
    expect(loaded?.content).toContain('Package and import')
    await fiber.dispose()
    expect(await ctx.skills.list()).toEqual([])
  })

  it('ships the attribution and the adapted frontmatter', async () => {
    const source = await readFile(new URL('../skills/skill-creator/SKILL.md', import.meta.url), 'utf8')
    expect(source).toMatch(/^---\nname: skill-creator\ndescription: .+\n---\n/u)
    expect(source).toContain('Anthropic')
    expect(source).toContain('Apache-2.0')
    expect(await readFile(new URL('../skills/skill-creator/NOTICE', import.meta.url), 'utf8'))
      .toContain('https://github.com/anthropics/skills/tree/main/skills/skill-creator')
    expect(await readFile(new URL('../skills/skill-creator/LICENSE.txt', import.meta.url), 'utf8'))
      .toContain('Apache License')
    for (const name of ['package_skill.py', 'aggregate_benchmark.py', 'utils.py']) {
      const script = await readFile(new URL(`../skills/skill-creator/scripts/${name}`, import.meta.url), 'utf8')
      expect(script).not.toMatch(/^\s*(?:from|import)\s+(?:yaml|subprocess)\b/mu)
    }
  })
})
