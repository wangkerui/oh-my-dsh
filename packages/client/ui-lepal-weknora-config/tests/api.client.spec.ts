import { afterEach, describe, expect, it, vi } from 'vitest'
import { api, WeknoraConfigApiError } from '../src/client/api.ts'
import { DEFAULT_CONFIG, type ConfigState, type ConfigValues } from '../src/contract.ts'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

function statePayload(): ConfigState {
  return {
    ok: true,
    weknoraInstalled: true,
    editable: true,
    entryId: 'weknora',
    pluginName: '@wxg-prc-cpg/dsh-weknora',
    defaults: { ...DEFAULT_CONFIG, tools: { ...DEFAULT_CONFIG.tools } },
    env: [],
    envValues: {},
    values: {
      ...DEFAULT_CONFIG,
      tools: { ...DEFAULT_CONFIG.tools },
    },
    source: { baseUrl: 'default' },
    apiKey: { present: false, source: 'none' },
  }
}

function values(): ConfigValues {
  return {
    ...DEFAULT_CONFIG,
    baseUrl: 'https://kb.example.com',
    knowledgeBaseIds: ['kb-1'],
    tools: { ...DEFAULT_CONFIG.tools, ask: false },
  }
}

function jsonBody(init: RequestInit | undefined): unknown {
  const body = init?.body
  if (typeof body !== 'string') throw new Error('expected a JSON string body')
  return JSON.parse(body)
}

describe('WeKnora configuration browser client', () => {
  it('reads state from the same-origin route', async () => {
    const fetchMock = vi.fn<(input: string, init?: RequestInit) => Promise<Response>>(async () => Response.json(statePayload()))
    vi.stubGlobal('fetch', fetchMock)
    const result = await api.state()
    expect(result.values?.baseUrl).toBe(DEFAULT_CONFIG.baseUrl)
    const call = fetchMock.mock.calls[0]!
    expect(call[0]).toBe('/weknora-config/state')
    expect(call[1]!.credentials).toBe('same-origin')
    expect(call[1]!.headers).toEqual({ Accept: 'application/json' })
  })

  it('posts complete save values and optional key actions', async () => {
    const fetchMock = vi.fn<(input: string, init?: RequestInit) => Promise<Response>>(
      async () => Response.json({ ...statePayload(), applied: true }),
    )
    vi.stubGlobal('fetch', fetchMock)
    const result = await api.save(values(), { apiKey: 'sk-new', clearApiKey: true })
    expect(result.applied).toBe(true)
    const call = fetchMock.mock.calls[0]!
    expect(call[0]).toBe('/weknora-config/save')
    expect(call[1]!.method).toBe('POST')
    expect(call[1]!.headers).toEqual({ Accept: 'application/json', 'Content-Type': 'application/json' })
    expect(jsonBody(call[1])).toMatchObject({
      ...values(),
      apiKey: 'sk-new',
      clearApiKey: true,
    })
    await api.save(values())
  })

  it('posts connection-test values with an optional key', async () => {
    const fetchMock = vi.fn<(input: string, init?: RequestInit) => Promise<Response>>(
      async () => Response.json({ ok: true, reachable: true, status: 200, ms: 3 }),
    )
    vi.stubGlobal('fetch', fetchMock)
    await api.test(values(), 'sk-test')
    await api.test(values())
    const first = jsonBody(fetchMock.mock.calls[0]![1]) as Record<string, unknown>
    const second = jsonBody(fetchMock.mock.calls[1]![1]) as Record<string, unknown>
    expect(first).toMatchObject({ baseUrl: 'https://kb.example.com', apiKey: 'sk-test' })
    expect('apiKey' in second).toBe(false)
  })

  it('turns server errors into coded API failures', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json(
      { ok: false, code: 'WEKNORA_CONFIG_INVALID', error: 'bad config' },
      { status: 400 },
    )))
    await expect(api.state()).rejects.toMatchObject({
      code: 'WEKNORA_CONFIG_INVALID',
      detail: 'bad config',
      message: 'bad config',
    })
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ ok: false, error: 'no code' }, { status: 409 })))
    await expect(api.state()).rejects.toMatchObject({ code: 'WEKNORA_CONFIG_HTTP', detail: 'no code' })
    vi.stubGlobal('fetch', vi.fn(async () => new Response('gateway', { status: 502 })))
    await expect(api.state()).rejects.toMatchObject({ code: 'WEKNORA_CONFIG_HTTP', detail: '502' })
    vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 503 })))
    await expect(api.state()).rejects.toMatchObject({ code: 'WEKNORA_CONFIG_HTTP', detail: '503' })
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ ok: false }, { status: 400 })))
    await expect(api.state()).rejects.toMatchObject({ code: 'WEKNORA_CONFIG_HTTP', detail: '400' })
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ unexpected: true }, { status: 500 })))
    await expect(api.state()).rejects.toMatchObject({ code: 'WEKNORA_CONFIG_HTTP', detail: '500' })
  })

  it('rejects malformed responses and network failures', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{', { status: 200 })))
    await expect(api.state()).rejects.toMatchObject({ code: 'WEKNORA_CONFIG_BAD_RESPONSE' })
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ unexpected: true })))
    await expect(api.state()).rejects.toMatchObject({ code: 'WEKNORA_CONFIG_BAD_RESPONSE' })
    vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 200 })))
    await expect(api.state()).rejects.toMatchObject({ code: 'WEKNORA_CONFIG_BAD_RESPONSE' })
    const unreadable = new Response(new ReadableStream({ start(controller) { controller.error(new Error('stream failed')) } }), { status: 200 })
    vi.stubGlobal('fetch', vi.fn(async () => unreadable))
    await expect(api.state()).rejects.toMatchObject({ code: 'WEKNORA_CONFIG_BAD_RESPONSE' })
    const offline = new Error('offline')
    vi.stubGlobal('fetch', vi.fn(async () => { throw offline }))
    const failure = await api.state().catch((error: unknown) => error)
    expect(failure).toBeInstanceOf(WeknoraConfigApiError)
    expect(failure).toMatchObject({ code: 'WEKNORA_CONFIG_NETWORK', cause: offline })
  })

  it('refuses the file transport before issuing a request', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    vi.stubGlobal('location', { protocol: 'file:' })
    await expect(api.state()).rejects.toMatchObject({ code: 'WEKNORA_CONFIG_UNSUPPORTED_TRANSPORT' })
    expect(fetchMock).not.toHaveBeenCalled()
  })
})
