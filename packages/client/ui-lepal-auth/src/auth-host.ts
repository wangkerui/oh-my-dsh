/** Local LePal auth state, PKCE sign-in attempt, callback exchange, and token lifetime. */
import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { credentialKey, type CredentialProvider, type CredentialRecord } from '@deepseek-ai/dsh-credentials'
import { HarnessError } from '@deepseek-ai/dsh-error'
import {
  LEPAL_AUTH_CALLBACK_PATH,
  LEPAL_AUTH_CLIENT_ID,
  authGrantSchema,
  authStateSchema,
  pointsStateSchema,
  tokenResponseSchema,
  userInfoSchema,
  type AuthAttempt,
  type AuthGrant,
  type AuthState,
  type AuthUser,
  type LePalAccessGrant,
  type LePalAuthChangeReason,
  type PointsState,
  type TokenResponse,
} from './contract.ts'
import { LePalAuthRouteError } from './errors.ts'
import { callbackCopy } from './locales/callback.ts'

const CREDENTIAL_KEY = credentialKey('lepal-auth', 'account')
const REFRESH_SKEW_MS = 30_000
const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]'])

type AttemptPhase = AuthAttempt['phase']

interface PendingAttempt {
  view: AuthAttempt
  verifier: string
  redirectUri: string
  state: string
  expiresAt: number
  controller: AbortController
  timer: ReturnType<typeof setTimeout> | undefined
}

type RefreshOutcome =
  | { kind: 'grant'; grant: AuthGrant }
  | { kind: 'signed-out'; code: string }
  | { kind: 'reread' }
  | { kind: 'unavailable' }

type CallbackErrorCode =
  | 'ACCESS_DENIED'
  | 'AUTH_SERVER_ERROR'
  | 'CALLBACK_INVALID'
  | 'TOKEN_EXCHANGE_FAILED'
  | 'TOKEN_EXCHANGE_REJECTED'
  | 'USERINFO_FAILED'
  | 'CALLBACK_CANCELLED'

class CallbackFailure extends Error {
  constructor(readonly errorCode: CallbackErrorCode) {
    super(errorCode)
    this.name = 'CallbackFailure'
  }
}

/** Deployment choices consumed by the Host auth controller. */
export interface LePalAuthHostOptions {
  /** Browser-facing LePal auth server origin. */
  issuer: string
  /** Browser-accessible origin of the local LePal Host callback listener. */
  webServerOrigin: () => string
  /** Durably stores the local grant; never exposed to the browser client. */
  credentials: CredentialProvider
  /** Clock override for tests. */
  now?: () => number
  /** Fetch implementation for tests. */
  fetchImpl?: typeof fetch
  /** Deadline for token, userinfo, and callback requests. */
  requestTimeoutMs: number
  /** Lifetime of one pending browser sign-in attempt. */
  attemptTimeoutMs: number
  /** Deadline for best-effort remote revocation during local sign-out. */
  revokeTimeoutMs: number
  /** Optional observer notified after the local authorization changes. */
  onChanged?: (reason: LePalAuthChangeReason) => void
}

function normalizeIssuer(raw: string): string {
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    throw new Error('ui-lepal-auth: issuer must be an absolute HTTP(S) origin')
  }
  if (!(url.protocol === 'https:' || url.protocol === 'http:')
    || url.username !== '' || url.password !== ''
    || url.pathname !== '/' || url.search !== '' || url.hash !== '') {
    throw new Error('ui-lepal-auth: issuer must be an HTTP(S) origin without credentials, path, query, or fragment')
  }
  return url.origin
}

function normalizeCallbackOrigin(raw: string): string {
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    throw new LePalAuthRouteError('The local callback origin is invalid.', 'LEPAL_AUTH_CALLBACK_UNAVAILABLE', 409)
  }
  if (!['http:', 'https:'].includes(url.protocol) || !LOOPBACK_HOSTS.has(url.hostname)
    || url.username !== '' || url.password !== '' || url.pathname !== '/' || url.search !== '' || url.hash !== '') {
    throw new LePalAuthRouteError(
      'Browser sign-in needs a loopback HTTP callback. Use a loopback Web or Desktop Host.',
      'LEPAL_AUTH_CALLBACK_UNAVAILABLE',
      409,
    )
  }
  return url.origin
}

function safeEqualText(left: string, right: string): boolean {
  const a = Buffer.from(left, 'utf8')
  const b = Buffer.from(right, 'utf8')
  return a.length === b.length && a.length > 0 && timingSafeEqual(a, b)
}

function callbackLocale(header: string | string[] | undefined): 'en' | 'zh' {
  const value = Array.isArray(header) ? header.join(',') : header ?? ''
  return /^\s*zh(?:-|,|;|\s|$)/iu.test(value) ? 'zh' : 'en'
}

function sendCallbackPage(
  res: ServerResponse,
  status: number,
  locale: 'en' | 'zh',
  tone: 'success' | 'error',
  message: string,
): void {
  const nonce = randomBytes(16).toString('base64url')
  const copy = callbackCopy[locale]
  const title = tone === 'success' ? copy.successTitle : copy.failureTitle
  const mark = tone === 'success'
    ? '<span class="mark ok" aria-hidden="true"></span>'
    : '<span class="mark bad" aria-hidden="true"></span>'
  const html = [
    '<!doctype html>',
    `<html lang="${locale === 'zh' ? 'zh-CN' : 'en'}">`,
    '<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">',
    `<meta name="color-scheme" content="light dark"><title>${title}</title>`,
    `<style nonce="${nonce}">`,
    ':root{color-scheme:light dark;--bg:#f4f7fb;--card:#fff;--ink:#142033;--muted:#617089;--line:#dbe3ef;--ok:#16a36a;--bad:#c24141}',
    '@media (prefers-color-scheme:dark){:root{--bg:#0c1220;--card:#131c2e;--ink:#eef3fb;--muted:#9ca9be;--line:#2c3a53;--ok:#3ddc97;--bad:#ff9aa4}}',
    '*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;padding:24px;background:var(--bg);color:var(--ink);font-family:"Segoe UI","Microsoft YaHei UI",system-ui,sans-serif}',
    'main{width:min(100%,420px);padding:36px 32px;border:1px solid var(--line);border-radius:22px;background:var(--card);box-shadow:0 20px 55px rgba(30,52,92,.12);text-align:center}',
    'h1{margin:16px 0 8px;font-size:22px;line-height:30px;font-weight:650}p{margin:0;color:var(--muted);font-size:14px;line-height:23px}',
    '.mark{display:inline-block;width:48px;height:48px;border-radius:50%;position:relative}.ok{background:color-mix(in srgb,var(--ok) 18%,transparent)}.bad{background:color-mix(in srgb,var(--bad) 18%,transparent)}',
    '.ok::after{content:"";position:absolute;left:17px;top:10px;width:11px;height:20px;border-right:2.5px solid var(--ok);border-bottom:2.5px solid var(--ok);transform:rotate(42deg)}',
    '.bad::before,.bad::after{content:"";position:absolute;left:23px;top:12px;width:2.5px;height:23px;border-radius:2px;background:var(--bad);transform:rotate(45deg)}.bad::after{transform:rotate(-45deg)}',
    '</style></head>',
    `<body><main>${mark}<h1>${title}</h1><p>${message}</p></main></body></html>`,
  ].join('')
  res.writeHead(status, {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Security-Policy': `default-src 'none'; style-src 'nonce-${nonce}'; base-uri 'none'; frame-ancestors 'none'`,
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
  })
  res.end(html)
}

function clearedAttempt(attempt: PendingAttempt, phase: AttemptPhase, errorCode?: string): void {
  attempt.verifier = ''
  attempt.state = ''
  attempt.redirectUri = ''
  attempt.view = {
    id: attempt.view.id,
    phase,
    ...(attempt.view.expiresAt === undefined ? {} : { expiresAt: attempt.view.expiresAt }),
    ...(errorCode === undefined ? {} : { errorCode }),
  }
}

/** Host-owned browser sign-in controller for one LePal process. */
export class LePalAuthHost {
  /** Normalized browser-facing origin of the configured auth server. */
  readonly issuer: string
  private readonly webServerOrigin: () => string
  private readonly credentials: CredentialProvider
  private readonly now: () => number
  private readonly fetchImpl: typeof fetch
  private readonly requestTimeoutMs: number
  private readonly attemptTimeoutMs: number
  private readonly revokeTimeoutMs: number
  private readonly onChanged: ((reason: LePalAuthChangeReason) => void) | undefined
  private attempt: PendingAttempt | undefined
  private refreshing: { refreshToken: string; promise: Promise<RefreshOutcome> } | undefined
  private mutation: Promise<void> = Promise.resolve()
  private disposed = false

  /** @param options - auth server, local callback origin, credential store, and deadlines. */
  constructor(options: LePalAuthHostOptions) {
    this.issuer = normalizeIssuer(options.issuer)
    this.webServerOrigin = options.webServerOrigin
    this.credentials = options.credentials
    this.now = options.now ?? Date.now
    this.fetchImpl = options.fetchImpl ?? ((input, init) => fetch(input, init))
    this.requestTimeoutMs = options.requestTimeoutMs
    this.attemptTimeoutMs = options.attemptTimeoutMs
    this.revokeTimeoutMs = options.revokeTimeoutMs
    this.onChanged = options.onChanged
  }

  private notify(reason: LePalAuthChangeReason): void {
    if (this.onChanged === undefined) return
    try {
      this.onChanged(reason)
    } catch (error) {
      // Change observers must not alter authorization outcomes.
      void error
    }
  }

  private async locked<T>(task: () => Promise<T>): Promise<T> {
    const run = async (): Promise<T> => task()
    const result = this.mutation.then(run, run)
    this.mutation = result.then(() => undefined, () => undefined)
    return result
  }

  private snapshot(grant: AuthGrant | undefined): AuthState {
    return authStateSchema.parse({
      ok: true,
      signedIn: grant !== undefined,
      issuer: this.issuer,
      ...(grant === undefined ? {} : { user: grant.user }),
      ...(this.attempt === undefined ? {} : { attempt: this.attempt.view }),
    })
  }

  private async readRawRecord(): Promise<CredentialRecord | undefined> {
    try {
      return await this.credentials.readRecord(CREDENTIAL_KEY)
    } catch (error) {
      throw new LePalAuthRouteError('Could not read the local LePal credential.', 'LEPAL_AUTH_CREDENTIAL_READ_FAILED', 500, { cause: error })
    }
  }

  private async readGrant(): Promise<AuthGrant | undefined> {
    const record = await this.readRawRecord()
    if (record === undefined) return undefined
    if (record.kind !== 'grant') {
      throw new LePalAuthRouteError('The local LePal credential has an unexpected kind.', 'LEPAL_AUTH_STORAGE_CORRUPT', 500)
    }
    const parsed = authGrantSchema.safeParse(record.payload)
    if (!parsed.success) {
      throw new LePalAuthRouteError('The local LePal credential cannot be read.', 'LEPAL_AUTH_STORAGE_CORRUPT', 500, { cause: parsed.error })
    }
    if (parsed.data.issuer !== this.issuer) {
      try {
        await this.credentials.deleteRecord(CREDENTIAL_KEY)
      } catch (error) {
        throw new LePalAuthRouteError('Could not clear a LePal credential for another auth server.', 'LEPAL_AUTH_CREDENTIAL_WRITE_FAILED', 500, { cause: error })
      }
      this.notify('signed-out')
      return undefined
    }
    return parsed.data
  }

  private async clearGrantIfMatching(refreshToken: string): Promise<void> {
    await this.locked(async () => {
      const record = await this.readRawRecord()
      if (record?.kind !== 'grant') return
      const parsed = authGrantSchema.safeParse(record.payload)
      if (!parsed.success || parsed.data.refreshToken !== refreshToken) return
      try {
        await this.credentials.deleteRecord(CREDENTIAL_KEY)
      } catch (error) {
        throw new LePalAuthRouteError('Could not clear the expired LePal credential.', 'LEPAL_AUTH_CREDENTIAL_WRITE_FAILED', 500, { cause: error })
      }
      this.notify('signed-out')
    })
  }

  private async ensureFresh(grant: AuthGrant): Promise<RefreshOutcome> {
    if (grant.refreshExpiresAt !== undefined && this.now() >= grant.refreshExpiresAt) {
      await this.clearGrantIfMatching(grant.refreshToken)
      return { kind: 'signed-out', code: 'SESSION_EXPIRED' }
    }
    if (this.refreshing?.refreshToken === grant.refreshToken) return this.refreshing.promise
    const promise = this.performRefresh(grant).finally(() => {
      if (this.refreshing?.promise === promise) this.refreshing = undefined
    })
    this.refreshing = { refreshToken: grant.refreshToken, promise }
    return promise
  }

  private async performRefresh(grant: AuthGrant): Promise<RefreshOutcome> {
    let response: Response
    try {
      response = await this.fetchImpl(new URL('/oauth/token', this.issuer), {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: new URLSearchParams({
          grant_type: 'refresh_token',
          refresh_token: grant.refreshToken,
          client_id: LEPAL_AUTH_CLIENT_ID,
        }),
        signal: AbortSignal.timeout(this.requestTimeoutMs),
      })
    } catch {
      return { kind: 'unavailable' }
    }
    const text = await response.text().catch(() => '')
    if (!response.ok) {
      let body: unknown = undefined
      try {
        body = JSON.parse(text)
      } catch (_invalidJson) {
        // A non-JSON error response leaves the stored grant in place for a later retry.
      }
      const rejected = typeof body === 'object' && body !== null && 'error' in body && body.error === 'invalid_grant'
      if (response.status === 400 && rejected) {
        await this.clearGrantIfMatching(grant.refreshToken)
        return { kind: 'signed-out', code: 'REFRESH_REJECTED' }
      }
      return { kind: 'unavailable' }
    }
    let raw: unknown
    try {
      raw = JSON.parse(text)
    } catch {
      return { kind: 'unavailable' }
    }
    const parsed = tokenResponseSchema.safeParse(raw)
    if (!parsed.success) return { kind: 'unavailable' }
    const token = parsed.data
    const now = this.now()
    const next: AuthGrant = {
      version: 1,
      issuer: this.issuer,
      accessToken: token.access_token,
      refreshToken: token.refresh_token,
      accessExpiresAt: now + token.expires_in * 1000,
      ...(token.refresh_expires_in === undefined ? {} : { refreshExpiresAt: now + token.refresh_expires_in * 1000 }),
      user: grant.user,
    }
    const outcome = await this.commitRefreshedGrant(grant, next)
    if (outcome.kind === 'grant') this.notify('refreshed')
    return outcome
  }

  private async commitRefreshedGrant(expected: AuthGrant, next: AuthGrant): Promise<RefreshOutcome> {
    return this.locked(async () => {
      let written: CredentialRecord | undefined
      try {
        written = await this.credentials.modifyRecord(CREDENTIAL_KEY, (current) => {
          if (current?.kind !== 'grant') return Promise.resolve(undefined)
          const parsed = authGrantSchema.safeParse(current.payload)
          if (!parsed.success || parsed.data.issuer !== this.issuer || parsed.data.refreshToken !== expected.refreshToken) {
            return Promise.resolve(undefined)
          }
          return Promise.resolve({ kind: 'grant', payload: next })
        })
      } catch (error) {
        throw new LePalAuthRouteError('Could not store the refreshed LePal credential.', 'LEPAL_AUTH_CREDENTIAL_WRITE_FAILED', 500, { cause: error })
      }
      if (written?.kind !== 'grant') return { kind: 'reread' }
      const parsed = authGrantSchema.safeParse(written.payload)
      return parsed.success && parsed.data.refreshToken === next.refreshToken
        ? { kind: 'grant', grant: parsed.data }
        : { kind: 'reread' }
    })
  }

  /**
   * Read local sign-in state, refreshing an access token shortly before expiry.
   * @returns safe account state without credentials or PKCE secrets.
   */
  async getState(): Promise<AuthState> {
    let grant = await this.readGrant()
    if (grant !== undefined && this.now() >= grant.accessExpiresAt - REFRESH_SKEW_MS) {
      const outcome = await this.ensureFresh(grant)
      if (outcome.kind === 'signed-out') {
        return authStateSchema.parse({
          ok: true,
          signedIn: false,
          issuer: this.issuer,
          ...(this.attempt === undefined ? {} : { attempt: this.attempt.view }),
        })
      }
      if (outcome.kind === 'grant') grant = outcome.grant
      else if (outcome.kind === 'reread') grant = await this.readGrant()
    }
    return this.snapshot(grant)
  }

  /**
   * Return the current access grant for in-process Host consumers such as
   * bundled plugins. Refreshes through the same serialized refresher as
   * {@link getState} shortly before expiry. Never expose this method or its
   * result to the browser.
   * @returns access token, expiry and client-safe user, or undefined when signed out.
   * @throws {LePalAuthRouteError} code `LEPAL_AUTH_REFRESH_UNAVAILABLE` when the auth server cannot refresh a still-valid grant.
   */
  async getAccessGrant(): Promise<LePalAccessGrant | undefined> {
    let grant = await this.readGrant()
    if (grant === undefined) return undefined
    if (this.now() >= grant.accessExpiresAt - REFRESH_SKEW_MS) {
      const outcome = await this.ensureFresh(grant)
      if (outcome.kind === 'signed-out') {
        this.notify('signed-out')
        return undefined
      }
      if (outcome.kind === 'grant') {
        grant = outcome.grant
      } else if (outcome.kind === 'reread') {
        grant = await this.readGrant()
        if (grant === undefined) return undefined
      } else {
        throw new LePalAuthRouteError(
          'The LePal authorization could not be refreshed.',
          'LEPAL_AUTH_REFRESH_UNAVAILABLE',
          503,
        )
      }
    }
    return {
      accessToken: grant.accessToken,
      issuer: grant.issuer,
      expiresAt: grant.accessExpiresAt,
      user: grant.user,
    }
  }

  /**
   * Read the signed-in user's total through the unified LePal portal using the
   * stored OAuth access token. The token never reaches the browser client.
   * @returns points summary and the web details URL, or a signed-out placeholder.
   */
  async getPoints(): Promise<PointsState> {
    const detailsUrl = `${this.issuer}/skills/points`
    let grant = await this.readGrant()
    if (grant !== undefined && this.now() >= grant.accessExpiresAt - REFRESH_SKEW_MS) {
      const outcome = await this.ensureFresh(grant)
      if (outcome.kind === 'grant') grant = outcome.grant
      else if (outcome.kind === 'reread') grant = await this.readGrant()
      else grant = undefined
    }
    if (grant === undefined) return pointsStateSchema.parse({ ok: true, signedIn: false, balance: 0, detailsUrl, updatedAt: null })
    let response: Response
    try {
      response = await this.fetchImpl(new URL('/portal-api/points/me?limit=1', this.issuer), {
        headers: { accept: 'application/json', authorization: `Bearer ${grant.accessToken}` },
        signal: AbortSignal.timeout(Math.min(this.requestTimeoutMs, 8_000)),
      })
    } catch (cause) {
      throw new LePalAuthRouteError('Could not read LePal points.', 'LEPAL_POINTS_FAILED', 502, { cause })
    }
    if (!response.ok) throw new LePalAuthRouteError('Could not read LePal points.', 'LEPAL_POINTS_FAILED', 502)
    let body: unknown
    try { body = await response.json() } catch (cause) {
      throw new LePalAuthRouteError('LePal returned invalid points data.', 'LEPAL_POINTS_INVALID', 502, { cause })
    }
    const account = (body as { account?: { balance?: unknown; updatedAt?: unknown } } | null)?.account
    if (typeof account?.balance !== 'number' || !Number.isInteger(account.balance) || account.balance < 0) {
      throw new LePalAuthRouteError('LePal returned invalid points data.', 'LEPAL_POINTS_INVALID', 502)
    }
    return pointsStateSchema.parse({
      ok: true, signedIn: true, balance: account.balance,
      detailsUrl, updatedAt: typeof account.updatedAt === 'string' ? account.updatedAt : null,
    })
  }

  private clearTimer(attempt: PendingAttempt): void {
    if (attempt.timer === undefined) return
    clearTimeout(attempt.timer)
    attempt.timer = undefined
  }

  private settle(attempt: PendingAttempt, phase: AttemptPhase, errorCode?: string): void {
    if (this.attempt !== attempt) return
    this.clearTimer(attempt)
    clearedAttempt(attempt, phase, errorCode)
    attempt.controller.abort()
  }

  /**
   * Join an active attempt or create a new PKCE browser authorization request.
   * @returns snapshot containing the browser URL while a sign-in is pending.
   */
  async start(): Promise<AuthState> {
    if (this.disposed) throw new LePalAuthRouteError('The LePal auth plugin is disposed.', 'LEPAL_AUTH_CALLBACK_UNAVAILABLE', 503)
    const existing = await this.getState()
    if (existing.signedIn) return existing
    if (this.attempt !== undefined && (this.attempt.view.phase === 'waiting-browser' || this.attempt.view.phase === 'exchanging')) {
      return existing
    }
    const callbackOrigin = normalizeCallbackOrigin(this.webServerOrigin())
    const redirectUri = `${callbackOrigin}${LEPAL_AUTH_CALLBACK_PATH}`
    const verifier = randomBytes(48).toString('base64url')
    const challenge = createHash('sha256').update(verifier).digest('base64url')
    const state = randomBytes(32).toString('base64url')
    const authorizeUrl = new URL('/oauth/authorize', this.issuer)
    authorizeUrl.searchParams.set('response_type', 'code')
    authorizeUrl.searchParams.set('client_id', LEPAL_AUTH_CLIENT_ID)
    authorizeUrl.searchParams.set('redirect_uri', redirectUri)
    authorizeUrl.searchParams.set('state', state)
    authorizeUrl.searchParams.set('code_challenge', challenge)
    authorizeUrl.searchParams.set('code_challenge_method', 'S256')
    authorizeUrl.searchParams.set('scope', 'profile')
    const now = this.now()
    const expiresAt = now + this.attemptTimeoutMs
    const attempt: PendingAttempt = {
      view: { id: randomUUID(), phase: 'waiting-browser', authorizeUrl: authorizeUrl.href, expiresAt },
      verifier,
      redirectUri,
      state,
      expiresAt,
      controller: new AbortController(),
      timer: undefined,
    }
    attempt.timer = setTimeout(() => {
      if (this.attempt === attempt && attempt.view.phase === 'waiting-browser') {
        this.settle(attempt, 'expired', 'LOGIN_EXPIRED')
      }
    }, Math.max(1, this.attemptTimeoutMs))
    attempt.timer.unref()
    this.attempt = attempt
    return this.snapshot(undefined)
  }

  /**
   * Cancel the named waiting attempt. Exchanging attempts are left to finish.
   * @param attemptId - attempt id from the local state.
   * @returns state after cancellation or the current state.
   */
  async cancel(attemptId: string): Promise<AuthState> {
    const attempt = this.attempt
    if (attempt?.view.id === attemptId && attempt.view.phase === 'waiting-browser') {
      this.clearTimer(attempt)
      clearedAttempt(attempt, 'cancelled')
      attempt.controller.abort()
      attempt.verifier = ''
      attempt.state = ''
      attempt.redirectUri = ''
    }
    return this.getState()
  }

  /**
   * Remove the local grant, abort the pending attempt, and best-effort revoke remotely.
   * @returns signed-out state.
   */
  async logout(): Promise<AuthState> {
    const attempt = this.attempt
    this.attempt = undefined
    if (attempt !== undefined) {
      this.clearTimer(attempt)
      attempt.controller.abort()
      attempt.verifier = ''
      attempt.state = ''
      attempt.redirectUri = ''
    }
    let refreshToken: string | undefined
    await this.locked(async () => {
      const record = await this.readRawRecord()
      if (record?.kind === 'grant') {
        const parsed = authGrantSchema.safeParse(record.payload)
        if (parsed.success) refreshToken = parsed.data.refreshToken
      }
      if (record !== undefined) {
        try {
          await this.credentials.deleteRecord(CREDENTIAL_KEY)
        } catch (error) {
          throw new LePalAuthRouteError('Could not remove the local LePal credential.', 'LEPAL_AUTH_CREDENTIAL_WRITE_FAILED', 500, { cause: error })
        }
      }
    })
    if (refreshToken !== undefined) await this.revokeRemote(refreshToken)
    this.notify('signed-out')
    return this.getState()
  }

  private async revokeRemote(refreshToken: string): Promise<void> {
    try {
      await this.sendRevocation(refreshToken)
    } catch (_unavailable) {
      // Local sign-out has already committed; a failed remote revocation never restores credentials.
    }
  }

  private async sendRevocation(refreshToken: string): Promise<void> {
    const response = await this.fetchImpl(new URL('/oauth/revoke', this.issuer), {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({
        token: refreshToken,
        token_type_hint: 'refresh_token',
        client_id: LEPAL_AUTH_CLIENT_ID,
      }),
      signal: AbortSignal.timeout(this.revokeTimeoutMs),
    })
    await response.text()
  }

  private async exchangeForGrant(attempt: PendingAttempt, code: string): Promise<AuthGrant> {
    const signal = AbortSignal.any([attempt.controller.signal, AbortSignal.timeout(this.requestTimeoutMs)])
    let tokenResponse: Response
    try {
      tokenResponse = await this.fetchImpl(new URL('/oauth/token', this.issuer), {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: new URLSearchParams({
          grant_type: 'authorization_code',
          code,
          redirect_uri: attempt.redirectUri,
          client_id: LEPAL_AUTH_CLIENT_ID,
          code_verifier: attempt.verifier,
        }),
        signal,
      })
    } catch {
      if (attempt.controller.signal.aborted) throw new CallbackFailure('CALLBACK_CANCELLED')
      throw new CallbackFailure('TOKEN_EXCHANGE_FAILED')
    }
    const tokenText = await tokenResponse.text().catch(() => '')
    if (!tokenResponse.ok) throw new CallbackFailure('TOKEN_EXCHANGE_REJECTED')
    let tokenRaw: unknown
    try {
      tokenRaw = JSON.parse(tokenText)
    } catch {
      throw new CallbackFailure('TOKEN_EXCHANGE_FAILED')
    }
    const tokenParsed = tokenResponseSchema.safeParse(tokenRaw)
    if (!tokenParsed.success) throw new CallbackFailure('TOKEN_EXCHANGE_FAILED')
    const token: TokenResponse = tokenParsed.data
    let userResponse: Response
    try {
      userResponse = await this.fetchImpl(new URL('/oauth/userinfo', this.issuer), {
        method: 'GET',
        headers: { Accept: 'application/json', Authorization: `Bearer ${token.access_token}` },
        signal: AbortSignal.any([attempt.controller.signal, AbortSignal.timeout(this.requestTimeoutMs)]),
      })
    } catch {
      if (attempt.controller.signal.aborted) throw new CallbackFailure('CALLBACK_CANCELLED')
      throw new CallbackFailure('USERINFO_FAILED')
    }
    const userText = await userResponse.text().catch(() => '')
    if (!userResponse.ok) throw new CallbackFailure('USERINFO_FAILED')
    let userRaw: unknown
    try {
      userRaw = JSON.parse(userText)
    } catch {
      throw new CallbackFailure('USERINFO_FAILED')
    }
    const userParsed = userInfoSchema.safeParse(userRaw)
    if (!userParsed.success) throw new CallbackFailure('USERINFO_FAILED')
    const user: AuthUser = {
      id: userParsed.data.sub,
      username: userParsed.data.username,
      displayName: userParsed.data.displayName,
    }
    const now = this.now()
    return {
      version: 1,
      issuer: this.issuer,
      accessToken: token.access_token,
      refreshToken: token.refresh_token,
      accessExpiresAt: now + token.expires_in * 1000,
      ...(token.refresh_expires_in === undefined ? {} : { refreshExpiresAt: now + token.refresh_expires_in * 1000 }),
      user,
    }
  }

  /**
   * Complete the anonymous local callback: validate state, exchange the code,
   * read the profile, and durably replace the local grant.
   * @param req - browser callback request.
   * @param res - browser callback response.
   */
  async handleCallback(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const locale = callbackLocale(req.headers['accept-language'])
    const responseText = callbackCopy[locale]
    if (req.method !== 'GET') {
      res.setHeader('Allow', 'GET')
      sendCallbackPage(res, 405, locale, 'error', responseText.failed)
      return
    }
    let url: URL
    try {
      url = new URL(req.url ?? '/', 'http://localhost')
    } catch {
      sendCallbackPage(res, 400, locale, 'error', responseText.failed)
      return
    }
    const attempt = this.attempt
    if (attempt === undefined || url.pathname !== LEPAL_AUTH_CALLBACK_PATH
      || !['waiting-browser', 'exchanging'].includes(attempt.view.phase)) {
      sendCallbackPage(res, 410, locale, 'error', responseText.expired)
      return
    }
    const states = url.searchParams.getAll('state')
    const state = states.length === 1 ? states[0] ?? '' : ''
    if (!safeEqualText(state, attempt.state)) {
      sendCallbackPage(res, 400, locale, 'error', responseText.failed)
      return
    }
    if (attempt.view.phase === 'exchanging') {
      sendCallbackPage(res, 409, locale, 'error', responseText.expired)
      return
    }
    if (this.now() >= attempt.expiresAt) {
      this.settle(attempt, 'expired', 'LOGIN_EXPIRED')
      sendCallbackPage(res, 410, locale, 'error', responseText.expired)
      return
    }
    const errors = url.searchParams.getAll('error')
    if (errors.length > 1) {
      this.settle(attempt, 'failed', 'CALLBACK_INVALID')
      sendCallbackPage(res, 400, locale, 'error', responseText.failed)
      return
    }
    const error = errors[0]
    if (error !== undefined) {
      this.settle(attempt, 'failed', error === 'access_denied' ? 'ACCESS_DENIED' : 'AUTH_SERVER_ERROR')
      sendCallbackPage(res, 400, locale, 'error', responseText.failed)
      return
    }
    const codes = url.searchParams.getAll('code')
    const code = codes.length === 1 ? codes[0] ?? '' : ''
    if (code === '') {
      this.settle(attempt, 'failed', 'CALLBACK_INVALID')
      sendCallbackPage(res, 400, locale, 'error', responseText.failed)
      return
    }
    this.clearTimer(attempt)
    attempt.view = { ...attempt.view, phase: 'exchanging' }
    try {
      const grant = await this.exchangeForGrant(attempt, code)
      await this.locked(async () => {
        if (this.attempt !== attempt || attempt.controller.signal.aborted || this.disposed || attempt.view.phase !== 'exchanging') {
          throw new CallbackFailure('CALLBACK_CANCELLED')
        }
        try {
          await this.credentials.modifyRecord(CREDENTIAL_KEY, () => Promise.resolve({ kind: 'grant', payload: grant }))
        } catch (cause) {
          throw new LePalAuthRouteError('Could not store the LePal credential.', 'LEPAL_AUTH_CREDENTIAL_WRITE_FAILED', 500, { cause })
        }
      })
      if (this.attempt === attempt) {
        attempt.verifier = ''
        attempt.state = ''
        attempt.redirectUri = ''
        attempt.view = { id: attempt.view.id, phase: 'succeeded' }
      }
      this.notify('signed-in')
      sendCallbackPage(res, 200, locale, 'success', responseText.success)
    } catch (caught) {
      const storageFailure = caught instanceof LePalAuthRouteError || caught instanceof HarnessError
      const failureCode = caught instanceof CallbackFailure ? caught.errorCode : 'STORAGE_FAILED'
      if (this.attempt === attempt && attempt.view.phase === 'exchanging') {
        this.settle(attempt, 'failed', failureCode)
      }
      if (failureCode === 'CALLBACK_CANCELLED') {
        sendCallbackPage(res, 410, locale, 'error', responseText.cancelled)
      } else if (storageFailure) {
        sendCallbackPage(res, 500, locale, 'error', responseText.failed)
      } else if (caught instanceof CallbackFailure) {
        sendCallbackPage(res, 400, locale, 'error', responseText.failed)
      } else {
        throw caught
      }
    }
  }

  /** Abort pending work and remove timers when the plugin unloads. */
  dispose(): void {
    this.disposed = true
    const attempt = this.attempt
    if (attempt !== undefined) {
      this.clearTimer(attempt)
      attempt.controller.abort()
      attempt.verifier = ''
      attempt.state = ''
      attempt.redirectUri = ''
    }
  }
}
