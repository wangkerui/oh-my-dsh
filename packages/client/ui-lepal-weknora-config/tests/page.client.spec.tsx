// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { WeknoraConfigApiError, type ConfigApi } from '../src/client/api.ts'
import { WeknoraConfigPage, type WeknoraConfigPageProps } from '../src/client/Page.tsx'
import { en, type WeknoraConfigKey } from '../src/client/locales.ts'
import { DEFAULT_CONFIG, type ConfigState, type TestResult } from '../src/contract.ts'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

function translate(key: WeknoraConfigKey, params?: Record<string, unknown>): string {
  const template = en[key]
  if (params === undefined) return template
  return template.replace(/\{([a-zA-Z0-9_]+)\}/gu, (_match, name: string) => {
    const value = params[name]
    if (typeof value === 'string') return value
    if (typeof value === 'number') return String(value)
    return ''
  })
}

function state(overrides: Partial<ConfigState> = {}): ConfigState {
  return {
    ok: true,
    weknoraInstalled: true,
    editable: true,
    entryId: 'weknora',
    pluginName: '@wxg-prc-cpg/dsh-weknora',
    patchPath: '/tmp/profile/cordis.patch.yml',
    defaults: { ...DEFAULT_CONFIG, tools: { ...DEFAULT_CONFIG.tools } },
    env: [],
    envValues: {},
    values: {
      ...DEFAULT_CONFIG,
      baseUrl: 'https://kb.example.com',
      maxResults: 10,
      tools: { ...DEFAULT_CONFIG.tools },
    },
    source: { baseUrl: 'profile', maxResults: 'profile' },
    apiKey: { present: true, source: 'profile', hint: '****1234' },
    ...overrides,
  }
}

interface ApiMocks {
  state: ReturnType<typeof vi.fn>
  save: ReturnType<typeof vi.fn>
  test: ReturnType<typeof vi.fn>
}

type TestApi = ConfigApi & { mocks: ApiMocks }

function apiWith(overrides: Partial<ApiMocks> = {}): TestApi {
  const mocks: ApiMocks = {
    state: overrides.state ?? vi.fn(async () => state()),
    save: overrides.save ?? vi.fn(async () => ({ ...state(), applied: true as const })),
    test: overrides.test ?? vi.fn(async (): Promise<TestResult> => ({
      ok: true,
      reachable: true,
      status: 200,
      ms: 12,
      baseUrl: 'https://kb.example.com/api/v1',
      apiKeyPresent: true,
      count: 2,
      names: ['Alpha', 'Beta'],
    })),
  }
  const api: ConfigApi = { state: mocks.state as never, save: mocks.save as never, test: mocks.test as never }
  return { ...api, mocks }
}

function props(api: ConfigApi): WeknoraConfigPageProps {
  return { t: translate, api, close: () => {} } as never
}

describe('WeKnora configuration page', () => {
  it('loads the stored values, expands sections, and saves edited values', async () => {
    const api = apiWith()
    render(<WeknoraConfigPage {...props(api)} />)
    expect(await screen.findByDisplayValue('https://kb.example.com')).toBeTruthy()
    expect(screen.getByText('Configured ****1234')).toBeTruthy()
    expect(screen.getByText('All knowledge bases · 10 per search')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: /Search scope/ }))
    const knowledgeBases = screen.getByLabelText('Knowledge base ids') as HTMLInputElement
    fireEvent.change(knowledgeBases, { target: { value: 'kb-1, kb-2' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save and apply' }))

    await waitFor(() => { expect(api.mocks.save).toHaveBeenCalledTimes(1) })
    expect(api.mocks.save).toHaveBeenCalledWith(expect.objectContaining({
      baseUrl: 'https://kb.example.com',
      knowledgeBaseIds: ['kb-1', 'kb-2'],
      maxResults: 10,
    }), {})
    expect(await screen.findByText('Saved. The WeKnora plugin reloaded with the new configuration.')).toBeTruthy()
  })

  it('tests the connection with unsaved values and renders the probe result', async () => {
    const api = apiWith()
    render(<WeknoraConfigPage {...props(api)} />)
    await screen.findByDisplayValue('https://kb.example.com')
    fireEvent.change(screen.getByLabelText(/API key/), { target: { value: 'sk-new-0000' } })
    fireEvent.click(screen.getByRole('button', { name: 'Test connection' }))

    await waitFor(() => { expect(api.mocks.test).toHaveBeenCalledTimes(1) })
    expect(api.mocks.test).toHaveBeenCalledWith(expect.objectContaining({ baseUrl: 'https://kb.example.com' }), 'sk-new-0000')
    expect(await screen.findByText('Connection succeeded · HTTP 200 · 12 ms')).toBeTruthy()
    expect(screen.getByText('2 knowledge bases')).toBeTruthy()
    expect(screen.getByText('Knowledge bases: Alpha, Beta')).toBeTruthy()
  })

  it('shows localized probe failures', async () => {
    const api = apiWith({
      test: vi.fn(async (): Promise<TestResult> => ({ ok: false, reachable: true, status: 401, code: 'HTTP_AUTH' })),
    })
    render(<WeknoraConfigPage {...props(api)} />)
    await screen.findByDisplayValue('https://kb.example.com')
    fireEvent.click(screen.getByRole('button', { name: 'Test connection' }))
    expect(await screen.findByText('Connection failed')).toBeTruthy()
    expect(screen.getByText('HTTP 401: the API key is missing, invalid, or lacks permission.')).toBeTruthy()
    expect(api.mocks.test).toHaveBeenCalledWith(expect.any(Object), undefined)
  })

  it('submits a new key, requests clearing, and resets the form to defaults', async () => {
    const api = apiWith({
      save: vi.fn(async () => ({ ...state(), applied: true as const })),
    })
    render(<WeknoraConfigPage {...props(api)} />)
    await screen.findByDisplayValue('https://kb.example.com')
    fireEvent.change(screen.getByLabelText(/API key/), { target: { value: 'sk-new-0000' } })
    fireEvent.click(screen.getByRole('checkbox', { name: 'Clear the saved key' }))
    fireEvent.click(screen.getByRole('button', { name: 'Save and apply' }))
    await waitFor(() => { expect(api.mocks.save).toHaveBeenCalledTimes(1) })
    expect(api.mocks.save).toHaveBeenCalledWith(expect.any(Object), { apiKey: 'sk-new-0000', clearApiKey: true })

    fireEvent.click(screen.getByRole('button', { name: 'Fill defaults' }))
    expect(await screen.findByDisplayValue('http://localhost:8080/api/v1')).toBeTruthy()
  })

  it('reports a missing row, a read-only composition, and request failures', async () => {
    const missing = apiWith({
      state: vi.fn(async () => state({
        weknoraInstalled: false,
        editable: false,
        values: undefined,
        source: undefined,
        apiKey: undefined,
      })),
    })
    const { unmount } = render(<WeknoraConfigPage {...props(missing)} />)
    expect(await screen.findByText(/no active weknora plugin row/)).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Save and apply' }).hasAttribute('disabled')).toBe(true)
    unmount()

    const readOnly = apiWith({
      state: vi.fn(async () => state({ editable: false })),
    })
    const second = render(<WeknoraConfigPage {...props(readOnly)} />)
    expect(await screen.findByText(/no configEditor service/)).toBeTruthy()
    second.unmount()

    const failing = apiWith({
      state: vi.fn(async () => { throw new WeknoraConfigApiError('WEKNORA_CONFIG_NETWORK', 'offline') }),
    })
    render(<WeknoraConfigPage {...props(failing)} />)
    expect(await screen.findByText('Could not reach the local configuration route.')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Refresh' })).toBeTruthy()
  })

  it('shows a rejected save and an invalid-configuration detail', async () => {
    const api = apiWith({
      save: vi.fn(async () => {
        throw new WeknoraConfigApiError('WEKNORA_CONFIG_INVALID', 'rejected', {
          detail: 'toolPrefix must match its pattern',
        })
      }),
    })
    render(<WeknoraConfigPage {...props(api)} />)
    await screen.findByDisplayValue('https://kb.example.com')
    fireEvent.click(screen.getByRole('button', { name: 'Save and apply' }))
    expect(await screen.findByText('The configuration was rejected: toolPrefix must match its pattern')).toBeTruthy()
  })

  it('edits every field and toggles every tool before saving', async () => {
    const api = apiWith()
    render(<WeknoraConfigPage {...props(api)} />)
    await screen.findByDisplayValue('https://kb.example.com')
    fireEvent.change(screen.getByLabelText(/WeKnora address/), { target: { value: 'http://new.example.com' } })
    fireEvent.change(screen.getByLabelText(/Tenant id/), { target: { value: 'tenant-new' } })
    fireEvent.click(screen.getByRole('button', { name: /Search scope/ }))
    fireEvent.change(screen.getByLabelText('Knowledge base ids'), { target: { value: 'kb-9' } })
    fireEvent.change(screen.getByLabelText('Agent id'), { target: { value: 'agent-9' } })
    fireEvent.change(screen.getByLabelText('Results per search'), { target: { value: '3' } })
    fireEvent.change(screen.getByLabelText('Chunk character limit'), { target: { value: '500' } })
    fireEvent.click(screen.getByRole('button', { name: /Tools/ }))
    fireEvent.change(screen.getByLabelText('Tool name prefix'), { target: { value: 'kb' } })
    const citation = screen.getByLabelText('Citation URLs')
    fireEvent.change(citation, { target: { value: 'public' } })
    fireEvent.change(citation, { target: { value: 'handle' } })
    fireEvent.change(citation, { target: { value: 'public' } })
    fireEvent.change(screen.getByLabelText('Search timeout (ms)'), { target: { value: '4000' } })
    fireEvent.change(screen.getByLabelText('Answer timeout (ms)'), { target: { value: '5000' } })
    const toolNames = ['list_knowledge_bases', 'search', 'read_document', 'ask']
    for (const name of toolNames) fireEvent.click(screen.getByRole('checkbox', { name }))
    for (const name of toolNames) fireEvent.click(screen.getByRole('checkbox', { name }))
    fireEvent.click(screen.getByRole('button', { name: 'Save and apply' }))
    await waitFor(() => { expect(api.mocks.save).toHaveBeenCalledTimes(1) })
    expect(api.mocks.save).toHaveBeenCalledWith(expect.objectContaining({
      baseUrl: 'http://new.example.com',
      tenantId: 'tenant-new',
      knowledgeBaseIds: ['kb-9'],
      agentId: 'agent-9',
      maxResults: 3,
      maxChunkChars: 500,
      toolPrefix: 'kb',
      resourceUrls: 'public',
      requestTimeoutMs: 4000,
      chatTimeoutMs: 5000,
    }), {})
  })

  it('refreshes from the Host and shows environment sources without a patch path', async () => {
    const envState = state({
      source: { baseUrl: 'env' },
      env: ['WEKNORA_BASE_URL'],
      envValues: { baseUrl: 'https://env.example.com' },
      apiKey: { present: true, source: 'env' },
    })
    delete envState.patchPath
    const api = apiWith({ state: vi.fn(async () => envState) })
    render(<WeknoraConfigPage {...props(api)} />)
    expect(await screen.findAllByText('From environment')).toHaveLength(2)
    expect(screen.getByText(/Environment variables set: WEKNORA_BASE_URL/)).toBeTruthy()
    expect(screen.queryByText(/Written to/)).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }))
    await waitFor(() => { expect(api.mocks.state).toHaveBeenCalledTimes(2) })
  })

  it('localizes each configuration request failure code', async () => {
    const cases: Array<{ cause: unknown; match: string | RegExp }> = [
      { cause: new WeknoraConfigApiError('WEKNORA_CONFIG_UNSUPPORTED_TRANSPORT', 'x'), match: translate('fileMode') },
      { cause: new WeknoraConfigApiError('WEKNORA_CONFIG_NETWORK', 'x'), match: translate('networkError') },
      { cause: new WeknoraConfigApiError('WEKNORA_CONFIG_BAD_RESPONSE', 'x'), match: translate('badResponse') },
      { cause: new WeknoraConfigApiError('WEKNORA_CONFIG_ENTRY_MISSING', 'x'), match: translate('notInstalled') },
      { cause: new WeknoraConfigApiError('WEKNORA_CONFIG_EDITOR_UNAVAILABLE', 'x'), match: translate('notEditable') },
      {
        cause: new WeknoraConfigApiError('WEKNORA_CONFIG_INVALID', 'x', { detail: 'detail' }),
        match: 'The configuration was rejected: detail',
      },
      { cause: new WeknoraConfigApiError('WEKNORA_CONFIG_INVALID', 'x'), match: /^The configuration was rejected/ },
      {
        cause: new WeknoraConfigApiError('WEKNORA_CONFIG_APPLY_FAILED', 'x', { detail: 'detail' }),
        match: 'The new configuration was not applied: detail',
      },
      { cause: new WeknoraConfigApiError('WEKNORA_CONFIG_APPLY_FAILED', 'x'), match: /^The new configuration was not applied/ },
      { cause: new WeknoraConfigApiError('WEKNORA_CONFIG_HTTP', 'x'), match: translate('requestFailed') },
      { cause: new WeknoraConfigApiError('OTHER', 'x', { detail: 'detail' }), match: 'detail' },
      { cause: new WeknoraConfigApiError('OTHER', 'x'), match: translate('requestFailed') },
      { cause: new Error('plain'), match: translate('requestFailed') },
    ]
    for (const { cause, match } of cases) {
      const api = apiWith({ state: vi.fn(async () => { throw cause }) })
      const view = render(<WeknoraConfigPage {...props(api)} />)
      expect(await view.findByText(match)).toBeTruthy()
      view.unmount()
    }
  })

  it('localizes every connection probe failure code', async () => {
    const cases: Array<{ result: TestResult; match: string | RegExp }> = [
      { result: { ok: false, code: 'HTTP_AUTH' }, match: /^HTTP :/ },
      { result: { ok: false, status: 401, code: 'HTTP_AUTH' }, match: 'HTTP 401: the API key is missing, invalid, or lacks permission.' },
      { result: { ok: false, code: 'HTTP_STATUS' }, match: /^HTTP :/ },
      { result: { ok: false, status: 500, detail: 'boom', code: 'HTTP_STATUS' }, match: 'HTTP 500: boom' },
      { result: { ok: false, code: 'INVALID_RESPONSE' }, match: translate('probeNoJson') },
      { result: { ok: false, code: 'TIMEOUT' }, match: translate('probeTimeout') },
      { result: { ok: false, code: 'UNKNOWN_CODE', detail: 'tail' }, match: 'Request failed (UNKNOWN_CODE): tail' },
      { result: { ok: false, code: 'UNKNOWN_CODE' }, match: /^Request failed \(UNKNOWN_CODE\)/ },
      { result: { ok: false }, match: /^Request failed \(UNKNOWN\)/ },
      { result: { ok: true }, match: /^Connection succeeded/ },
      { result: { ok: true, status: 200, ms: 4, count: 0, names: [] }, match: /^Connection succeeded/ },
      {
        result: { ok: true, status: 200, ms: 4, count: 1, names: ['One'] },
        match: 'Knowledge bases: One',
      },
    ]
    for (const { result, match } of cases) {
      const api = apiWith({ test: vi.fn(async () => result) })
      const view = render(<WeknoraConfigPage {...props(api)} />)
      await screen.findByDisplayValue('https://kb.example.com')
      fireEvent.click(screen.getByRole('button', { name: 'Test connection' }))
      expect(await view.findByText(match)).toBeTruthy()
      view.unmount()
    }
  })

  it('shows a connection-test rejection and retries a failed load', async () => {
    const failingTest = apiWith({
      test: vi.fn(async () => { throw new WeknoraConfigApiError('WEKNORA_CONFIG_NETWORK', 'offline') }),
    })
    const first = render(<WeknoraConfigPage {...props(failingTest)} />)
    await screen.findByDisplayValue('https://kb.example.com')
    fireEvent.click(screen.getByRole('button', { name: 'Test connection' }))
    expect(await screen.findByText('Could not reach the local configuration route.')).toBeTruthy()
    first.unmount()

    const failingLoad = apiWith({
      state: vi.fn(async () => { throw new WeknoraConfigApiError('WEKNORA_CONFIG_BAD_RESPONSE', 'bad') }),
    })
    render(<WeknoraConfigPage {...props(failingLoad)} />)
    expect(await screen.findByText('The local configuration route returned an unexpected response.')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }))
    await waitFor(() => { expect(failingLoad.mocks.state).toHaveBeenCalledTimes(2) })
  })

  it('falls back to defaults when a numeric field is not a positive number', async () => {
    const api = apiWith()
    render(<WeknoraConfigPage {...props(api)} />)
    await screen.findByDisplayValue('https://kb.example.com')
    fireEvent.click(screen.getByRole('button', { name: /Search scope/ }))
    fireEvent.change(screen.getByLabelText('Results per search'), { target: { value: 'not-a-number' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save and apply' }))
    await waitFor(() => { expect(api.mocks.save).toHaveBeenCalledTimes(1) })
    expect(api.mocks.save).toHaveBeenCalledWith(expect.objectContaining({ maxResults: 8 }), {})
  })
})
