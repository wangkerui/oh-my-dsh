/** Read-only Skill Explorer routes use the registry and the Host admission fence. */
import type { IncomingMessage } from 'node:http'
import { Context } from '@deepseek-ai/cordis'
import SkillRegistry from '@deepseek-ai/dsh-skill'
import { describe, expect, it } from 'vitest'
import * as SkillExplorer from '../src/index.ts'

interface CapturedRoute {
  path: string
  handler(req: IncomingMessage, res: TestResponse): void | Promise<void>
}

interface TestResponse {
  writeHead(value: number): TestResponse
  end(value?: string): TestResponse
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

async function setup(admit = true): Promise<{ ctx: Context; routes: CapturedRoute[] }> {
  const ctx = new Context()
  await ctx.plugin(SkillRegistry)
  const routes: CapturedRoute[] = []
  ctx.provide('webServer', {
    register: (route: CapturedRoute) => { routes.push(route); return () => {} },
  } as never)
  ctx.provide('connection', {
    admit: () => admit ? { peer: {} } : { rejection: 401 },
  } as never)
  ctx.provide('connection.authentication', {} as never)
  await ctx.plugin(SkillExplorer)
  return { ctx, routes }
}

function get(path: string): IncomingMessage {
  return { method: 'GET', url: path, headers: {} } as IncomingMessage
}

describe('LePal Skill Explorer routes', () => {
  it('lists the bundled skill and reads its body', async () => {
    const { routes } = await setup()
    const listRoute = routes.find(route => route.path.endsWith('/list'))
    const readRoute = routes.find(route => route.path === '/api/lepal-skill-explorer/read')
    expect(listRoute).toBeDefined()
    expect(readRoute).toBeDefined()

    const listed = response()
    await listRoute!.handler(get('/api/lepal-skill-explorer/list'), listed.res)
    expect(listed.status()).toBe(200)
    const payload = JSON.parse(listed.body()) as { groups: Array<{ key: string; skills: Array<{ name: string }> }> }
    expect(payload.groups.flatMap(group => group.skills).map(skill => skill.name)).toContain('skill-creator')

    const read = response()
    await readRoute!.handler(get('/api/lepal-skill-explorer/read?name=skill-creator'), read.res)
    expect(read.status()).toBe(200)
    const detail = JSON.parse(read.body()) as { name: string; content: string }
    expect(detail.name).toBe('skill-creator')
    expect(detail.content).toContain('# Skill Creator')
  })

  it('lists ClawPartner candidates from the fixed external root', async () => {
    const { routes } = await setup()
    const listRoute = routes.find(route => route.path.endsWith('/clawpartner/list'))
    const readRoute = routes.find(route => route.path.endsWith('/clawpartner/read'))
    expect(listRoute).toBeDefined()
    expect(readRoute).toBeDefined()
    const listed = response()
    await listRoute!.handler(get('/api/lepal-skill-explorer/clawpartner/list'), listed.res)
    expect(listed.status()).toBe(200)
    const payload = JSON.parse(listed.body()) as { root: string; skills: unknown[] }
    expect(payload.root).toContain('.pal')
    expect(payload.root).toContain('default')
    expect(Array.isArray(payload.skills)).toBe(true)
    const missing = response()
    await readRoute!.handler(get('/api/lepal-skill-explorer/clawpartner/read'), missing.res)
    expect(missing.status()).toBe(400)
    expect(JSON.parse(missing.body())).toEqual({ error: 'name and path are required' })
  })

  it('registers the review lifecycle and requires an explicit review identifier', async () => {
    const { routes } = await setup()
    for (const suffix of [
      '/import/review/start', '/import/review/status', '/import/review/cancel', '/import/review/commit',
      '/import/review/skip', '/clawpartner/review/start', '/clawpartner/skip', '/review-skill',
      '/create/ai', '/create/review/start', '/create/review/skip',
      '/update/review/start', '/update/review/commit', '/update/review/skip',
      '/create/generate/start', '/create/generate/status', '/create/generate/cancel',
    ]) {
      expect(routes.some(route => route.path.endsWith(suffix))).toBe(true)
    }
    expect(routes.some(route => route.path.endsWith('/clawpartner/import'))).toBe(false)
    const status = routes.find(route => route.path.endsWith('/import/review/status'))
    const missing = response()
    await status!.handler(get('/api/lepal-skill-explorer/import/review/status'), missing.res)
    expect(missing.status()).toBe(400)
    expect(JSON.parse(missing.body())).toEqual({ error: 'id is required' })
  })

  it('rejects a request refused by the Host connection boundary', async () => {
    const { routes } = await setup(false)
    const listRoute = routes.find(route => route.path.endsWith('/list'))
    const listed = response()
    await listRoute!.handler(get('/api/lepal-skill-explorer/list'), listed.res)
    expect(listed.status()).toBe(401)
    const clawPartnerRoute = routes.find(route => route.path.endsWith('/clawpartner/list'))
    const clawPartner = response()
    await clawPartnerRoute!.handler(get('/api/lepal-skill-explorer/clawpartner/list'), clawPartner.res)
    expect(clawPartner.status()).toBe(401)
    const clawPartnerRead = routes.find(route => route.path.endsWith('/clawpartner/read'))
    const clawPreview = response()
    await clawPartnerRead!.handler(get('/api/lepal-skill-explorer/clawpartner/read?name=x&path=y'), clawPreview.res)
    expect(clawPreview.status()).toBe(401)
    const reviewStatus = routes.find(route => route.path.endsWith('/import/review/status'))
    const review = response()
    await reviewStatus!.handler(get('/api/lepal-skill-explorer/import/review/status?id=x'), review.res)
    expect(review.status()).toBe(401)
    const clawReview = routes.find(route => route.path.endsWith('/clawpartner/review/start'))
    const reviewStart = response()
    await clawReview!.handler(get('/api/lepal-skill-explorer/clawpartner/review/start'), reviewStart.res)
    expect(reviewStart.status()).toBe(401)
    const createStatus = routes.find(route => route.path.endsWith('/create/generate/status'))
    const generation = response()
    await createStatus!.handler(get('/api/lepal-skill-explorer/create/generate/status?id=x'), generation.res)
    expect(generation.status()).toBe(401)
    for (const suffix of [
      '/create/review/start', '/create/review/skip',
      '/update/review/start', '/update/review/commit', '/update/review/skip',
    ]) {
      const route = routes.find(item => item.path.endsWith(suffix))
      const denied = response()
      await route!.handler(get(`/api/lepal-skill-explorer${suffix}`), denied.res)
      expect(denied.status()).toBe(401)
    }
  })
})
