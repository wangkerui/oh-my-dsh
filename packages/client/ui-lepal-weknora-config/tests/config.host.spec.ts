import type { IncomingMessage, ServerResponse } from 'node:http'
import { Context } from '@deepseek-ai/cordis'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as WeknoraConfig from '../src/index.ts'
import type { ConfigState, SaveResult, TestResult } from '../src/contract.ts'

interface CapturedRoute {
  path: string
  handler(req: IncomingMessage, res: ServerResponse): void | Promise<void>
}

const ENV_KEYS = [
  'WEKNORA_BASE_URL',
  'WEKNORA_API_KEY',
  'WEKNORA_TENANT_ID',
  'WEKNORA_KNOWLEDGE_BASE_IDS',
  'WEKNORA_AGENT_ID',
] as const

const originalEnv = new Map<string, string | undefined>(ENV_KEYS.map(key => [key, process.env[key]]))

function createResponse(): { res: ServerResponse; body(): string; status(): number } {
  let body = ''
  let status = 0
  const res = {
    writeHead(value: number) { status = value; return res },
    end(value?: string) { body = value ?? ''; return res },
  }
  return { res: res as never, body: () => body, status: () => status }
}

function createChunkedRequest(
  method: string | undefined,
  url: string | undefined,
  chunks: ReadonlyArray<string | Buffer>,
): IncomingMessage {
  const req = {
    method,
    url,
    async *[Symbol.asyncIterator]() {
      for (const chunk of chunks) yield chunk
    },
  }
  return req as never
}

function createRequest(method: string, url: string, body?: string): IncomingMessage {
  return createChunkedRequest(method, url, body === undefined || body === '' ? [] : [Buffer.from(body)])
}

interface SetupOptions {
  entry?: boolean
  entryId?: string
  loader?: boolean
  editor?: boolean
  configuration?: boolean
  configurationError?: unknown
  override?: Record<string, unknown>
  editError?: unknown
}

async function setup(options: SetupOptions = {}): Promise<{
  route: CapturedRoute
  edit: ReturnType<typeof vi.fn>
}> {
  const ctx = new Context()
  const routes: CapturedRoute[] = []
  const entries = options.entry === false
    ? []
    : [{ options: { id: options.entryId ?? 'weknora' } }]
  ctx.provide('webServer', {
    register: (route: CapturedRoute) => {
      routes.push(route)
      return () => {}
    },
  } as never)
  if (options.loader !== false) ctx.provide('loader', { entries: () => entries } as never)
  let currentOverride: Record<string, unknown> = options.override ?? {}
  const edit = vi.fn(async (_entry: unknown, change?: (
    current: Record<string, unknown>,
    inherited: Record<string, unknown>,
  ) => Record<string, unknown>) => {
    if (options.editError !== undefined) throw options.editError
    if (change !== undefined) currentOverride = change({}, {})
  })
  if (options.editor !== false) {
    ctx.provide('configEditor', {
      documentPath: '/tmp/profile/cordis.patch.yml',
      configuration: () => {
        if (options.configurationError !== undefined) throw options.configurationError
        if (options.configuration === false) return []
        return entries.map(entry => ({ entry, override: currentOverride }))
      },
      edit,
    } as never)
  }
  await ctx.plugin(WeknoraConfig)
  const route = routes.find(candidate => candidate.path === '/weknora-config')
  if (route === undefined) throw new Error('configuration route was not registered')
  return { route, edit }
}

async function getState(route: CapturedRoute): Promise<ConfigState> {
  const response = createResponse()
  await route.handler(createRequest('GET', '/weknora-config/state'), response.res)
  expect(response.status()).toBe(200)
  return JSON.parse(response.body()) as ConfigState
}

/** Clear every WeKnora environment variable with static property names. */
function clearEnv(): void {
  delete process.env.WEKNORA_BASE_URL
  delete process.env.WEKNORA_API_KEY
  delete process.env.WEKNORA_TENANT_ID
  delete process.env.WEKNORA_KNOWLEDGE_BASE_IDS
  delete process.env.WEKNORA_AGENT_ID
}

beforeEach(() => {
  clearEnv()
})

afterEach(() => {
  clearEnv()
  for (const key of ENV_KEYS) {
    const value = originalEnv.get(key)
    if (value !== undefined) process.env[key] = value
  }
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('LePal WeKnora configuration route', () => {
  it('reports defaults, profile overrides, environment values, and a masked key', async () => {
    process.env.WEKNORA_BASE_URL = 'https://kb.example.com'
    process.env.WEKNORA_API_KEY = 'sk-env-5678'
    process.env.WEKNORA_KNOWLEDGE_BASE_IDS = 'kb-1, kb-2'
    process.env.WEKNORA_TENANT_ID = 'tenant-env'
    process.env.WEKNORA_AGENT_ID = 'agent-env'
    const { route } = await setup({ override: { maxResults: 12, apiKey: 'sk-profile-9999', toolPrefix: 'kb' } })
    const state = await getState(route)
    expect(state).toMatchObject({
      ok: true,
      weknoraInstalled: true,
      editable: true,
      entryId: 'weknora',
      pluginName: '@wxg-prc-cpg/dsh-weknora',
      patchPath: '/tmp/profile/cordis.patch.yml',
    })
    expect(state.values).toMatchObject({
      baseUrl: 'https://kb.example.com',
      maxResults: 12,
      knowledgeBaseIds: ['kb-1', 'kb-2'],
      tenantId: 'tenant-env',
      agentId: 'agent-env',
      toolPrefix: 'kb',
    })
    expect(state.source).toMatchObject({
      baseUrl: 'env',
      maxResults: 'profile',
      knowledgeBaseIds: 'env',
      tenantId: 'env',
      agentId: 'env',
      toolPrefix: 'profile',
    })
    expect(state.apiKey).toEqual({ present: true, source: 'profile', hint: '****9999' })
    expect(state.env).toEqual([...ENV_KEYS])
    expect(state.envValues).toEqual({
      baseUrl: 'https://kb.example.com',
      tenantId: 'tenant-env',
      knowledgeBaseIds: ['kb-1', 'kb-2'],
      agentId: 'agent-env',
    })
    const serialized = JSON.stringify(state)
    expect(serialized).not.toContain('sk-profile-9999')
    expect(serialized).not.toContain('sk-env-5678')
  })

  it('returns defaults from the bare route path', async () => {
    const { route } = await setup()
    const response = createResponse()
    await route.handler(createRequest('GET', '/weknora-config'), response.res)
    expect(response.status()).toBe(200)
    const state = JSON.parse(response.body()) as ConfigState
    expect(state.values).toMatchObject({
      baseUrl: 'http://localhost:8080/api/v1',
      maxResults: 8,
      toolPrefix: 'weknora',
    })
    expect(state.apiKey).toEqual({ present: false, source: 'none' })
  })

  it('reports an absent row and a composition without configEditor', async () => {
    const missing = await setup({ entry: false })
    const missingState = await getState(missing.route)
    expect(missingState).toMatchObject({ weknoraInstalled: false, editable: false })
    expect(missingState.values).toBeUndefined()

    const readOnly = await setup({ editor: false })
    const readOnlyState = await getState(readOnly.route)
    expect(readOnlyState).toMatchObject({ weknoraInstalled: true, editable: false })
    expect(readOnlyState.values).toMatchObject({ toolPrefix: 'weknora' })
    expect(readOnlyState.patchPath).toBeUndefined()
  })

  it('saves a complete validated config and preserves the current key', async () => {
    const { route, edit } = await setup({ override: { apiKey: 'sk-saved-1234' } })
    const response = createResponse()
    const body = JSON.stringify({
      baseUrl: 'https://kb.example.com',
      tenantId: 'tenant-1',
      knowledgeBaseIds: ['kb-a', 'kb-b'],
      agentId: 'agent-1',
      maxResults: 6,
      maxChunkChars: 900,
      requestTimeoutMs: 10_000,
      chatTimeoutMs: 20_000,
      resourceUrls: 'public',
      toolPrefix: 'kb',
      tools: { listKnowledgeBases: true, search: false, readDocument: true, ask: true },
    })
    await route.handler(createRequest('POST', '/weknora-config/save', body), response.res)
    expect(response.status()).toBe(200)
    expect(edit).toHaveBeenCalledTimes(1)
    const call = edit.mock.calls[0] as [unknown, () => Record<string, unknown>]
    expect(call[0]).toEqual({ options: { id: 'weknora' } })
    expect(call[1]()).toEqual({
      baseUrl: 'https://kb.example.com',
      tenantId: 'tenant-1',
      knowledgeBaseIds: ['kb-a', 'kb-b'],
      agentId: 'agent-1',
      maxResults: 6,
      maxChunkChars: 900,
      requestTimeoutMs: 10_000,
      chatTimeoutMs: 20_000,
      resourceUrls: 'public',
      toolPrefix: 'kb',
      tools: { listKnowledgeBases: true, search: false, readDocument: true, ask: true },
      apiKey: 'sk-saved-1234',
    })
    const saved = JSON.parse(response.body()) as SaveResult
    expect(saved.applied).toBe(true)
    expect(saved.values).toMatchObject({ baseUrl: 'https://kb.example.com', toolPrefix: 'kb' })
  })

  it('accepts a submitted key and clears the key only when requested', async () => {
    const { route, edit } = await setup({ override: { apiKey: 'sk-saved-1234' } })
    const submitted = createResponse()
    await route.handler(createRequest('POST', '/weknora-config/save', JSON.stringify({
      apiKey: 'sk-new-0000',
    })), submitted.res)
    expect(submitted.status()).toBe(200)
    const submittedCall = edit.mock.calls[0] as [unknown, () => Record<string, unknown>]
    expect(submittedCall[1]().apiKey).toBe('sk-new-0000')

    const cleared = createResponse()
    await route.handler(createRequest('POST', '/weknora-config/save', JSON.stringify({
      clearApiKey: true,
    })), cleared.res)
    expect(cleared.status()).toBe(200)
    const clearedCall = edit.mock.calls[1] as [unknown, () => Record<string, unknown>]
    expect('apiKey' in clearedCall[1]()).toBe(false)
  })

  it('rejects invalid configuration with the plugin validation message', async () => {
    const { route, edit } = await setup()
    const response = createResponse()
    await route.handler(createRequest('POST', '/weknora-config/save', JSON.stringify({
      toolPrefix: 'Bad Prefix',
    })), response.res)
    expect(response.status()).toBe(400)
    const body = JSON.parse(response.body()) as { ok: boolean; code: string; error: string }
    expect(body).toMatchObject({ ok: false, code: 'WEKNORA_CONFIG_INVALID' })
    expect(body.error).toContain('toolPrefix')
    expect(edit).not.toHaveBeenCalled()
  })

  it('reports a missing row, a missing editor, and a failed reconciliation', async () => {
    const missingEntry = await setup({ entry: false })
    const entryResponse = createResponse()
    await missingEntry.route.handler(createRequest('POST', '/weknora-config/save', '{}'), entryResponse.res)
    expect(entryResponse.status()).toBe(409)
    expect(JSON.parse(entryResponse.body())).toMatchObject({ code: 'WEKNORA_CONFIG_ENTRY_MISSING' })

    const missingEditor = await setup({ editor: false })
    const editorResponse = createResponse()
    await missingEditor.route.handler(createRequest('POST', '/weknora-config/save', '{}'), editorResponse.res)
    expect(editorResponse.status()).toBe(501)
    expect(JSON.parse(editorResponse.body())).toMatchObject({ code: 'WEKNORA_CONFIG_EDITOR_UNAVAILABLE' })

    const failedEdit = await setup({ editError: new Error('reconciliation failed') })
    const failedResponse = createResponse()
    await failedEdit.route.handler(createRequest('POST', '/weknora-config/save', '{}'), failedResponse.res)
    expect(failedResponse.status()).toBe(400)
    const failedBody = JSON.parse(failedResponse.body()) as { code: string; error: string }
    expect(failedBody.code).toBe('WEKNORA_CONFIG_APPLY_FAILED')
    expect(failedBody.error).toContain('reconciliation failed')
  })

  it('validates request bodies and reports unknown actions', async () => {
    const { route } = await setup()

    const invalid = createResponse()
    await route.handler(createRequest('POST', '/weknora-config/save', JSON.stringify({ maxResults: 0 })), invalid.res)
    expect(invalid.status()).toBe(400)
    expect(JSON.parse(invalid.body())).toMatchObject({ code: 'WEKNORA_CONFIG_INVALID_REQUEST' })

    const empty = createResponse()
    await route.handler(createRequest('POST', '/weknora-config/save'), empty.res)
    expect(empty.status()).toBe(400)
    expect(JSON.parse(empty.body())).toMatchObject({ code: 'WEKNORA_CONFIG_INVALID_REQUEST' })

    const malformed = createResponse()
    await route.handler(createRequest('POST', '/weknora-config/save', '{'), malformed.res)
    expect(malformed.status()).toBe(400)
    expect(JSON.parse(malformed.body())).toMatchObject({ code: 'WEKNORA_CONFIG_INVALID_REQUEST' })

    const huge = createResponse()
    await route.handler(createRequest('POST', '/weknora-config/save', JSON.stringify({
      baseUrl: 'x'.repeat(70 * 1024),
    })), huge.res)
    expect(huge.status()).toBe(413)
    expect(JSON.parse(huge.body())).toMatchObject({ code: 'WEKNORA_CONFIG_BODY_TOO_LARGE' })

    const unknown = createResponse()
    await route.handler(createRequest('GET', '/weknora-config/other'), unknown.res)
    expect(unknown.status()).toBe(404)
    expect(JSON.parse(unknown.body())).toMatchObject({ code: 'UNKNOWN_ACTION' })
  })

  it('probes the connection with unsaved values', async () => {
    const fetchMock = vi.fn<(input: string, init?: RequestInit) => Promise<Response>>(async () => Response.json({
      data: [{ name: 'Alpha' }, { title: 'Beta' }, { id: 'kb-3' }, { name: '' }, 'ignored', {}],
    }))
    vi.stubGlobal('fetch', fetchMock)
    const { route } = await setup()
    const response = createResponse()
    await route.handler(createRequest('POST', '/weknora-config/test', JSON.stringify({
      baseUrl: 'http://kb.example.com',
      tenantId: 'tenant-form',
      apiKey: 'sk-form-0000',
    })), response.res)
    expect(response.status()).toBe(200)
    const result = JSON.parse(response.body()) as TestResult
    expect(result).toMatchObject({
      ok: true,
      reachable: true,
      status: 200,
      baseUrl: 'http://kb.example.com/api/v1',
      apiKeyPresent: true,
      count: 6,
      names: ['Alpha', 'Beta', 'kb-3'],
    })
    const call = fetchMock.mock.calls[0]!
    expect(call[0]).toBe('http://kb.example.com/api/v1/knowledge-bases')
    expect(call[1]!.method).toBe('GET')
    expect(call[1]!.headers).toEqual({
      Accept: 'application/json',
      'X-API-Key': 'sk-form-0000',
      'X-Tenant-ID': 'tenant-form',
    })
  })

  it('falls back to saved connection values and reports probe failures', async () => {
    const fetchMock = vi.fn<(input: string, init?: RequestInit) => Promise<Response>>()
      .mockResolvedValueOnce(new Response('denied', { status: 401 }))
      .mockResolvedValueOnce(new Response('broken', { status: 500 }))
      .mockResolvedValueOnce(new Response('not json', { status: 200 }))
      .mockResolvedValueOnce(Response.json({ items: [{ name: 'Saved base' }] }))
      .mockRejectedValueOnce(Object.assign(new Error('fetch failed'), {
        cause: Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:8080'), { code: 'ECONNREFUSED' }),
      }))
      .mockRejectedValueOnce({ name: 'TimeoutError', message: 'the operation timed out' })
    vi.stubGlobal('fetch', fetchMock)
    const { route } = await setup({
      override: { apiKey: 'sk-saved-1234', tenantId: 'tenant-saved', baseUrl: 'http://saved.example.com' },
    })

    const unauthorized = createResponse()
    await route.handler(createRequest('POST', '/weknora-config/test', '{}'), unauthorized.res)
    expect(JSON.parse(unauthorized.body())).toMatchObject({ ok: false, reachable: true, status: 401, code: 'HTTP_AUTH' })
    const firstCall = fetchMock.mock.calls[0]!
    expect(firstCall[0]).toBe('http://saved.example.com/api/v1/knowledge-bases')
    expect(firstCall[1]!.headers).toEqual({
      Accept: 'application/json',
      'X-API-Key': 'sk-saved-1234',
      'X-Tenant-ID': 'tenant-saved',
    })

    const broken = createResponse()
    await route.handler(createRequest('POST', '/weknora-config/test', '{}'), broken.res)
    expect(JSON.parse(broken.body())).toMatchObject({ code: 'HTTP_STATUS', status: 500, detail: 'broken' })

    const invalid = createResponse()
    await route.handler(createRequest('POST', '/weknora-config/test', '{}'), invalid.res)
    expect(JSON.parse(invalid.body())).toMatchObject({ code: 'INVALID_RESPONSE' })

    const success = createResponse()
    await route.handler(createRequest('POST', '/weknora-config/test', '{}'), success.res)
    expect(JSON.parse(success.body())).toMatchObject({ ok: true, count: 1, names: ['Saved base'], apiKeyPresent: true })

    const refused = createResponse()
    await route.handler(createRequest('POST', '/weknora-config/test', '{}'), refused.res)
    expect(JSON.parse(refused.body())).toMatchObject({ ok: false, reachable: false, code: 'ECONNREFUSED' })

    const timedOut = createResponse()
    await route.handler(createRequest('POST', '/weknora-config/test', '{}'), timedOut.res)
    expect(JSON.parse(timedOut.body())).toMatchObject({ ok: false, reachable: false, code: 'TIMEOUT' })
  })

  it('falls back safely on malformed profile values', async () => {
    const { route } = await setup({
      override: {
        baseUrl: '   ',
        knowledgeBaseIds: [' kb-1 ', '', 'kb-2', 5],
        maxResults: 12,
        maxChunkChars: Number.NaN,
        requestTimeoutMs: 0,
        chatTimeoutMs: '15.9',
        resourceUrls: 'invalid',
        toolPrefix: '   ',
        tools: { listKnowledgeBases: 'no', search: 1, readDocument: 7, ask: 0 },
        apiKey: 'abc',
      },
    })
    const state = await getState(route)
    expect(state.values).toMatchObject({
      baseUrl: 'http://localhost:8080/api/v1',
      knowledgeBaseIds: [],
      maxResults: 12,
      maxChunkChars: 1200,
      requestTimeoutMs: 30_000,
      chatTimeoutMs: 15,
      resourceUrls: 'handle',
      toolPrefix: 'weknora',
      tools: { listKnowledgeBases: true, search: true, readDocument: true, ask: true },
    })
    expect(state.source).toMatchObject({
      baseUrl: 'default',
      knowledgeBaseIds: 'default',
      maxResults: 'profile',
      chatTimeoutMs: 'profile',
      tools: 'profile',
    })
    expect(state.apiKey).toEqual({ present: true, source: 'profile', hint: '****' })
  })

  it('parses numeric strings and keeps boolean tool switches', async () => {
    const { route } = await setup({
      override: {
        maxResults: 'abc',
        maxChunkChars: '   ',
        requestTimeoutMs: '12',
        chatTimeoutMs: '7.8',
        tools: { listKnowledgeBases: true, search: false, readDocument: true, ask: false },
      },
    })
    const state = await getState(route)
    expect(state.values).toMatchObject({
      maxResults: 8,
      maxChunkChars: 1200,
      requestTimeoutMs: 12,
      chatTimeoutMs: 7,
      tools: { listKnowledgeBases: true, search: false, readDocument: true, ask: false },
    })
  })

  it('reports an environment API key without an override', async () => {
    process.env.WEKNORA_API_KEY = 'sk-env-1234'
    const { route } = await setup()
    expect((await getState(route)).apiKey).toEqual({ present: true, source: 'env', hint: '****1234' })
  })

  it('handles missing services and a row absent from the editable configuration', async () => {
    const noLoader = await setup({ loader: false })
    const noLoaderState = await getState(noLoader.route)
    expect(noLoaderState).toMatchObject({ weknoraInstalled: false, editable: false })
    expect(noLoaderState.values).toBeUndefined()

    const otherRow = await setup({ entryId: 'other' })
    expect((await getState(otherRow.route)).weknoraInstalled).toBe(false)

    const unaddressable = await setup({ configuration: false })
    const unaddressableState = await getState(unaddressable.route)
    expect(unaddressableState).toMatchObject({ weknoraInstalled: true, editable: true })
    expect(unaddressableState.values).toMatchObject({ toolPrefix: 'weknora' })
  })

  it('reports an unexpected state failure as an internal error', async () => {
    const broken = await setup({ configurationError: new Error('configuration failed') })
    const response = createResponse()
    await broken.route.handler(createRequest('GET', '/weknora-config/state'), response.res)
    expect(response.status()).toBe(500)
    const body = JSON.parse(response.body()) as { code: string; error: string }
    expect(body.code).toBe('WEKNORA_CONFIG_INTERNAL')
    expect(body.error).toContain('configuration failed')
  })

  it('handles empty URLs, missing methods, string chunks, and invalid test bodies', async () => {
    const { route } = await setup()

    const noUrl = createResponse()
    await route.handler(createChunkedRequest('GET', undefined, []), noUrl.res)
    expect(noUrl.status()).toBe(200)

    const noMethod = createResponse()
    await route.handler(createChunkedRequest(undefined, '/weknora-config/other', []), noMethod.res)
    expect(noMethod.status()).toBe(404)

    const badTest = createResponse()
    await route.handler(createRequest('POST', '/weknora-config/test', JSON.stringify({ baseUrl: 5 })), badTest.res)
    expect(badTest.status()).toBe(400)
    expect(JSON.parse(badTest.body())).toMatchObject({ code: 'WEKNORA_CONFIG_INVALID_REQUEST' })

    const emptyPath = createResponse()
    await route.handler(createRequest('POST', '/weknora-config/save', JSON.stringify([])), emptyPath.res)
    expect(emptyPath.status()).toBe(400)
    const emptyBody = JSON.parse(emptyPath.body()) as { error: string }
    expect(emptyBody.error).toContain('body:')

    const chunked = createResponse()
    await route.handler(createChunkedRequest('POST', '/weknora-config/save', ['{', '}']), chunked.res)
    expect(chunked.status()).toBe(200)
  })

  it('normalizes every knowledge-base payload shape', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(Response.json([{ name: 'Array base' }]))
      .mockResolvedValueOnce(Response.json({ data: { items: [{ name: 'Nested' }] } }))
      .mockResolvedValueOnce(Response.json({ data: { items: 'no' } }))
      .mockResolvedValueOnce(Response.json({ foo: 'bar' }))
      .mockResolvedValueOnce(Response.json(null))
    vi.stubGlobal('fetch', fetchMock)
    const { route } = await setup()
    const expectations: Array<{ names: string[]; count?: number }> = [
      { names: ['Array base'], count: 1 },
      { names: ['Nested'], count: 1 },
      { names: [] },
      { names: [] },
      { names: [] },
    ]
    for (const expected of expectations) {
      const response = createResponse()
      await route.handler(createRequest('POST', '/weknora-config/test', '{}'), response.res)
      const result = JSON.parse(response.body()) as TestResult
      expect(result).toMatchObject({ ok: true, names: expected.names })
      expect(result.count).toBe(expected.count)
    }
  })

  it('omits authentication headers when no key or tenant is configured', async () => {
    const fetchMock = vi.fn<(input: string, init?: RequestInit) => Promise<Response>>(async () => Response.json({}))
    vi.stubGlobal('fetch', fetchMock)
    const { route } = await setup()
    const response = createResponse()
    await route.handler(createRequest('POST', '/weknora-config/test', JSON.stringify({
      baseUrl: '',
      tenantId: '',
    })), response.res)
    expect(JSON.parse(response.body())).toMatchObject({ ok: true, names: [] })
    const call = fetchMock.mock.calls[0]!
    expect(call[0]).toBe('http://localhost:8080/api/v1/knowledge-bases')
    expect(call[1]!.headers).toEqual({ Accept: 'application/json' })
  })

  it('normalizes probe failure chains', async () => {
    const cyclic: { code: string; message: string; cause?: unknown } = { code: 'CYCLIC', message: 'cycle' }
    cyclic.cause = cyclic
    const fetchMock = vi.fn()
      .mockRejectedValueOnce({ name: 'AggregateError', message: '', errors: [{ code: 'ECONNREFUSED', message: 'inner' }] })
      .mockRejectedValueOnce({ message: 'connect bad port 123', cause: 'ignored' })
      .mockRejectedValueOnce([])
      .mockRejectedValueOnce(null)
      .mockRejectedValueOnce(cyclic)
      .mockRejectedValueOnce({})
    vi.stubGlobal('fetch', fetchMock)
    const { route } = await setup()
    const expected = [
      { code: 'ECONNREFUSED', detail: 'inner' },
      { code: 'BAD_PORT', detail: 'connect bad port 123' },
      { code: 'UNKNOWN', detail: 'Request failed' },
      { code: 'UNKNOWN', detail: 'Request failed' },
      { code: 'CYCLIC', detail: 'cycle' },
      { code: 'UNKNOWN', detail: 'Request failed' },
    ]
    for (const want of expected) {
      const response = createResponse()
      await route.handler(createRequest('POST', '/weknora-config/test', '{}'), response.res)
      expect(JSON.parse(response.body())).toMatchObject({
        ok: false,
        reachable: false,
        code: want.code,
        detail: want.detail,
      })
    }
  })

  it('handles a probe response body that cannot be read', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(
      new ReadableStream({ start(controller) { controller.error(new Error('stream failed')) } }),
      { status: 200 },
    )))
    const { route } = await setup()
    const response = createResponse()
    await route.handler(createRequest('POST', '/weknora-config/test', '{}'), response.res)
    expect(JSON.parse(response.body())).toMatchObject({
      ok: false,
      reachable: true,
      status: 200,
      code: 'INVALID_RESPONSE',
    })
  })
})
