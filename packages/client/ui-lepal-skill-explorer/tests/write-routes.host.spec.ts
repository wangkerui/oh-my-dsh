/** Write routes enforce admitted requests, fresh scan paths, and non-destructive imports. */
import type { IncomingMessage } from 'node:http'
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Context } from '@deepseek-ai/cordis'
import SkillRegistry from '@deepseek-ai/dsh-skill'
import { unzipSync, zipSync } from 'fflate'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import * as SkillExplorer from '../src/index.ts'
import { parseSkillSource, importSkills, readImportSource } from '../src/files.ts'
import { digestSkillAt, SkillReviewStates } from '../src/reviews.ts'

interface CapturedRoute {
  path: string
  handler(req: IncomingMessage, res: TestResponse): void | Promise<void>
}

interface TestResponse {
  writeHead(value: number): TestResponse
  end(value?: string | Uint8Array): TestResponse
}

let cwd = ''
let previous = ''
let previousHome: string | undefined
let ctx: Context
let routes: CapturedRoute[]

function response(): { res: TestResponse; body(): string; status(): number } {
  let body = ''
  let status = 0
  const res: TestResponse = {
    writeHead(value: number) { status = value; return res },
    end(value?: string | Uint8Array) {
      if (typeof value === 'string') body = value
      else if (value === undefined) body = ''
      else body = Buffer.from(value).toString()
      return res
    },
  }
  return { res, body: () => body, status: () => status }
}

function request(path: string, method: string, body?: unknown): IncomingMessage {
  const bytes = body === undefined ? undefined : Buffer.from(JSON.stringify(body))
  return {
    method,
    url: path,
    headers: {},
    async *[Symbol.asyncIterator]() { if (bytes !== undefined) yield bytes },
  } as IncomingMessage
}

async function setup(): Promise<void> {
  ctx = new Context()
  await ctx.plugin(SkillRegistry)
  routes = []
  ctx.provide('webServer', {
    register: (route: CapturedRoute) => { routes.push(route); return () => {} },
  } as never)
  ctx.provide('connection', { admit: () => ({ peer: {} }) } as never)
  ctx.provide('connection.authentication', {} as never)
  ctx.provide('workspaceRegistry', { list: () => [{ path: cwd }] } as never)
  await ctx.plugin(SkillExplorer)
}

async function call(path: string, method: string, body?: unknown): Promise<{ status: number; body: Record<string, unknown> }> {
  const route = routes.find(item => item.path === path.split('?')[0])
  if (route === undefined) throw new Error(`route missing: ${path}`)
  const result = response()
  await route.handler(request(path, method, body), result.res)
  return { status: result.status(), body: JSON.parse(result.body()) as Record<string, unknown> }
}

async function callBinary(path: string): Promise<{ status: number; body: Buffer }> {
  const route = routes.find(item => item.path === path.split('?')[0])
  if (route === undefined) throw new Error(`route missing: ${path}`)
  let body = Buffer.alloc(0)
  let status = 0
  const res: TestResponse = {
    writeHead(value: number) { status = value; return res },
    end(value?: string | Uint8Array) { body = Buffer.from(value ?? ''); return res },
  }
  await route.handler(request(path, 'GET'), res)
  return { status, body }
}

beforeEach(async () => {
  previous = process.cwd()
  previousHome = process.env.DSH_HOME
  cwd = await mkdtemp(join(tmpdir(), 'lepal-skill-routes-'))
  process.chdir(cwd)
  process.env.DSH_HOME = join(cwd, 'home')
  await setup()
})

afterEach(async () => {
  process.chdir(previous)
  if (previousHome === undefined) delete process.env.DSH_HOME
  else process.env.DSH_HOME = previousHome
  await rm(cwd, { recursive: true, force: true })
})

describe('LePal Skill Explorer write routes', () => {
  it('exports a bundled skill with its license and notice', async () => {
    const exported = await callBinary(`/api/lepal-skill-explorer/export?name=skill-creator&cwd=${encodeURIComponent(cwd)}`)
    expect(exported.status).toBe(200)
    const archive = unzipSync(new Uint8Array(exported.body))
    expect(archive['skill-creator/LICENSE.txt']).toBeDefined()
    expect(archive['skill-creator/NOTICE']).toBeDefined()
  })

  it('exports, reads, and digests a skill bundle with more than 300 files and 24 MB', async () => {
    const directory = join(cwd, '.dsh', 'skills', 'large-skill')
    await mkdir(join(directory, 'assets'), { recursive: true })
    await writeFile(join(directory, 'SKILL.md'), '---\nname: large-skill\ndescription: Large bundle\n---\n\n# Large\n')
    const files = Array.from({ length: 350 }, (_, index) => `file-${index}.txt`)
    await Promise.all(files.map(file => writeFile(join(directory, 'assets', file), 'x')))
    await writeFile(join(directory, 'assets', 'large.bin'), Buffer.alloc(25 * 1024 * 1024))

    const exported = await callBinary(`/api/lepal-skill-explorer/export?name=large-skill&cwd=${encodeURIComponent(cwd)}`)
    expect(exported.status).toBe(200)
    const archive = unzipSync(new Uint8Array(exported.body))
    expect(Object.keys(archive)).toHaveLength(352)
    expect(Object.keys(readImportSource({ archive: exported.body.toString('base64') }))).toHaveLength(352)
    await expect(digestSkillAt(join(directory, 'SKILL.md'))).resolves.toMatch(/^[0-9a-f]{64}$/)
  })

  it('creates, edits, toggles, and trashes a project skill', async () => {
    const created = await call('/api/lepal-skill-explorer/create', 'POST', {
      root: 'project', name: 'demo-skill', description: 'First', content: '# Demo\n', category: '团队工具',
    })
    expect(created.status).toBe(200)
    const path = String(created.body.path)
    expect(await readFile(path, 'utf8')).toContain('name: demo-skill')
    expect(parseSkillSource(await readFile(path, 'utf8')).frontmatter.category).toBe('团队工具')
    const read = await call('/api/lepal-skill-explorer/read?name=demo-skill&cwd=' + encodeURIComponent(cwd), 'GET')
    expect(String(read.body.content)).not.toContain('name: demo-skill')
    expect(String(read.body.content)).toContain('# Demo')
    await writeFile(join(cwd, '.dsh', 'skills', 'demo-skill', 'helper.txt'), 'helper')
    const exported = await callBinary(`/api/lepal-skill-explorer/export?name=demo-skill&cwd=${encodeURIComponent(cwd)}`)
    expect(exported.status).toBe(200)
    const archive = unzipSync(new Uint8Array(exported.body))
    expect(new TextDecoder().decode(archive['demo-skill/SKILL.md'])).toContain('# Demo')
    expect(new TextDecoder().decode(archive['demo-skill/helper.txt'])).toBe('helper')

    expect((await call('/api/lepal-skill-explorer/update', 'POST', {
      name: 'demo-skill', path, description: 'Second', content: '# Updated\n',
    })).status).toBe(200)
    expect(await readFile(path, 'utf8')).toContain('description: Second')

    expect((await call('/api/lepal-skill-explorer/set-enabled', 'POST', {
      name: 'demo-skill', path, cwd, enabled: false,
    })).status).toBe(200)
    expect(await readFile(path, 'utf8')).toContain('disable-model-invocation: true')
    const listed = await call(`/api/lepal-skill-explorer/list?cwd=${encodeURIComponent(cwd)}`, 'GET')
    const row = (listed.body.groups as Array<{ skills: Array<{ name: string; modelInvocable: boolean; writable: boolean }> }>)
      .flatMap(group => group.skills).find(skill => skill.name === 'demo-skill')
    expect(row).toMatchObject({ modelInvocable: false, writable: true })

    const deleted = await call('/api/lepal-skill-explorer/delete', 'POST', { name: 'demo-skill', path })
    expect(deleted.status).toBe(200)
    expect(await readdir(join(cwd, '.dsh', 'skills', '.trash'))).toHaveLength(1)
    const afterDelete = (await call('/api/lepal-skill-explorer/list', 'GET')).body
    expect(Array.isArray(afterDelete.groups)).toBe(true)
  })

  it('rejects a path that no fresh scan resolves', async () => {
    const result = await call('/api/lepal-skill-explorer/update', 'POST', {
      name: 'missing', path: join(cwd, '.dsh', 'skills', 'missing', 'SKILL.md'), description: 'x', content: '# x\n',
    })
    expect(result.status).toBe(400)
  })

  it('stores explicit categories in writable frontmatter and removes them on clear', async () => {
    const created = await call('/api/lepal-skill-explorer/create', 'POST', {
      root: 'project', name: 'topic-notes', description: 'Topics', content: '# Topics\n',
    })
    const path = String(created.body.path)
    expect((await call('/api/lepal-skill-explorer/set-category', 'POST', {
      name: 'topic-notes', category: '客户洞察', cwd,
    })).status).toBe(200)
    expect(parseSkillSource(await readFile(path, 'utf8')).frontmatter.category).toBe('客户洞察')
    let listed = (await call(`/api/lepal-skill-explorer/list?cwd=${encodeURIComponent(cwd)}`, 'GET')).body
    let groups = listed.groups as Array<{ key: string; skills: Array<{ name: string; category: string; categorySource: string }> }>
    expect(groups.find(group => group.key === '客户洞察')?.skills).toContainEqual(
      expect.objectContaining({ name: 'topic-notes', category: '客户洞察', categorySource: 'explicit' }),
    )
    expect((await call('/api/lepal-skill-explorer/set-category', 'POST', {
      name: 'topic-notes', category: null, cwd,
    })).status).toBe(200)
    expect(await readFile(path, 'utf8')).not.toContain('category:')
    listed = (await call(`/api/lepal-skill-explorer/list?cwd=${encodeURIComponent(cwd)}`, 'GET')).body
    groups = listed.groups as typeof groups
    expect(groups.find(group => group.key === 'unclassified')?.skills).toContainEqual(
      expect.objectContaining({ name: 'topic-notes', category: 'unclassified', categorySource: 'unclassified' }),
    )
  })

  it('leaves names unclassified and stores read-only choices without editing the source', async () => {
    const source = join(cwd, '.dsh', 'skills', 'skill-helper', 'SKILL.md')
    await call('/api/lepal-skill-explorer/create', 'POST', {
      root: 'project', name: 'skill-helper', description: 'Helper', content: '# Helper\n',
    })
    const listed = (await call(`/api/lepal-skill-explorer/list?cwd=${encodeURIComponent(cwd)}`, 'GET')).body
    const unclassified = (listed.groups as Array<{ key: string; skills: Array<{ name: string; categorySource: string }> }>)
      .find(group => group.key === 'unclassified')
    expect(unclassified?.skills).toContainEqual(expect.objectContaining({ name: 'skill-helper', categorySource: 'unclassified' }))
    expect((await call('/api/lepal-skill-explorer/set-category', 'POST', {
      name: 'skill-helper', category: '团队工具', cwd,
    })).status).toBe(200)
    expect(parseSkillSource(await readFile(source, 'utf8')).frontmatter.category).toBe('团队工具')

    const bundled = (await call(`/api/lepal-skill-explorer/list?cwd=${encodeURIComponent(cwd)}`, 'GET')).body
    const creator = (bundled.groups as Array<{ skills: Array<{ name: string; path?: string }> }>)
      .flatMap(group => group.skills).find(skill => skill.name === 'skill-creator')
    expect(creator?.path).toBeDefined()
    const bundledSource = await readFile(String(creator?.path), 'utf8')
    expect((await call('/api/lepal-skill-explorer/set-category', 'POST', {
      name: 'skill-creator', category: '办公工具',
    })).status).toBe(200)
    expect(await readFile(String(creator?.path), 'utf8')).toBe(bundledSource)
    const after = (await call('/api/lepal-skill-explorer/list?cwd=' + encodeURIComponent(cwd), 'GET')).body
    expect((after.groups as Array<{ key: string; skills: Array<{ name: string }> }>)
      .find(group => group.key === '办公工具')?.skills.map(skill => skill.name)).toContain('skill-creator')

    expect((await call('/api/lepal-skill-explorer/set-category', 'POST', {
      name: 'skill-creator', category: null,
    })).status).toBe(200)
    const restored = (await call('/api/lepal-skill-explorer/list?cwd=' + encodeURIComponent(cwd), 'GET')).body
    expect((restored.groups as Array<{ key: string; skills: Array<{ name: string }> }>)
      .find(group => group.key === 'unclassified')?.skills.map(skill => skill.name)).toContain('skill-creator')
    expect(parseSkillSource(await readFile(source, 'utf8')).frontmatter.category).toBe('团队工具')
  })

  it('rejects a zip entry that escapes the target root', async () => {
    const archive = Buffer.from(zipSync({ '../escape/SKILL.md': new TextEncoder().encode('---\nname: escape\ndescription: x\n---\n') })).toString('base64')
    await expect(importSkills({ root: 'project', cwd, archive })).rejects.toThrow('archive contains an unsafe path')
  })

  it('imports a zip with explicit directory entries once and reports a duplicate on the second attempt', async () => {
    const source = '---\nname: imported-skill\ndescription: Imported\n---\n\n# Imported\n'
    const archive = Buffer.from(zipSync({
      'imported-skill/SKILL.md': new TextEncoder().encode(source),
      'imported-skill/scripts/': new Uint8Array(),
      'imported-skill/scripts/helper.py': new TextEncoder().encode('print("imported")\n'),
    })).toString('base64')
    await expect(importSkills({ root: 'project', cwd, archive })).resolves.toMatchObject({ imported: 1, skipped: 0 })
    await expect(importSkills({ root: 'project', cwd, archive })).resolves.toMatchObject({ imported: 0, skipped: 1 })
    expect(await readFile(join(cwd, '.dsh', 'skills', 'imported-skill', 'SKILL.md'), 'utf8')).toContain('# Imported')
    expect(await readFile(join(cwd, '.dsh', 'skills', 'imported-skill', 'scripts', 'helper.py'), 'utf8')).toBe('print("imported")\n')
  })

  it('imports skipped reviews disabled and requires a passing review before enabling', async () => {
    const source = '---\nname: gated-skill\ndescription: Gated\n---\n\n# Gated\n'
    const archive = Buffer.from(zipSync({
      'gated-skill/SKILL.md': new TextEncoder().encode(source),
    })).toString('base64')
    const imported = await call('/api/lepal-skill-explorer/import/review/skip', 'POST', { root: 'project', cwd, archive })
    expect(imported.status).toBe(200)
    expect(imported.body).toMatchObject({ imported: 1, skipped: 0 })
    const path = join(cwd, '.dsh', 'skills', 'gated-skill', 'SKILL.md')
    expect(await readFile(path, 'utf8')).toContain('disable-model-invocation: true')

    const listed = (await call(`/api/lepal-skill-explorer/list?cwd=${encodeURIComponent(cwd)}`, 'GET')).body
    const row = (listed.groups as Array<{ skills: Array<{ name: string; modelInvocable: boolean; review?: { status: string } }> }>)
      .flatMap(group => group.skills).find(skill => skill.name === 'gated-skill')
    expect(row).toMatchObject({ modelInvocable: false, review: { status: 'skipped' } })

    const denied = await call('/api/lepal-skill-explorer/set-enabled', 'POST', {
      name: 'gated-skill', path, cwd, enabled: true,
    })
    expect(denied.status).toBe(400)
    expect(String(denied.body.error)).toContain('AI review must pass')

    const states = new SkillReviewStates()
    await states.set(path, {
      status: 'approved',
      digest: await digestSkillAt(path),
      reviewedAt: new Date().toISOString(),
      verdict: 'allow',
      summary: 'No findings.',
    })
    expect((await call('/api/lepal-skill-explorer/set-enabled', 'POST', {
      name: 'gated-skill', path, cwd, enabled: true,
    })).status).toBe(200)
    expect(await readFile(path, 'utf8')).not.toContain('disable-model-invocation: true')

    expect((await call('/api/lepal-skill-explorer/update', 'POST', {
      name: 'gated-skill', path, description: 'Changed', content: '# Changed\n',
    })).status).toBe(200)
    expect(await readFile(path, 'utf8')).toContain('disable-model-invocation: true')
    const changed = await call('/api/lepal-skill-explorer/set-enabled', 'POST', {
      name: 'gated-skill', path, cwd, enabled: true,
    })
    expect(changed.status).toBe(400)
    expect(String(changed.body.error)).toContain('AI review must pass')
  })
})
