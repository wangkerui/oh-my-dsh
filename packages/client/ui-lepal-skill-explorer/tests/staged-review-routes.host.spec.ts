/** Staged create and edit routes review retained bytes before writing or enabling skills. */
import type { IncomingMessage } from 'node:http'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Context } from '@deepseek-ai/cordis'
import LlmRuntime, { LlmAdapter } from '@deepseek-ai/dsh-llm'
import type { GenerateOptions, LlmResolvedModelInfo, StreamChunk } from '@deepseek-ai/dsh-llm'
import SkillRegistry from '@deepseek-ai/dsh-skill'
import { afterEach, beforeEach, expect, it } from 'vitest'
import * as SkillExplorer from '../src/index.ts'
import { parseSkillSource } from '../src/files.ts'

interface CapturedRoute {
  path: string
  handler(req: IncomingMessage, res: TestResponse): void | Promise<void>
}

interface TestResponse {
  writeHead(value: number): TestResponse
  end(value?: string): TestResponse
}

class ReviewAdapter extends LlmAdapter {
  readonly requests: GenerateOptions[] = []

  override resolveModel(provider: string, model: string): Promise<LlmResolvedModelInfo> {
    return Promise.resolve({ provider, id: model, name: model })
  }

  override async * stream(options: GenerateOptions): AsyncIterable<StreamChunk> {
    this.requests.push(options)
    yield { type: 'block-start', index: 0, blockType: 'text' }
    yield { type: 'text-delta', index: 0, text: modelResponse }
    yield { type: 'finish', reason: { kind: 'stop' } }
  }
}

let cwd = ''
let previous = ''
let previousHome: string | undefined
let previousAgentsHome: string | undefined
let ctx: Context
let routes: CapturedRoute[]
let adapter: ReviewAdapter
let modelResponse = ''

function reviewResponse(verdict: 'allow' | 'allow-with-warnings' | 'block'): string {
  return JSON.stringify({
    verdict,
    summary: verdict === 'block' ? 'Unsafe instructions found.' : 'No material findings.',
    findings: [],
    residualRisk: '',
    category: 'data',
  })
}

function response(): { res: TestResponse; body(): string; status(): number } {
  let body = ''
  let status = 0
  const res: TestResponse = {
    writeHead(value: number) { status = value; return res },
    end(value?: string) { body = value ?? ''; return res },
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

async function call(path: string, method = 'POST', body?: unknown): Promise<{ status: number; body: Record<string, unknown> }> {
  const route = routes.find(item => item.path === path.split('?')[0])
  if (route === undefined) throw new Error(`route missing: ${path}`)
  const result = response()
  await route.handler(request(path, method, body), result.res)
  return { status: result.status(), body: JSON.parse(result.body()) as Record<string, unknown> }
}

async function waitForReview(id: string, status: 'completed' | 'failed'): Promise<Record<string, unknown>> {
  let snapshot: Record<string, unknown> = {}
  await expect.poll(async () => {
    snapshot = (await call(`/api/lepal-skill-explorer/import/review/status?id=${encodeURIComponent(id)}`, 'GET')).body
    return snapshot.status
  }).toBe(status)
  return snapshot
}

function userText(options: GenerateOptions | undefined): string {
  return options?.messages
    .flatMap(message => message.content)
    .flatMap(block => block.type === 'text' ? [block.text] : [])
    .join('\n') ?? ''
}

async function listSkill(name: string): Promise<{
  name: string
  modelInvocable: boolean
  review?: { status: string }
} | undefined> {
  const listed = await call(`/api/lepal-skill-explorer/list?cwd=${encodeURIComponent(cwd)}`, 'GET')
  const groups = listed.body.groups as Array<{ skills: Array<{ name: string; modelInvocable: boolean; review?: { status: string } }> }>
  return groups.flatMap(group => group.skills).find(skill => skill.name === name)
}

async function seedSkill(name: string): Promise<string> {
  const directory = join(cwd, '.dsh', 'skills', name)
  await mkdir(directory, { recursive: true })
  const path = join(directory, 'SKILL.md')
  await writeFile(path, `---\nname: ${name}\ndescription: Original\ncustomField: keep\ncategory: office\n---\n\n# Original\n`)
  await writeFile(join(directory, 'helper.txt'), 'helper payload')
  return path
}

beforeEach(async () => {
  previous = process.cwd()
  previousHome = process.env.DSH_HOME
  previousAgentsHome = process.env.DSH_AGENTS_HOME
  cwd = await mkdtemp(join(tmpdir(), 'lepal-staged-review-'))
  process.chdir(cwd)
  process.env.DSH_HOME = join(cwd, 'home')
  process.env.DSH_AGENTS_HOME = join(cwd, 'agents-home')
  modelResponse = reviewResponse('allow')
  ctx = new Context()
  await ctx.plugin(SkillRegistry)
  await ctx.plugin(LlmRuntime)
  adapter = new ReviewAdapter()
  ctx.llm.registerAdapter(['staged-review'], adapter)
  routes = []
  ctx.provide('webServer', {
    register: (route: CapturedRoute) => { routes.push(route); return () => {} },
  } as never)
  ctx.provide('connection', { admit: () => ({ peer: {} }) } as never)
  ctx.provide('connection.authentication', {} as never)
  ctx.provide('workspaceRegistry', { list: () => [{ id: 'workspace', title: 'Workspace', path: cwd }] } as never)
  await ctx.plugin(SkillExplorer, {
    reviewTimeoutMs: 2_000,
    reviewTtlMs: 10_000,
    maxCandidates: 20,
    maxReviewFiles: 80,
    maxReviewBytes: 65_536,
    maxFileBytes: 16_384,
    maxOutputTokens: 1_024,
    createTimeoutMs: 2_000,
    createTtlMs: 10_000,
    createMaxInputBytes: 32_768,
    createMaxOutputTokens: 1_024,
    createMaxContentBytes: 65_536,
    provider: 'staged-review',
    model: 'review-model',
  })
})

afterEach(async () => {
  await ctx.fiber.dispose()
  process.chdir(previous)
  if (previousHome === undefined) delete process.env.DSH_HOME
  else process.env.DSH_HOME = previousHome
  if (previousAgentsHome === undefined) delete process.env.DSH_AGENTS_HOME
  else process.env.DSH_AGENTS_HOME = previousAgentsHome
  await rm(cwd, { recursive: true, force: true })
})

it('reviews a create source before saving and commits the retained bytes', async () => {
  const path = join(cwd, '.dsh', 'skills', 'created-skill', 'SKILL.md')
  const started = await call('/api/lepal-skill-explorer/create/review/start', 'POST', {
    name: 'created-skill',
    description: 'Created description',
    content: '# Reviewed create content\n',
    category: 'development',
  })
  expect(started.status).toBe(200)
  const id = String(started.body.id)
  await waitForReview(id, 'completed')
  expect(userText(adapter.requests[0])).toContain('# Reviewed create content')
  await expect(readFile(path, 'utf8')).rejects.toMatchObject({ code: 'ENOENT' })

  const committed = await call('/api/lepal-skill-explorer/import/review/commit', 'POST', {
    id,
    root: 'project',
    cwd,
    categories: { 'created-skill': 'data' },
    content: '# Browser replacement must not be written\n',
  })
  expect(committed).toMatchObject({ status: 200, body: { ok: true, imported: 1 } })
  const source = await readFile(path, 'utf8')
  expect(source).toContain('# Reviewed create content')
  expect(source).not.toContain('Browser replacement')
  expect(parseSkillSource(source).frontmatter.category).toBe('data')
  expect(source).not.toContain('disable-model-invocation: true')
  expect(await listSkill('created-skill')).toMatchObject({ modelInvocable: true, review: { status: 'approved' } })
})

it('creates a skipped review disabled while retaining the requested category', async () => {
  const result = await call('/api/lepal-skill-explorer/create/review/skip', 'POST', {
    root: 'project',
    cwd,
    name: 'skipped-create',
    description: 'Skipped create',
    content: '# Skipped create\n',
    category: 'custom-category',
  })
  expect(result).toMatchObject({ status: 200, body: { ok: true, imported: 1 } })
  const path = join(cwd, '.dsh', 'skills', 'skipped-create', 'SKILL.md')
  const source = await readFile(path, 'utf8')
  expect(parseSkillSource(source).frontmatter.category).toBe('custom-category')
  expect(source).toContain('disable-model-invocation: true')
  expect(await listSkill('skipped-create')).toMatchObject({ modelInvocable: false, review: { status: 'skipped' } })
  expect((await call('/api/lepal-skill-explorer/set-enabled', 'POST', {
    name: 'skipped-create', path, cwd, enabled: true,
  })).status).toBe(400)
})

it('reviews modified instructions with existing resources and enables a disabled skill on approval', async () => {
  const path = await seedSkill('editable-skill')
  const original = await readFile(path, 'utf8')
  await writeFile(path, original.replace('category: office', 'category: office\ndisable-model-invocation: true'))
  const started = await call('/api/lepal-skill-explorer/update/review/start', 'POST', {
    name: 'editable-skill',
    path,
    cwd,
    description: 'Updated description',
    content: '# Reviewed update content\n',
  })
  expect(started.status).toBe(200)
  const id = String(started.body.id)
  await waitForReview(id, 'completed')
  const reviewedInput = userText(adapter.requests[0])
  expect(reviewedInput).toContain('# Reviewed update content')
  expect(reviewedInput).not.toContain('helper payload')
  expect(reviewedInput).toContain('customField: keep')
  expect(await readFile(path, 'utf8')).toContain('# Original')

  const committed = await call('/api/lepal-skill-explorer/update/review/commit', 'POST', {
    id,
    name: 'editable-skill',
    path,
    cwd,
    categories: { 'editable-skill': 'data' },
    content: '# Browser replacement must not be written\n',
  })
  expect(committed).toMatchObject({ status: 200, body: { ok: true, approved: true } })
  const source = parseSkillSource(await readFile(path, 'utf8'))
  expect(source.frontmatter).toMatchObject({ description: 'Updated description', customField: 'keep', category: 'data' })
  expect(source.body).toContain('# Reviewed update content')
  expect(source.body).not.toContain('Browser replacement')
  expect(source.frontmatter['disable-model-invocation']).toBeUndefined()
  expect(await readFile(join(cwd, '.dsh', 'skills', 'editable-skill', 'helper.txt'), 'utf8')).toBe('helper payload')
  expect(await listSkill('editable-skill')).toMatchObject({ modelInvocable: true, review: { status: 'approved' } })
})

it('enables a disabled import after an allow-with-warnings review', async () => {
  modelResponse = reviewResponse('allow-with-warnings')
  const source = '---\nname: warning-import\ndescription: Warning import\ndisable-model-invocation: true\n---\n\n# Warning import\n'
  const started = await call('/api/lepal-skill-explorer/import/review/start', 'POST', {
    files: { 'warning-import/SKILL.md': Buffer.from(source).toString('base64') },
  })
  const id = String(started.body.id)
  await waitForReview(id, 'completed')
  const committed = await call('/api/lepal-skill-explorer/import/review/commit', 'POST', {
    id, root: 'project', cwd,
  })
  expect(committed).toMatchObject({ status: 200, body: { ok: true, imported: 1 } })
  const path = join(cwd, '.dsh', 'skills', 'warning-import', 'SKILL.md')
  expect(await readFile(path, 'utf8')).not.toContain('disable-model-invocation: true')
  expect(await listSkill('warning-import')).toMatchObject({ modelInvocable: true, review: { status: 'approved' } })
})

it('commits a blocked edit disabled and rejects subsequent enablement', async () => {
  const path = await seedSkill('blocked-edit')
  modelResponse = reviewResponse('block')
  const started = await call('/api/lepal-skill-explorer/update/review/start', 'POST', {
    name: 'blocked-edit', path, cwd, description: 'Blocked update', content: '# Blocked update\n',
  })
  const id = String(started.body.id)
  await waitForReview(id, 'completed')
  const committed = await call('/api/lepal-skill-explorer/update/review/commit', 'POST', {
    id, name: 'blocked-edit', path, cwd,
  })
  expect(committed).toMatchObject({ status: 200, body: { ok: true, approved: false } })
  expect(await readFile(path, 'utf8')).toContain('disable-model-invocation: true')
  expect(await listSkill('blocked-edit')).toMatchObject({ modelInvocable: false, review: { status: 'rejected' } })
  expect((await call('/api/lepal-skill-explorer/set-enabled', 'POST', {
    name: 'blocked-edit', path, cwd, enabled: true,
  })).status).toBe(400)
})

it('rejects an edit commit when a reviewed resource changes before saving', async () => {
  const path = await seedSkill('changed-resource')
  const started = await call('/api/lepal-skill-explorer/update/review/start', 'POST', {
    name: 'changed-resource', path, cwd, description: 'Changed resource', content: '# Changed resource\n',
  })
  const id = String(started.body.id)
  await waitForReview(id, 'completed')
  await writeFile(join(cwd, '.dsh', 'skills', 'changed-resource', 'helper.txt'), 'changed after review')

  const committed = await call('/api/lepal-skill-explorer/update/review/commit', 'POST', {
    id, name: 'changed-resource', path, cwd,
  })
  expect(committed.status).toBe(400)
  expect(String(committed.body.error)).toContain('resources changed')
  expect(await readFile(path, 'utf8')).toContain('# Original')
})

it('rejects an edit commit when the original instructions change after review', async () => {
  const path = await seedSkill('changed-instructions')
  const original = await readFile(path, 'utf8')
  const started = await call('/api/lepal-skill-explorer/update/review/start', 'POST', {
    name: 'changed-instructions', path, cwd, description: 'Changed instructions', content: '# Changed instructions\n',
  })
  const id = String(started.body.id)
  await waitForReview(id, 'completed')
  await writeFile(path, original.replace('# Original', '# External instruction edit'))

  const committed = await call('/api/lepal-skill-explorer/update/review/commit', 'POST', {
    id, name: 'changed-instructions', path, cwd,
  })
  expect(committed).toMatchObject({
    status: 400,
    body: { error: 'skill instructions changed; review the update again' },
  })
  expect(await readFile(path, 'utf8')).toContain('# External instruction edit')

  await writeFile(path, original)
  expect((await call('/api/lepal-skill-explorer/update/review/commit', 'POST', {
    id, name: 'changed-instructions', path, cwd,
  }))).toMatchObject({ status: 200, body: { ok: true, approved: true } })
})

it('commits a failed edit review with an error record and disabled state', async () => {
  const path = await seedSkill('failed-edit')
  modelResponse = 'not json'
  const started = await call('/api/lepal-skill-explorer/update/review/start', 'POST', {
    name: 'failed-edit', path, cwd, description: 'Failed update', content: '# Failed update\n',
  })
  const id = String(started.body.id)
  await waitForReview(id, 'failed')
  const committed = await call('/api/lepal-skill-explorer/update/review/commit', 'POST', {
    id, name: 'failed-edit', path, cwd,
  })
  expect(committed).toMatchObject({ status: 200, body: { ok: true, approved: false } })
  expect(String(committed.body.reviewError)).toContain('no JSON object')
  expect(await readFile(path, 'utf8')).toContain('disable-model-invocation: true')
  expect(await listSkill('failed-edit')).toMatchObject({ modelInvocable: false, review: { status: 'error' } })
})

it('updates through the explicit review skip and records a disabled skipped state', async () => {
  const path = await seedSkill('skipped-edit')
  const result = await call('/api/lepal-skill-explorer/update/review/skip', 'POST', {
    name: 'skipped-edit', path, cwd, description: 'Skipped update', content: '# Skipped update\n',
  })
  expect(result).toMatchObject({ status: 200, body: { ok: true, approved: false } })
  const source = await readFile(path, 'utf8')
  expect(source).toContain('# Skipped update')
  expect(source).toContain('disable-model-invocation: true')
  expect(await listSkill('skipped-edit')).toMatchObject({ modelInvocable: false, review: { status: 'skipped' } })
})
