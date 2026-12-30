import { createHash } from 'node:crypto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { credentialKey, type CredentialRecord } from '@deepseek-ai/dsh-credentials'
import { LePalAuthHost } from '../src/auth-host.ts'
import type { AuthGrant } from '../src/contract.ts'

const NOW = 1_900_000_000_000
const ISSUER = 'http://127.0.0.1:4400'
const CALLBACK_ORIGIN = 'http://127.0.0.1:43111'
const KEY = credentialKey('lepal-auth', 'account')

function json(value: unknown, status = 200): Response {
  return new Response(JSON.stringify(value), { status, headers: { 'content-type': 'application/json' } })
}

function formBody(body: BodyInit | null | undefined): URLSearchParams {
  if (body instanceof URLSearchParams) return body
  if (typeof body === 'string') return new URLSearchParams(body)
  throw new Error('expected a form request body')
}

function tokenPayload(access: string, refresh: string) {
  return {
    access_token: access,
    token_type: 'Bearer',
    expires_in: 3600,
    refresh_token: refresh,
    refresh_expires_in: 2_592_000,
    scope: 'profile',
  }
}

function storedGrant(overrides: Partial<AuthGrant> = {}): AuthGrant {
  return {
    version: 1,
    issuer: ISSUER,
    accessToken: 'stored-access-token',
    refreshToken: 'stored-refresh-token',
    accessExpiresAt: NOW + 3_600_000,
    refreshExpiresAt: NOW + 2_592_000_000,
    user: { id: 'user-1', username: 'lin.xiao', displayName: 'Lin Xiao' },
    ...overrides,
  }
}

function memoryCredentials(initial?: CredentialRecord) {
  let current = initial
  const readRecord = vi.fn(async () => current)
  const modifyRecord = vi.fn(async (
    _key: unknown,
    mutate: (value: CredentialRecord | undefined) => Promise<CredentialRecord | undefined>,
  ) => {
    const next = await mutate(current)
    if (next !== undefined) current = next
    return current
  })
  const deleteRecord = vi.fn(async () => { current = undefined })
  const provider = { readRecord, modifyRecord, deleteRecord } as never
  return {
    provider,
    readRecord,
    modifyRecord,
    deleteRecord,
    current: () => current,
    set: (record: CredentialRecord | undefined) => { current = record },
  }
}

type FetchHandler = (url: URL, init?: RequestInit) => Response | Promise<Response>

function createHarness(options: {
  initial?: CredentialRecord
  handler?: FetchHandler
  now?: () => number
  attemptTimeoutMs?: number
  webServerOrigin?: () => string
  onChanged?: (reason: string) => void
} = {}) {
  const credentials = memoryCredentials(options.initial)
  const fetchImpl = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const raw = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    const url = new URL(raw)
    if (options.handler === undefined) throw new Error(`unexpected fetch ${url.pathname}`)
    return options.handler(url, init)
  })
  const host = new LePalAuthHost({
    issuer: ISSUER,
    webServerOrigin: options.webServerOrigin ?? (() => CALLBACK_ORIGIN),
    credentials: credentials.provider,
    now: options.now ?? (() => NOW),
    fetchImpl,
    requestTimeoutMs: 2_000,
    attemptTimeoutMs: options.attemptTimeoutMs ?? 60_000,
    revokeTimeoutMs: 500,
    ...(options.onChanged === undefined ? {} : { onChanged: options.onChanged }),
  })
  return { host, credentials, fetchImpl }
}

function callbackRequest(url: string, method = 'GET') {
  return { method, url, headers: { 'accept-language': 'en-US,en;q=0.9' } } as never
}

function callbackResponse() {
  const headers: Record<string, string | number | readonly string[]> = {}
  let status = 0
  let body = ''
  const res = {
    writeHead(code: number, values: Record<string, string | number | readonly string[]> = {}) {
      status = code
      Object.assign(headers, values)
      return res
    },
    setHeader(name: string, value: string | number | readonly string[]) { headers[name.toLowerCase()] = value; return res },
    end(value?: string) { body = value ?? ''; return res },
    destroy() {},
  }
  return { res: res as never, status: () => status, body: () => body, headers }
}

function callbackPath(authorizeUrl: string, suffix: string): string {
  const url = new URL(authorizeUrl)
  const state = url.searchParams.get('state') ?? ''
  return `/lepal-auth/callback?${suffix}&state=${encodeURIComponent(state)}`
}

function exchangeCalls(fetchImpl: ReturnType<typeof vi.fn>) {
  return fetchImpl.mock.calls.map((call) => {
    const input = call[0] as string | URL | Request
    const raw = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    return { url: new URL(raw), init: call[1] as RequestInit | undefined }
  })
}

const exchangeHandler: FetchHandler = (url, init) => {
  const path = url.pathname
  if (path === '/oauth/token') return json(tokenPayload('access-1', 'refresh-1'))
  if (path === '/oauth/userinfo') {
    const headers = new Headers(init?.headers)
    if (headers.get('authorization') !== 'Bearer access-1') return json({ error: 'invalid_token' }, 401)
    return json({ sub: 'user-1', username: 'lin.xiao', displayName: 'Lin Xiao' })
  }
  if (path === '/oauth/revoke') return json({ ok: true })
  throw new Error(`unexpected ${path}`)
}

describe('LePalAuthHost browser flow', () => {
  beforeEach(() => { vi.useRealTimers() })

  it('creates a PKCE authorize URL on the local loopback callback and completes the code exchange', async () => {
    const { host, credentials, fetchImpl } = createHarness({ handler: exchangeHandler })
    const started = await host.start()
    expect(started.signedIn).toBe(false)
    expect(started.issuer).toBe(ISSUER)
    expect(started.attempt?.phase).toBe('waiting-browser')
    expect(started.attempt?.expiresAt).toBe(NOW + 60_000)
    const authorize = new URL(started.attempt?.authorizeUrl ?? '')
    expect(authorize.origin).toBe(ISSUER)
    expect(authorize.pathname).toBe('/oauth/authorize')
    expect(authorize.searchParams.get('response_type')).toBe('code')
    expect(authorize.searchParams.get('client_id')).toBe('lepal-desktop')
    expect(authorize.searchParams.get('redirect_uri')).toBe(`${CALLBACK_ORIGIN}/lepal-auth/callback`)
    expect(authorize.searchParams.get('code_challenge_method')).toBe('S256')
    expect(authorize.searchParams.get('scope')).toBe('profile')
    expect(authorize.searchParams.get('code_challenge')).toMatch(/^[A-Za-z0-9_-]{43}$/u)
    expect(started.attempt?.authorizeUrl).not.toContain('verifier')
    expect(JSON.stringify(started)).not.toContain('code_verifier')

    const res = callbackResponse()
    await host.handleCallback(callbackRequest(callbackPath(started.attempt?.authorizeUrl ?? '', 'code=good-code')), res.res)
    expect(res.status()).toBe(200)
    expect(res.body()).toContain('Signed in to LePal')
    expect(res.headers['Cache-Control']).toBe('no-store')
    const stored = credentials.current()
    expect(stored?.kind).toBe('grant')
    if (stored?.kind !== 'grant') throw new Error('missing grant')
    expect(stored.payload).toMatchObject({
      version: 1,
      issuer: ISSUER,
      accessToken: 'access-1',
      refreshToken: 'refresh-1',
      user: { id: 'user-1', username: 'lin.xiao', displayName: 'Lin Xiao' },
    })

    const calls = exchangeCalls(fetchImpl)
    const tokenCall = calls.find(call => call.url.pathname === '/oauth/token')
    const body = formBody(tokenCall?.init?.body)
    expect(tokenCall?.init?.method).toBe('POST')
    expect(body.get('grant_type')).toBe('authorization_code')
    expect(body.get('code')).toBe('good-code')
    expect(body.get('client_id')).toBe('lepal-desktop')
    expect(body.get('redirect_uri')).toBe(`${CALLBACK_ORIGIN}/lepal-auth/callback`)
    expect(createHash('sha256').update(body.get('code_verifier') ?? '').digest('base64url'))
      .toBe(authorize.searchParams.get('code_challenge'))
    const userCall = calls.find(call => call.url.pathname === '/oauth/userinfo')
    expect(new Headers(userCall?.init?.headers).get('authorization')).toBe('Bearer access-1')

    const state = await host.getState()
    expect(state).toMatchObject({
      ok: true,
      signedIn: true,
      user: { username: 'lin.xiao', displayName: 'Lin Xiao' },
      attempt: { phase: 'succeeded' },
    })
    expect(JSON.stringify(state)).not.toContain('access-1')
    expect(JSON.stringify(state)).not.toContain('refresh-1')
    host.dispose()
  })

  it('joins an active attempt and rejects mismatched state without consuming it', async () => {
    const { host, fetchImpl } = createHarness({ handler: exchangeHandler })
    const first = await host.start()
    const second = await host.start()
    expect(second.attempt?.id).toBe(first.attempt?.id)
    expect(second.attempt?.authorizeUrl).toBe(first.attempt?.authorizeUrl)
    const wrong = callbackResponse()
    await host.handleCallback(callbackRequest('/lepal-auth/callback?code=bad&state=wrong'), wrong.res)
    expect(wrong.status()).toBe(400)
    expect(fetchImpl).not.toHaveBeenCalled()
    expect((await host.getState()).attempt?.phase).toBe('waiting-browser')
    const good = callbackResponse()
    await host.handleCallback(callbackRequest(callbackPath(first.attempt?.authorizeUrl ?? '', 'code=good-code')), good.res)
    expect(good.status()).toBe(200)
    expect((await host.getState()).signedIn).toBe(true)
  })

  it('returns signed-in state without creating another attempt when already signed in', async () => {
    const { host } = createHarness({ initial: { kind: 'grant', payload: storedGrant() } })
    const state = await host.start()
    expect(state.signedIn).toBe(true)
    expect(state.attempt).toBeUndefined()
  })

  it('rejects non-GET callbacks and duplicate callbacks after a completed exchange', async () => {
    const { host, fetchImpl } = createHarness({ handler: exchangeHandler })
    const started = await host.start()
    const path = callbackPath(started.attempt?.authorizeUrl ?? '', 'code=good-code')
    const nonGet = callbackResponse()
    await host.handleCallback(callbackRequest(path, 'POST'), nonGet.res)
    expect(nonGet.status()).toBe(405)
    expect(nonGet.headers.allow).toBe('GET')
    const first = callbackResponse()
    await host.handleCallback(callbackRequest(path), first.res)
    expect(first.status()).toBe(200)
    const replay = callbackResponse()
    await host.handleCallback(callbackRequest(path), replay.res)
    expect(replay.status()).toBe(410)
    expect(replay.body()).toContain('invalid, expired, or already used')
    expect(fetchImpl).toHaveBeenCalledTimes(2)
  })

  it('cancels only the named waiting attempt and refuses its late callback', async () => {
    const { host, fetchImpl } = createHarness({ handler: exchangeHandler })
    const started = await host.start()
    const ignored = await host.cancel('another-attempt')
    expect(ignored.attempt?.phase).toBe('waiting-browser')
    const cancelled = await host.cancel(started.attempt?.id ?? '')
    expect(cancelled.signedIn).toBe(false)
    expect(cancelled.attempt).toMatchObject({ phase: 'cancelled' })
    expect(cancelled.attempt?.authorizeUrl).toBeUndefined()
    const response = callbackResponse()
    await host.handleCallback(callbackRequest(callbackPath(started.attempt?.authorizeUrl ?? '', 'code=good-code')), response.res)
    expect(response.status()).toBe(410)
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it('expires a pending attempt locally and reports a failed terminal phase', async () => {
    let now = NOW
    const { host, fetchImpl } = createHarness({ handler: exchangeHandler, now: () => now, attemptTimeoutMs: 1_000 })
    const started = await host.start()
    now += 1_001
    const response = callbackResponse()
    await host.handleCallback(callbackRequest(callbackPath(started.attempt?.authorizeUrl ?? '', 'code=good-code')), response.res)
    expect(response.status()).toBe(410)
    expect(fetchImpl).not.toHaveBeenCalled()
    expect((await host.getState()).attempt).toMatchObject({ phase: 'expired', errorCode: 'LOGIN_EXPIRED' })
  })

  it('surfaces token exchange and userinfo failures without storing a partial grant', async () => {
    const rejected = createHarness({
      handler: url => url.pathname === '/oauth/token' ? json({ error: 'invalid_grant' }, 400) : json({}, 500),
    })
    const first = await rejected.host.start()
    const rejectedResponse = callbackResponse()
    await rejected.host.handleCallback(callbackRequest(callbackPath(first.attempt?.authorizeUrl ?? '', 'code=bad')), rejectedResponse.res)
    expect(rejectedResponse.status()).toBe(400)
    expect(rejected.credentials.current()).toBeUndefined()
    expect((await rejected.host.getState()).attempt).toMatchObject({ phase: 'failed', errorCode: 'TOKEN_EXCHANGE_REJECTED' })

    const userinfo = createHarness({
      handler: url => url.pathname === '/oauth/token' ? json(tokenPayload('access-1', 'refresh-1')) : json({}, 500),
    })
    const second = await userinfo.host.start()
    const userResponse = callbackResponse()
    await userinfo.host.handleCallback(callbackRequest(callbackPath(second.attempt?.authorizeUrl ?? '', 'code=good')), userResponse.res)
    expect(userResponse.status()).toBe(400)
    expect(userinfo.credentials.current()).toBeUndefined()
    expect((await userinfo.host.getState()).attempt).toMatchObject({ phase: 'failed', errorCode: 'USERINFO_FAILED' })
  })
})

describe('LePalAuthHost token lifetime and sign-out', () => {
  it('coalesces concurrent refreshes so a rotating token is presented only once', async () => {
    let release: ((response: Response) => void) | undefined
    const gate = new Promise<Response>((resolveGate) => { release = resolveGate })
    const { host, credentials, fetchImpl } = createHarness({
      initial: { kind: 'grant', payload: storedGrant({ accessExpiresAt: NOW + 1_000 }) },
      handler: (url, init) => {
        expect(url.pathname).toBe('/oauth/token')
        expect(formBody(init?.body).get('grant_type')).toBe('refresh_token')
        return gate
      },
    })
    const first = host.getState()
    const second = host.getState()
    await vi.waitFor(() => { expect(fetchImpl).toHaveBeenCalledTimes(1) })
    release?.(json(tokenPayload('access-2', 'refresh-2')))
    const [a, b] = await Promise.all([first, second])
    expect(a.signedIn && b.signedIn).toBe(true)
    expect(fetchImpl).toHaveBeenCalledTimes(1)
    const current = credentials.current()
    expect(current?.kind).toBe('grant')
    if (current?.kind !== 'grant') throw new Error('missing refreshed grant')
    expect(current.payload).toMatchObject({
      accessToken: 'access-2',
      refreshToken: 'refresh-2',
      accessExpiresAt: NOW + 3_600_000,
      user: { username: 'lin.xiao' },
    })
    const body = formBody(fetchImpl.mock.calls[0]?.[1]?.body)
    expect(body.get('refresh_token')).toBe('stored-refresh-token')
    expect(body.get('client_id')).toBe('lepal-desktop')
  })

  it('clears the grant when the server rejects refresh and retains it on transient failures', async () => {
    const rejected = createHarness({
      initial: { kind: 'grant', payload: storedGrant({ accessExpiresAt: NOW - 1 }) },
      handler: () => json({ error: 'invalid_grant' }, 400),
    })
    expect((await rejected.host.getState()).signedIn).toBe(false)
    expect(rejected.credentials.current()).toBeUndefined()

    const unavailable = createHarness({
      initial: { kind: 'grant', payload: storedGrant({ accessExpiresAt: NOW - 1 }) },
      handler: () => { throw new TypeError('offline') },
    })
    const state = await unavailable.host.getState()
    expect(state).toMatchObject({ signedIn: true, user: { username: 'lin.xiao' } })
    expect(unavailable.credentials.current()?.kind).toBe('grant')
  })

  it('clears an expired grant locally without calling the server', async () => {
    const { host, credentials, fetchImpl } = createHarness({
      initial: { kind: 'grant', payload: storedGrant({ accessExpiresAt: NOW - 1, refreshExpiresAt: NOW - 2 }) },
    })
    expect((await host.getState()).signedIn).toBe(false)
    expect(fetchImpl).not.toHaveBeenCalled()
    expect(credentials.current()).toBeUndefined()
  })

  it('removes the local grant and best-effort revokes its refresh token on logout', async () => {
    const { host, credentials, fetchImpl } = createHarness({
      initial: { kind: 'grant', payload: storedGrant() },
      handler: (url) => {
        expect(url.pathname).toBe('/oauth/revoke')
        return json({ ok: true })
      },
    })
    const state = await host.logout()
    expect(state).toMatchObject({ signedIn: false })
    expect(state.user).toBeUndefined()
    expect(state.attempt).toBeUndefined()
    expect(credentials.current()).toBeUndefined()
    const body = formBody(fetchImpl.mock.calls[0]?.[1]?.body)
    expect(body.get('token')).toBe('stored-refresh-token')
    expect(body.get('client_id')).toBe('lepal-desktop')
  })

  it('keeps local sign-out successful when remote revocation is unreachable', async () => {
    const { host, credentials } = createHarness({
      initial: { kind: 'grant', payload: storedGrant() },
      handler: () => { throw new TypeError('offline') },
    })
    expect((await host.logout()).signedIn).toBe(false)
    expect(credentials.current()).toBeUndefined()
  })

  it('drops a grant issued for another configured auth server', async () => {
    const { host, credentials } = createHarness({
      initial: { kind: 'grant', payload: storedGrant({ issuer: 'http://127.0.0.1:4999' }) },
    })
    expect((await host.getState()).signedIn).toBe(false)
    expect(credentials.current()).toBeUndefined()
  })

  it('validates issuer and local callback origin at the configuration boundary', () => {
    const credentials = memoryCredentials()
    const options = {
      webServerOrigin: () => CALLBACK_ORIGIN,
      credentials: credentials.provider,
      requestTimeoutMs: 100,
      attemptTimeoutMs: 100,
      revokeTimeoutMs: 100,
    }
    expect(() => new LePalAuthHost({
      ...options, issuer: 'ftp://auth.example',
    })).toThrow(/issuer must be an HTTP\(S\) origin/u)
    expect(() => new LePalAuthHost({
      ...options, issuer: 'http://auth.example/path',
    })).toThrow(/issuer must be an HTTP\(S\) origin/u)
    expect(new LePalAuthHost({ ...options, issuer: 'http://auth.example/' }).issuer).toBe('http://auth.example')
    const { host } = createHarness({ webServerOrigin: () => 'https://public.example' })
    return expect(host.start()).rejects.toMatchObject({ code: 'LEPAL_AUTH_CALLBACK_UNAVAILABLE', status: 409 })
  })

  it('supports the simplified client id constant through the shared credential key', () => {
    expect(String(KEY)).toBe('lepal-auth/account')
  })

  it('returns the current access grant to in-process Host consumers without the refresh token', async () => {
    const events: string[] = []
    const { host } = createHarness({
      initial: { kind: 'grant', payload: storedGrant() },
      onChanged: reason => events.push(reason),
    })
    const grant = await host.getAccessGrant()
    expect(grant).toEqual({
      accessToken: 'stored-access-token',
      issuer: ISSUER,
      expiresAt: NOW + 3_600_000,
      user: { id: 'user-1', username: 'lin.xiao', displayName: 'Lin Xiao' },
    })
    expect(JSON.stringify(grant)).not.toContain('refresh')
    expect(events).toEqual([])
  })

  it('returns undefined for getAccessGrant when signed out', async () => {
    const { host } = createHarness()
    expect(await host.getAccessGrant()).toBeUndefined()
  })

  it('refreshes through the shared refresher once for concurrent getAccessGrant and getState', async () => {
    let release: ((response: Response) => void) | undefined
    const gate = new Promise<Response>((resolveGate) => { release = resolveGate })
    const events: string[] = []
    const { host, credentials, fetchImpl } = createHarness({
      initial: { kind: 'grant', payload: storedGrant({ accessExpiresAt: NOW + 1_000 }) },
      onChanged: reason => events.push(reason),
      handler: (url) => {
        expect(url.pathname).toBe('/oauth/token')
        return gate
      },
    })
    const grantPromise = host.getAccessGrant()
    const statePromise = host.getState()
    await vi.waitFor(() => { expect(fetchImpl).toHaveBeenCalledTimes(1) })
    release?.(json(tokenPayload('access-2', 'refresh-2')))
    const [grant, state] = await Promise.all([grantPromise, statePromise])
    expect(state.signedIn).toBe(true)
    expect(grant?.accessToken).toBe('access-2')
    expect(JSON.stringify(grant)).not.toContain('refresh-2')
    expect(fetchImpl).toHaveBeenCalledTimes(1)
    const current = credentials.current()
    if (current?.kind !== 'grant') throw new Error('missing refreshed grant')
    expect(current.payload).toMatchObject({ accessToken: 'access-2', refreshToken: 'refresh-2' })
    expect(events).toContain('refreshed')
  })

  it('distinguishes refresh rejection from a transient auth-server failure', async () => {
    const rejectedEvents: string[] = []
    const rejected = createHarness({
      initial: { kind: 'grant', payload: storedGrant({ accessExpiresAt: NOW - 1 }) },
      onChanged: reason => rejectedEvents.push(reason),
      handler: () => json({ error: 'invalid_grant' }, 400),
    })
    expect(await rejected.host.getAccessGrant()).toBeUndefined()
    expect(rejected.credentials.current()).toBeUndefined()
    expect(rejectedEvents).toContain('signed-out')

    const unavailable = createHarness({
      initial: { kind: 'grant', payload: storedGrant({ accessExpiresAt: NOW - 1 }) },
      handler: () => { throw new TypeError('offline') },
    })
    await expect(unavailable.host.getAccessGrant()).rejects.toMatchObject({
      code: 'LEPAL_AUTH_REFRESH_UNAVAILABLE',
      status: 503,
    })
    expect(unavailable.credentials.current()?.kind).toBe('grant')
  })

  it('stops returning a grant after logout and notifies change observers', async () => {
    const events: string[] = []
    const { host } = createHarness({
      initial: { kind: 'grant', payload: storedGrant() },
      onChanged: reason => events.push(reason),
      handler: () => json({ ok: true }),
    })
    await host.logout()
    expect(await host.getAccessGrant()).toBeUndefined()
    expect(events).toContain('signed-out')
  })
})
