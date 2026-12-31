import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { collectConfigSourceOwnershipViolations, isInlineEnvironmentSource } from './verify-config-source-ownership.ts'

const roots: string[] = []

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

describe('configuration source ownership gate', () => {
  it('accepts a value resolved through a context owner without a process environment read', () => {
    expect(isInlineEnvironmentSource(
      '      headers: !!js "(() => { const token = ctx.get(\'lepalServices\').feedbackServerToken;'
      + ' return token ? { authorization: \'Bearer \' + token } : {} })()"',
    )).toBe(false)
    expect(isInlineEnvironmentSource(
      '        apiKey: !!js "ctx.get(\'launchEnvironment\').get(\'WEKNORA_API_KEY\')?.value"',
    )).toBe(false)
  })

  it('rejects a context-owner expression that also reads the process environment', () => {
    expect(isInlineEnvironmentSource(
      '      headers: !!js "ctx.get(\'lepalServices\').headers ?? process.env.LEGACY_HEADERS"',
    )).toBe(true)
  })

  it('rejects a literal credential expression', () => {
    expect(isInlineEnvironmentSource(
      '      headers: !!js "{ authorization: \'Bearer literal\' }"',
    )).toBe(true)
  })

  it('rejects inline endpoints in shipped bundle patches', () => {
    const root = mkdtempSync(join(tmpdir(), 'dsh-config-source-ownership-'))
    roots.push(root)
    const directory = join(root, 'packages/subagent/subagent-claude-code')
    mkdirSync(directory, { recursive: true })
    writeFileSync(
      join(directory, 'cordis.patch.yml'),
      'config:\n  baseURL: !!js process.env.DEEPSEEK_SEARCH_BASE_URL\n',
    )

    expect(collectConfigSourceOwnershipViolations(root)).toEqual([
      'packages/subagent/subagent-claude-code/cordis.patch.yml:2: inlines a credential or endpoint from the environment.'
      + ' The adapter resolves apiKeyEnv through ctx.credentials and the endpoint through the'
      + ' environment snapshot; inlining here bypasses both ladders.',
    ])
  })
})
