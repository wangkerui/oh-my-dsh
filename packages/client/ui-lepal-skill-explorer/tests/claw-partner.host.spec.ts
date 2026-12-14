/** ClawPartner imports rescan a fixed source and preserve bundles without overwriting targets. */
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { importClawPartnerSkill, listClawPartnerSkills } from '../src/claw-partner.ts'

let root = ''
let source = ''
let workspace = ''

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'lepal-clawpartner-'))
  source = join(root, 'source')
  workspace = join(root, 'workspace')
  await mkdir(join(source, 'alpha'), { recursive: true })
  await mkdir(join(source, 'broken'), { recursive: true })
  await mkdir(workspace, { recursive: true })
  await writeFile(join(source, 'alpha', 'SKILL.md'), '---\nname: alpha-skill\ndescription: Alpha\n---\n\n# Alpha\n')
  await mkdir(join(source, 'alpha', 'scripts'))
  await writeFile(join(source, 'alpha', 'scripts', 'helper.txt'), 'helper\n')
  await writeFile(join(source, 'flat.md'), '---\nname: flat-skill\ndescription: Flat\n---\n\n# Flat\n')
  await writeFile(join(source, 'broken', 'SKILL.md'), 'not frontmatter\n')
})

afterEach(async () => { await rm(root, { recursive: true, force: true }) })

describe('ClawPartner skill imports', () => {
  it('lists sorted directory and flat-file skills while skipping invalid entries and missing roots', async () => {
    const listed = await listClawPartnerSkills(source)
    expect(listed.root).toBe(source)
    expect(listed.skills.map(skill => skill.name)).toEqual(['alpha-skill', 'flat-skill'])
    expect(listed.skills.every(skill => skill.source === 'clawpartner' && !skill.writable)).toBe(true)
    await expect(listClawPartnerSkills(join(root, 'missing'))).resolves.toEqual({ root: join(root, 'missing'), skills: [] })
  })

  it('imports resources and flat files once, reports duplicates, and rejects stale candidate paths', async () => {
    const { skills } = await listClawPartnerSkills(source)
    const alpha = skills.find(skill => skill.name === 'alpha-skill')!
    const flat = skills.find(skill => skill.name === 'flat-skill')!
    const input = { sourceRoot: source, root: 'project' as const, cwd: workspace }

    await expect(importClawPartnerSkill({ ...input, name: alpha.name, path: alpha.path! })).resolves
      .toMatchObject({ imported: 1, skipped: 0 })
    expect(await readFile(join(workspace, '.dsh', 'skills', 'alpha-skill', 'scripts', 'helper.txt'), 'utf8')).toBe('helper\n')
    expect(await readFile(join(source, 'alpha', 'SKILL.md'), 'utf8')).toContain('# Alpha')

    await expect(importClawPartnerSkill({ ...input, name: flat.name, path: flat.path! })).resolves
      .toMatchObject({ imported: 1, skipped: 0 })
    expect(await readFile(join(workspace, '.dsh', 'skills', 'flat-skill', 'SKILL.md'), 'utf8')).toContain('# Flat')

    await expect(importClawPartnerSkill({ ...input, name: alpha.name, path: alpha.path! })).resolves
      .toMatchObject({ imported: 0, skipped: 1, outcomes: [{ name: 'alpha-skill', status: 'skipped', reason: 'exists' }] })
    await expect(importClawPartnerSkill({ ...input, name: alpha.name, path: join(source, 'stale', 'SKILL.md') }))
      .rejects.toThrow('ClawPartner skill is no longer current')
  })
})
