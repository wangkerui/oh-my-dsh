/** Write routes enforce admitted requests, fresh scan paths, and non-destructive imports. */
import type { IncomingMessage, ServerResponse } from 'node:http'
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Context } from '@deepseek-ai/cordis'
import SkillRegistry from '@deepseek-ai/dsh-skill'
import { unzipSync, zipSync } from 'fflate'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import * as SkillExplorer from '../src/index.ts'

interface CapturedRoute {
  path: string
  handler(req: IncomingMessage, res: ServerResponse): void | Promise<void>
}

let cwd = ''
let previous = ''
let ctx: Context
let routes: CapturedRoute[]

function response(): { res: ServerResponse; body(): string; status(): number } {
  let body = ''
  let status = 0
  const res = {
    writeHead(value: number) { status = value; return res },
    end(value?: string) { body = value ?? ''; return res },
  } as unknown as ServerResponse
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
  const res = {
    writeHead(value: number) { status = value; return res },
    end(value?: string | Uint8Array) { body = Buffer.from(value ?? ''); return res },
  } as unknown as ServerResponse
  await route.handler(request(path, 'GET'), res)
  return { status, body }
}

beforeEach(async () => {
  previous = process.cwd()
  cwd = await mkdtemp(join(tmpdir(), 'lepal-skill-routes-'))
  process.chdir(cwd)
  await setup()
})

afterEach(async () => {
  process.chdir(previous)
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

  it('creates, edits, toggles, and trashes a project skill', async () => {
    const created = await call('/api/lepal-skill-explorer/create', 'POST', {
      root: 'project', name: 'demo-skill', description: 'First', content: '# Demo\n',
    })
    expect(created.status).toBe(200)
    const path = String(created.body.path)
    expect(await readFile(path, 'utf8')).toContain('name: demo-skill')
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
    expect((await call('/api/lepal-skill-explorer/list', 'GET')).body).toMatchObject({ groups: expect.any(Array) })
  })

  it('rejects a path that no fresh scan resolves', async () => {
    const result = await call('/api/lepal-skill-explorer/update', 'POST', {
      name: 'missing', path: join(cwd, '.dsh', 'skills', 'missing', 'SKILL.md'), description: 'x', content: '# x\n',
    })
    expect(result.status).toBe(400)
  })

  it('rejects a zip entry that escapes the target root', async () => {
    const archive = Buffer.from(zipSync({ '../escape/SKILL.md': new TextEncoder().encode('---\nname: escape\ndescription: x\n---\n') })).toString('base64')
    const result = await call('/api/lepal-skill-explorer/import', 'POST', { root: 'project', archive })
    expect(result.status).toBe(400)
  })

  it('imports a zip with explicit directory entries once and reports a duplicate on the second attempt', async () => {
    const source = '---\nname: imported-skill\ndescription: Imported\n---\n\n# Imported\n'
    const archive = Buffer.from(zipSync({
      'imported-skill/SKILL.md': new TextEncoder().encode(source),
      'imported-skill/scripts/': new Uint8Array(),
      'imported-skill/scripts/helper.py': new TextEncoder().encode('print("imported")\n'),
    })).toString('base64')
    expect((await call('/api/lepal-skill-explorer/import', 'POST', { root: 'project', archive })).body)
      .toMatchObject({ imported: 1, skipped: 0 })
    expect((await call('/api/lepal-skill-explorer/import', 'POST', { root: 'project', archive })).body)
      .toMatchObject({ imported: 0, skipped: 1 })
    expect(await readFile(join(cwd, '.dsh', 'skills', 'imported-skill', 'SKILL.md'), 'utf8')).toContain('# Imported')
    expect(await readFile(join(cwd, '.dsh', 'skills', 'imported-skill', 'scripts', 'helper.py'), 'utf8')).toBe('print("imported")\n')
  })
})
