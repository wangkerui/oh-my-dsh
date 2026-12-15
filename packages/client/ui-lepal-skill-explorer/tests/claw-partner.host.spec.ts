/** ClawPartner imports rescan a fixed source and preserve bundles without overwriting targets. */
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  clawPartnerSourceForSelection,
  listClawPartnerSkills,
  readClawPartnerSkill,
} from '../src/claw-partner.ts'
import { importSkills, readImportSource } from '../src/files.ts'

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

  it('previews instructions and bundle files after revalidating the candidate', async () => {
    const { skills } = await listClawPartnerSkills(source)
    const alpha = skills.find(skill => skill.name === 'alpha-skill')!
    const flat = skills.find(skill => skill.name === 'flat-skill')!
    const preview = await readClawPartnerSkill({ sourceRoot: source, name: alpha.name, path: alpha.path! })
    expect(preview).toMatchObject({ name: 'alpha-skill', truncated: false })
    expect(preview.content).toContain('# Alpha')
    expect(preview.files).toEqual([
      { path: 'SKILL.md', size: Buffer.byteLength(await readFile(alpha.path!, 'utf8')) },
      { path: 'scripts/helper.txt', size: Buffer.byteLength('helper\n') },
    ])
    const flatPreview = await readClawPartnerSkill({ sourceRoot: source, name: flat.name, path: flat.path! })
    expect(flatPreview.files).toEqual([{ path: 'flat.md', size: Buffer.byteLength(await readFile(flat.path!, 'utf8')) }])
    expect(flatPreview.content).toContain('# Flat')
    await expect(readClawPartnerSkill({ sourceRoot: source, name: alpha.name, path: join(source, 'stale', 'SKILL.md') }))
      .rejects.toThrow('ClawPartner skill is no longer current')
  })

  it('bounds the preview file list', async () => {
    await mkdir(join(source, 'alpha', 'extra'))
    await Promise.all(Array.from({ length: 201 }, (_, index) =>
      writeFile(join(source, 'alpha', 'extra', `file-${String(index).padStart(3, '0')}.txt`), 'x')))
    const alpha = (await listClawPartnerSkills(source)).skills.find(skill => skill.name === 'alpha-skill')!
    const preview = await readClawPartnerSkill({ sourceRoot: source, name: alpha.name, path: alpha.path! })
    expect(preview.truncated).toBe(true)
    expect(preview.files).toHaveLength(200)
    expect(preview.files[0]?.path).toBe('SKILL.md')
  })

  it('builds one source for the selected batch and rejects stale or duplicated selections', async () => {
    const { skills } = await listClawPartnerSkills(source)
    const alpha = skills.find(skill => skill.name === 'alpha-skill')!
    const flat = skills.find(skill => skill.name === 'flat-skill')!
    const batch = await clawPartnerSourceForSelection({
      sourceRoot: source,
      selections: [
        { name: alpha.name, path: alpha.path! },
        { name: flat.name, path: flat.path! },
      ],
    })
    const files = readImportSource(batch)
    expect(Object.keys(files).sort()).toEqual([
      'alpha-skill/SKILL.md',
      'alpha-skill/scripts/helper.txt',
      'flat-skill/SKILL.md',
    ])
    await expect(clawPartnerSourceForSelection({
      sourceRoot: source,
      selections: [
        { name: alpha.name, path: alpha.path! },
        { name: alpha.name, path: alpha.path! },
      ],
    })).rejects.toThrow('duplicate ClawPartner selection')
    await expect(clawPartnerSourceForSelection({
      sourceRoot: source,
      selections: [{ name: alpha.name, path: join(source, 'stale', 'SKILL.md') }],
    })).rejects.toThrow('ClawPartner skill is no longer current')
  })

  it('imports selected resources and flat files once and reports duplicate targets', async () => {
    const { skills } = await listClawPartnerSkills(source)
    const alpha = skills.find(skill => skill.name === 'alpha-skill')!
    const flat = skills.find(skill => skill.name === 'flat-skill')!
    const input = { root: 'project' as const, cwd: workspace }
    const alphaSource = await clawPartnerSourceForSelection({
      sourceRoot: source,
      selections: [{ name: alpha.name, path: alpha.path! }],
    })
    const flatSource = await clawPartnerSourceForSelection({
      sourceRoot: source,
      selections: [{ name: flat.name, path: flat.path! }],
    })

    await expect(importSkills({ ...input, ...alphaSource })).resolves
      .toMatchObject({ imported: 1, skipped: 0 })
    expect(await readFile(join(workspace, '.dsh', 'skills', 'alpha-skill', 'scripts', 'helper.txt'), 'utf8')).toBe('helper\n')
    expect(await readFile(join(source, 'alpha', 'SKILL.md'), 'utf8')).toContain('# Alpha')

    await expect(importSkills({ ...input, ...flatSource })).resolves
      .toMatchObject({ imported: 1, skipped: 0 })
    expect(await readFile(join(workspace, '.dsh', 'skills', 'flat-skill', 'SKILL.md'), 'utf8')).toContain('# Flat')

    await expect(importSkills({ ...input, ...alphaSource })).resolves
      .toMatchObject({ imported: 0, skipped: 1, outcomes: [{ name: 'alpha-skill', status: 'skipped', reason: 'exists' }] })
  })
})
