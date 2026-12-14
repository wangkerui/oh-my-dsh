/** Read-only Skill Explorer routes use the registry and the Host admission fence. */
import type { IncomingMessage, ServerResponse } from 'node:http'
import { Context } from '@deepseek-ai/cordis'
import SkillRegistry from '@deepseek-ai/dsh-skill'
import { describe, expect, it } from 'vitest'
import * as SkillExplorer from '../src/index.ts'

interface CapturedRoute {
  path: string
  handler(req: IncomingMessage, res: ServerResponse): void | Promise<void>
}

function response(): { res: ServerResponse; body(): string; status(): number } {
  let body = ''
  let status = 0
  const res = {
    writeHead(value: number) { status = value; return res },
    end(value?: string) { body = value ?? ''; return res },
  } as unknown as ServerResponse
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
    const readRoute = routes.find(route => route.path.endsWith('/read'))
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
    expect(listRoute).toBeDefined()
    const listed = response()
    await listRoute!.handler(get('/api/lepal-skill-explorer/clawpartner/list'), listed.res)
    expect(listed.status()).toBe(200)
    const payload = JSON.parse(listed.body()) as { root: string; skills: unknown[] }
    expect(payload.root).toContain('.pal')
    expect(payload.root).toContain('default')
    expect(Array.isArray(payload.skills)).toBe(true)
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
  })
})
