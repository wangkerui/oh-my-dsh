/** AI-generated skills are written disabled, reviewed, and enabled only after approval. */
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

interface CapturedRoute {
  path: string
  handler(req: IncomingMessage, res: TestResponse): void | Promise<void>
}

interface TestResponse {
  writeHead(value: number): TestResponse
  end(value?: string): TestResponse
}

interface ListedSkill {
  readonly name: string
  readonly path?: string
  readonly writable: boolean
  readonly modelInvocable: boolean
  readonly category: string
  readonly review?: { readonly status: string }
}

class ReviewAdapter extends LlmAdapter {
  override resolveModel(provider: string, model: string): Promise<LlmResolvedModelInfo> {
    return Promise.resolve({ provider, id: model, name: model })
  }

  override async * stream(_options: GenerateOptions): AsyncIterable<StreamChunk> {
    yield { type: 'block-start', index: 0, blockType: 'text' }
    yield {
      type: 'text-delta', index: 0,
      text: JSON.stringify({
        verdict: 'allow',
        summary: 'No findings.',
        findings: [],
        residualRisk: '',
        category: 'data',
      }),
    }
    yield { type: 'finish', reason: { kind: 'stop' } }
  }
}

let cwd = ''
let previous = ''
let previousHome: string | undefined
let previousAgentsHome: string | undefined
let ctx: Context
let routes: CapturedRoute[]

function response(): { res: TestResponse; body(): string; status(): number } {
  let body = ''
  let status = 0
  const res: TestResponse = {
    writeHead(value: number) { status = value; return res },
    end(value?: string) { body = value ?? ''; return res },
  }
  return { res, body: () => body, status: () => status }
}

function request(path: string, method: string, body: unknown): IncomingMessage {
  const bytes = Buffer.from(JSON.stringify(body))
  return {
    method,
    url: path,
    headers: {},
    async *[Symbol.asyncIterator]() { yield bytes },
  } as IncomingMessage
}

async function call(path: string, body: unknown): Promise<{ status: number; body: Record<string, unknown> }> {
  const route = routes.find(item => item.path === path.split('?')[0])
  if (route === undefined) throw new Error(`route missing: ${path}`)
  const result = response()
  await route.handler(request(path, 'POST', body), result.res)
  return { status: result.status(), body: JSON.parse(result.body()) as Record<string, unknown> }
}

async function listSkills(): Promise<ListedSkill[]> {
  const route = routes.find(item => item.path.endsWith('/list'))
  if (route === undefined) throw new Error('list route missing')
  const result = response()
  await route.handler({
    method: 'GET', url: `/api/lepal-skill-explorer/list?cwd=${encodeURIComponent(cwd)}`, headers: {},
  } as IncomingMessage, result.res)
  const payload = JSON.parse(result.body()) as {
    groups: Array<{ skills: ListedSkill[] }>
  }
  return payload.groups.flatMap(group => group.skills)
}

beforeEach(async () => {
  previous = process.cwd()
  previousHome = process.env.DSH_HOME
  previousAgentsHome = process.env.DSH_AGENTS_HOME
  cwd = await mkdtemp(join(tmpdir(), 'lepal-create-ai-'))
  process.chdir(cwd)
  process.env.DSH_HOME = join(cwd, 'home')
  process.env.DSH_AGENTS_HOME = join(cwd, 'agents-home')
  ctx = new Context()
  await ctx.plugin(SkillRegistry)
  await ctx.plugin(LlmRuntime)
  ctx.llm.registerAdapter(['create-review'], new ReviewAdapter())
  routes = []
  ctx.provide('webServer', {
    register: (route: CapturedRoute) => { routes.push(route); return () => {} },
  } as never)
  ctx.provide('connection', { admit: () => ({ peer: {} }) } as never)
  ctx.provide('connection.authentication', {} as never)
  ctx.provide('workspaceRegistry', { list: () => [{ path: cwd }] } as never)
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
    provider: 'create-review',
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

it('creates, reviews, and enables a generated skill', async () => {
  const created = await call('/api/lepal-skill-explorer/create/ai', {
    root: 'project',
    cwd,
    name: 'ai-created',
    description: 'A generated skill',
    category: 'data',
    content: '# AI created\n',
  })
  expect(created).toMatchObject({ status: 200, body: { ok: true, approved: true } })
  const path = join(cwd, '.dsh', 'skills', 'ai-created', 'SKILL.md')
  const body = await readFile(path, 'utf8')
  expect(body).toContain('category: "data"')
  expect(body).not.toContain('disable-model-invocation: true')
  const listRoute = routes.find(route => route.path.endsWith('/list'))
  const listed = response()
  await listRoute!.handler({
    method: 'GET', url: `/api/lepal-skill-explorer/list?cwd=${encodeURIComponent(cwd)}`, headers: {},
  } as IncomingMessage, listed.res)
  const payload = JSON.parse(listed.body()) as {
    groups: Array<{ skills: Array<{ name: string; modelInvocable: boolean; review?: { status: string } }> }>
  }
  const row = payload.groups.flatMap(group => group.skills).find(skill => skill.name === 'ai-created')
  expect(row).toMatchObject({ modelInvocable: true, review: { status: 'approved' } })
})

it('reviews and classifies a shared .agents skill', async () => {
  const path = join(cwd, '.agents', 'skills', 'shared-skill', 'SKILL.md')
  await mkdir(join(cwd, '.agents', 'skills', 'shared-skill'), { recursive: true })
  await writeFile(path, '---\nname: shared-skill\ndescription: Shared skill\ndisable-model-invocation: true\n---\n\n# Shared\n')
  const row = (await listSkills()).find(skill => skill.name === 'shared-skill')
  expect(row).toMatchObject({ path, writable: true })

  const reviewed = await call('/api/lepal-skill-explorer/review-skill', { name: 'shared-skill', path, cwd })
  expect(reviewed).toMatchObject({ status: 200, body: { ok: true, approved: true } })
  expect((await listSkills()).find(skill => skill.name === 'shared-skill'))
    .toMatchObject({ modelInvocable: true, category: 'data', review: { status: 'approved' } })

  const category = await call('/api/lepal-skill-explorer/set-category', { name: 'shared-skill', category: 'data', cwd })
  expect(category.status).toBe(200)
  expect(await readFile(path, 'utf8')).toContain('category: data')
})

it('classifies a shared user .agents skill under DSH_AGENTS_HOME', async () => {
  const path = join(cwd, 'agents-home', 'skills', 'user-agent-skill', 'SKILL.md')
  await mkdir(join(cwd, 'agents-home', 'skills', 'user-agent-skill'), { recursive: true })
  await writeFile(path, '---\nname: user-agent-skill\ndescription: Shared user skill\n---\n\n# Shared user\n')
  expect((await listSkills()).find(skill => skill.name === 'user-agent-skill'))
    .toMatchObject({ path, writable: true })
  expect((await call('/api/lepal-skill-explorer/set-category', {
    name: 'user-agent-skill', category: 'data', cwd,
  })).status).toBe(200)
  expect(await readFile(path, 'utf8')).toContain('category: data')
})

it('keeps the existing category when local checks block a card review', async () => {
  const directory = join(cwd, '.agents', 'skills', 'blocked-skill')
  const path = join(directory, 'SKILL.md')
  await mkdir(directory, { recursive: true })
  await writeFile(path, '---\nname: blocked-skill\ndescription: Blocked\ncategory: data\n---\n\n# Blocked\n')
  await writeFile(join(directory, '.env'), 'TOKEN=secret\n')
  const reviewed = await call('/api/lepal-skill-explorer/review-skill', { name: 'blocked-skill', path, cwd })
  expect(reviewed).toMatchObject({ status: 200, body: { ok: true, approved: false } })
  expect(reviewed.body.review).toMatchObject({ verdict: 'block', reviewSource: 'local' })
  const source = await readFile(path, 'utf8')
  expect(source).toContain('category: data')
  expect(source).toContain('disable-model-invocation: true')
})
