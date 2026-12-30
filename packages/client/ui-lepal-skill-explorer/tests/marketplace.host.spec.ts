/** Marketplace routes require login, forward bearer grants, and gate sharing on the current review. */
import type { IncomingMessage } from 'node:http'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Context } from '@deepseek-ai/cordis'
import SkillRegistry from '@deepseek-ai/dsh-skill'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as SkillExplorer from '../src/index.ts'
import { digestSkillAt } from '../src/reviews.ts'

interface CapturedRoute {
  path: string
  handler(req: IncomingMessage, res: TestResponse): void | Promise<void>
}

interface TestResponse {
  writeHead(value: number, headers?: Record<string, string>): TestResponse
  end(value?: string | Uint8Array): TestResponse
}

const issuer = 'http://portal.example.test'
const publisher = { sub: 'user-1', username: 'lin.xiao', displayName: 'Lin Xiao' }

function summary(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    name: 'weekly-report',
    title: 'Weekly report',
    description: 'Build a weekly report',
    createdAt: '2026-12-27T08:00:00.000Z',
    updatedAt: '2026-12-27T08:01:00.000Z',
    createdBy: publisher,
    latestVersion: '1.1.0',
    latestChangelog: 'Added a template',
    latestPublisher: publisher,
    versionCount: 2,
    fileCount: 2,
    archiveSize: 456,
    subscriberCount: 1,
    downloadCount: 2,
    subscribed: true,
    ...overrides,
  }
}

function version(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    version: '1.1.0',
    changelog: 'Added a template',
    createdAt: '2026-12-27T08:01:00.000Z',
    createdBy: publisher,
    size: 456,
    sha256: 'a'.repeat(64),
    fileCount: 2,
    downloadCount: 2,
    ...overrides,
  }
}

function detail(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return { ...summary(overrides), versions: [version(), version({ version: '1.0.0', downloadCount: 0 })] }
}

function response(): { res: TestResponse; body(): string; raw(): Buffer; status(): number; headers(): Record<string, string> } {
  let body: Buffer = Buffer.alloc(0)
  let status = 0
  let headers: Record<string, string> = {}
  const res: TestResponse = {
    writeHead(value, values) {
      status = value
      if (values !== undefined) headers = values
      return res
    },
    end(value) {
      body = typeof value === 'string' ? Buffer.from(value) : Buffer.from(value ?? [])
      return res
    },
  }
  return {
    res,
    body: () => body.toString('utf8'),
    raw: () => body,
    status: () => status,
    headers: () => headers,
  }
}

function request(url: string, method: string, body?: unknown): IncomingMessage {
  const bytes = body === undefined ? undefined : Buffer.from(JSON.stringify(body))
  return {
    method,
    url,
    headers: {},
    async *[Symbol.asyncIterator]() { if (bytes !== undefined) yield bytes },
  } as IncomingMessage
}

let cwd = ''
let previous = ''
let previousHome: string | undefined
let previousAgentsHome: string | undefined
let ctx: Context
let routes: CapturedRoute[]

interface TestGrant {
  issuer: string
  accessToken: string
  expiresAt: number
  user: { id: string; username: string; displayName: string }
}

async function setup(options: {
  grant?: TestGrant | undefined
  grantError?: Error & { readonly code: string }
  withAuth?: boolean
} = {}) {
  ctx = new Context()
  await ctx.plugin(SkillRegistry)
  routes = []
  ctx.provide('webServer', {
    register: (route: CapturedRoute) => { routes.push(route); return () => {} },
  } as never)
  ctx.provide('connection', { admit: () => ({ peer: {} }) } as never)
  ctx.provide('connection.authentication', {} as never)
  ctx.provide('workspaceRegistry', { list: () => [{ id: 'workspace', title: 'Workspace', path: cwd }] } as never)
  if (options.withAuth !== false) {
    ctx.provide('lepalAuth', {
      getAccessGrant: async () => {
        if (options.grantError !== undefined) throw options.grantError
        return options.grant === undefined
          ? undefined
          : { ...options.grant, user: { id: 'user-1', username: 'lin.xiao', displayName: 'Lin Xiao' } }
      },
    } as never)
  }
  await ctx.plugin(SkillExplorer)
}

async function call(path: string, method = 'GET', body?: unknown) {
  const route = routes.find(item => item.path === path.split('?')[0])
  if (route === undefined) throw new Error(`route missing: ${path}`)
  const result = response()
  await route.handler(request(path, method, body), result.res)
  return result
}

const grant = {
  issuer,
  accessToken: 'market-token',
  expiresAt: Date.now() + 60_000,
  user: { id: 'user-1', username: 'lin.xiao', displayName: 'Lin Xiao' },
}

beforeEach(async () => {
  previous = process.cwd()
  previousHome = process.env.DSH_HOME
  previousAgentsHome = process.env.DSH_AGENTS_HOME
  cwd = await mkdtemp(join(tmpdir(), 'lepal-market-routes-'))
  process.chdir(cwd)
  process.env.DSH_HOME = join(cwd, 'home')
  process.env.DSH_AGENTS_HOME = join(cwd, 'agents-home')
})

afterEach(async () => {
  vi.unstubAllGlobals()
  process.chdir(previous)
  if (previousHome === undefined) delete process.env.DSH_HOME
  else process.env.DSH_HOME = previousHome
  if (previousAgentsHome === undefined) delete process.env.DSH_AGENTS_HOME
  else process.env.DSH_AGENTS_HOME = previousAgentsHome
  await rm(cwd, { recursive: true, force: true })
})

describe('Skill Explorer marketplace routes', () => {
  it('requires a signed-in local account before contacting the marketplace', async () => {
    await setup({ grant: undefined })
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    const listed = await call('/api/lepal-skill-explorer/market/catalog')
    expect(listed.status()).toBe(401)
    expect(JSON.parse(listed.body())).toMatchObject({ code: 'LEPAL_LOGIN_REQUIRED' })
    await setup({ withAuth: false })
    const missing = await call('/api/lepal-skill-explorer/market/catalog')
    expect(missing.status()).toBe(401)
    expect(JSON.parse(missing.body())).toMatchObject({ code: 'LEPAL_LOGIN_REQUIRED' })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('keeps a temporary token refresh failure distinct from a sign-in requirement', async () => {
    const grantError = Object.assign(
      new Error('The LePal authorization could not be refreshed.'),
      { code: 'LEPAL_AUTH_REFRESH_UNAVAILABLE' },
    )
    await setup({ grantError })
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    const listed = await call('/api/lepal-skill-explorer/market/catalog')
    expect(listed.status()).toBe(503)
    expect(JSON.parse(listed.body())).toMatchObject({
      code: 'LEPAL_AUTH_REFRESH_UNAVAILABLE',
      error: 'Your LePal sign-in could not be refreshed. Try again later.',
    })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('lists skills, reads detail, subscribes, and downloads with the local bearer grant', async () => {
    await setup({ grant })
    const fetchMock = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url)
      expect(url.origin).toBe(issuer)
      expect(new Headers(init?.headers).get('authorization')).toBe('Bearer market-token')
      if (url.pathname === '/portal-api/skills' && (init?.method ?? 'GET') === 'GET') {
        return new Response(JSON.stringify({
          ok: true,
          items: [summary()],
          stats: { skillCount: 1, totalVersions: 2, totalSubscriptions: 1, totalDownloads: 2, mySubscriptions: 1 },
          generatedAt: '2026-12-27T08:02:00.000Z',
        }), { status: 200, headers: { 'content-type': 'application/json' } })
      }
      if (url.pathname === '/portal-api/skills/weekly-report' && (init?.method ?? 'GET') === 'GET') {
        return new Response(JSON.stringify({ ok: true, skill: detail() }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        })
      }
      if (url.pathname === '/portal-api/skills/weekly-report/subscribe') {
        expect(init?.method).toBe('POST')
        return new Response(JSON.stringify({ ok: true, subscribed: true, subscriberCount: 2, downloadCount: 2 }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        })
      }
      if (url.pathname === '/portal-api/skills/weekly-report/versions/1.1.0/download') {
        return new Response(new Uint8Array([80, 75, 3, 4]), {
          status: 200,
          headers: { 'content-type': 'application/zip', 'content-length': '4' },
        })
      }
      throw new Error(`unexpected ${init?.method ?? 'GET'} ${url.pathname}`)
    })
    vi.stubGlobal('fetch', fetchMock)

    const listed = await call('/api/lepal-skill-explorer/market/catalog')
    expect(listed.status()).toBe(200)
    expect(JSON.parse(listed.body())).toMatchObject({
      items: [{ name: 'weekly-report', title: 'Weekly report', subscribed: true }],
      stats: { skillCount: 1, mySubscriptions: 1 },
    })

    const read = await call('/api/lepal-skill-explorer/market/detail?name=weekly-report')
    expect(read.status()).toBe(200)
    expect(JSON.parse(read.body())).toMatchObject({
      name: 'weekly-report',
      latestVersion: '1.1.0',
      versions: [{ version: '1.1.0' }, { version: '1.0.0' }],
    })

    const subscribed = await call('/api/lepal-skill-explorer/market/subscribe', 'POST', {
      name: 'weekly-report', subscribed: true,
    })
    expect(subscribed.status()).toBe(200)
    expect(JSON.parse(subscribed.body())).toMatchObject({ ok: true, subscribed: true, subscriberCount: 2 })

    const downloaded = await call('/api/lepal-skill-explorer/market/download?name=weekly-report&version=1.1.0')
    expect(downloaded.status()).toBe(200)
    expect(downloaded.headers()['content-type']).toBe('application/zip')
    expect([...downloaded.raw()]).toEqual([80, 75, 3, 4])

    const missingName = await call('/api/lepal-skill-explorer/market/detail')
    expect(missingName.status()).toBe(400)
    const missingVersion = await call('/api/lepal-skill-explorer/market/download?name=weekly-report')
    expect(missingVersion.status()).toBe(400)
    const badSubscribe = await call('/api/lepal-skill-explorer/market/subscribe', 'POST', { name: 'weekly-report' })
    expect(badSubscribe.status()).toBe(400)
  })

  it('maps an expired marketplace token back to a login requirement and preserves other errors', async () => {
    await setup({ grant })
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({
      ok: false,
      error: { code: 'AUTH_REQUIRED', message: 'Token expired.' },
    }), { status: 401, headers: { 'content-type': 'application/json' } })))
    const expired = await call('/api/lepal-skill-explorer/market/catalog')
    expect(expired.status()).toBe(401)
    expect(JSON.parse(expired.body())).toMatchObject({ code: 'LEPAL_LOGIN_REQUIRED', error: 'Token expired.' })

    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({
      ok: false,
      error: { code: 'ROLE_NOT_ALLOWED', message: 'Role denied.' },
    }), { status: 403, headers: { 'content-type': 'application/json' } })))
    const denied = await call('/api/lepal-skill-explorer/market/catalog')
    expect(denied.status()).toBe(403)
    expect(JSON.parse(denied.body())).toMatchObject({ code: 'ROLE_NOT_ALLOWED', error: 'Role denied.' })

    await setup({
      grant: undefined,
      withAuth: true,
    })
    const missing = await call('/api/lepal-skill-explorer/market/catalog')
    expect(missing.status()).toBe(401)
  })

  it('allows sharing only for approved or conditional-pass reviews with current content', async () => {
    await setup({ grant })
    const directory = join(cwd, '.dsh', 'skills', 'demo')
    await mkdir(directory, { recursive: true })
    const path = join(directory, 'SKILL.md')
    await writeFile(path, '---\nname: demo\ndescription: Demo skill\n---\n\n# Demo\n')
    const reviewsDirectory = join(cwd, 'home', 'skill-explorer')
    await mkdir(reviewsDirectory, { recursive: true })
    const reviewsFile = join(reviewsDirectory, 'reviews.json')
    const fetchMock = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url)
      expect(url.pathname).toBe('/portal-api/skills')
      expect(url.searchParams.get('version')).toBe('1.0.0')
      expect(new Headers(init?.headers).get('authorization')).toBe('Bearer market-token')
      expect(new Headers(init?.headers).get('content-type')).toBe('application/zip')
      expect(Buffer.isBuffer(init?.body)).toBe(true)
      return new Response(JSON.stringify({ ok: true, created: true, skill: detail({ name: 'demo', title: 'Demo skill' }) }), {
        status: 201,
        headers: { 'content-type': 'application/json' },
      })
    })
    vi.stubGlobal('fetch', fetchMock)

    const base = { name: 'demo', path, cwd, version: '1.0.0' }
    const noRecord = await call('/api/lepal-skill-explorer/market/share', 'POST', base)
    expect(noRecord.status()).toBe(409)
    expect(JSON.parse(noRecord.body())).toMatchObject({ code: 'SKILL_REVIEW_REQUIRED' })
    expect(fetchMock).not.toHaveBeenCalled()

    const digest = await digestSkillAt(path)
    for (const record of [
      { status: 'rejected', verdict: 'block' },
      { status: 'skipped' },
      { status: 'pending' },
      { status: 'approved', verdict: 'block' },
      { status: 'error' },
    ]) {
      await writeFile(reviewsFile, JSON.stringify({
        version: 1,
        reviews: { [path]: { digest, reviewedAt: '2026-12-27T08:00:00.000Z', ...record } },
      }))
      const blocked = await call('/api/lepal-skill-explorer/market/share', 'POST', base)
      expect(blocked.status()).toBe(409)
      expect(JSON.parse(blocked.body())).toMatchObject({ code: 'SKILL_REVIEW_REQUIRED' })
      expect(fetchMock).not.toHaveBeenCalled()
    }

    for (const verdict of ['allow', 'allow-with-warnings']) {
      await writeFile(reviewsFile, JSON.stringify({
        version: 1,
        reviews: { [path]: { digest, reviewedAt: '2026-12-27T08:00:00.000Z', status: 'approved', verdict } },
      }))
      const shared = await call('/api/lepal-skill-explorer/market/share', 'POST', {
        ...base, title: 'Demo skill', changelog: 'First release',
      })
      expect(shared.status()).toBe(200)
      expect(JSON.parse(shared.body())).toMatchObject({ ok: true, created: true })
      expect(fetchMock).toHaveBeenCalledTimes(verdict === 'allow' ? 1 : 2)
    }

    await writeFile(path, '---\nname: demo\ndescription: Changed skill\n---\n\n# Changed\n')
    const stale = await call('/api/lepal-skill-explorer/market/share', 'POST', base)
    expect(stale.status()).toBe(409)
    expect(JSON.parse(stale.body())).toMatchObject({ code: 'SKILL_REVIEW_STALE' })
  })
})
