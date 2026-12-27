/**
 * LePal browser sign-in, Host half.
 *
 * Registers authenticated local state/start/cancel/logout routes and one
 * anonymous loopback callback protected by a per-attempt state and PKCE.
 * Grants live in the credentials service and never reach the browser client.
 * Provides the in-process `lepalAuth` service so bundled Host plugins can
 * obtain the current user's access grant without touching refresh tokens.
 * @module @deepseek-ai/dsh-client-ui-lepal-auth
 */
import type { IncomingMessage, ServerResponse } from 'node:http'
import { Service, type Context } from '@deepseek-ai/cordis'
import { errorMessage } from '@deepseek-ai/dsh-error'
import z from '@deepseek-ai/schemastery'
import type {} from '@deepseek-ai/dsh-credentials'
import type { WebRoute } from '@deepseek-ai/dsh-host-webserver'
import { LePalAuthHost } from './auth-host.ts'
import {
  LEPAL_AUTH_API_ROUTE,
  LEPAL_AUTH_CALLBACK_PATH,
  LEPAL_AUTH_DEFAULT_FEEDBACK_URL,
  LEPAL_AUTH_DEFAULT_ISSUER,
  cancelRequestSchema,
  type AuthState,
  type LePalAccessGrant,
  type LePalAuthChangeReason,
  type LePalAuthSyncedConfig,
} from './contract.ts'
import { LePalAuthRouteError } from './errors.ts'

const MAX_BODY_BYTES = 64 * 1024

declare module '@deepseek-ai/cordis' {
  interface Context {
    /** In-process access to the local LePal authorization for bundled Host plugins. */
    lepalAuth: LePalAuthService
  }
  interface Events {
    /**
     * Local LePal authorization changed through sign-in, refresh, or sign-out.
     * Host plugins use this to drop user-scoped caches; tokens are never part of the payload.
     * @mode emit
     */
    'lepal-auth/changed'(reason: LePalAuthChangeReason): void
  }
}

/** Host deployment choices; every timing and origin is configurable from cordis.yml. */
export interface Config extends LePalAuthSyncedConfig {
  /** Browser-facing HTTP(S) auth server origin without credentials, path, query, or fragment. */
  issuer?: string
  /** Deadline for token and userinfo HTTP requests. */
  requestTimeoutMs?: number
  /** Lifetime of one pending browser sign-in attempt. */
  attemptTimeoutMs?: number
  /** Deadline for best-effort remote revocation during sign-out. */
  revokeTimeoutMs?: number
}

/** Host configuration schema; `feedbackUrl` is the volatile field synced to the browser menu. */
export const Config = z.object({
  issuer: z.string().default(LEPAL_AUTH_DEFAULT_ISSUER),
  requestTimeoutMs: z.number().min(1).max(120_000).default(15_000),
  attemptTimeoutMs: z.number().min(1).max(3_600_000).default(600_000),
  revokeTimeoutMs: z.number().min(1).max(60_000).default(3_000),
  feedbackUrl: z.string().pattern(/^https:\/\//u).default(LEPAL_AUTH_DEFAULT_FEEDBACK_URL).volatile(),
})

async function readJson(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of req) {
    const buffer: Buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as Uint8Array | string)
    size += buffer.length
    if (size > MAX_BODY_BYTES) {
      throw new LePalAuthRouteError('Request body is too large.', 'LEPAL_AUTH_BODY_TOO_LARGE', 413)
    }
    chunks.push(buffer)
  }
  const text = Buffer.concat(chunks).toString('utf8')
  if (text.trim() === '') throw new LePalAuthRouteError('A JSON body is required.', 'LEPAL_AUTH_INVALID_REQUEST', 400)
  try {
    return JSON.parse(text)
  } catch (error) {
    throw new LePalAuthRouteError('Request body must be valid JSON.', 'LEPAL_AUTH_INVALID_REQUEST', 400, { cause: error })
  }
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  })
  res.end(JSON.stringify(body))
}

function handlerFor(host: LePalAuthHost): WebRoute['handler'] {
  return async (req, res) => {
    try {
      const url = new URL(req.url ?? '/', 'http://localhost')
      const action = url.pathname.slice(LEPAL_AUTH_API_ROUTE.length).replace(/^\/+/u, '').replace(/\/+$/u, '')
      if (req.method === 'GET' && (action === '' || action === 'state')) {
        sendJson(res, 200, await host.getState())
        return
      }
      if (req.method === 'POST' && action === 'start') {
        sendJson(res, 200, await host.start())
        return
      }
      if (req.method === 'POST' && action === 'cancel') {
        const parsed = cancelRequestSchema.safeParse(await readJson(req))
        if (!parsed.success) {
          throw new LePalAuthRouteError('attemptId is required.', 'LEPAL_AUTH_INVALID_REQUEST', 400, { cause: parsed.error })
        }
        sendJson(res, 200, await host.cancel(parsed.data.attemptId))
        return
      }
      if (req.method === 'POST' && action === 'logout') {
        sendJson(res, 200, await host.logout())
        return
      }
      sendJson(res, 404, {
        ok: false,
        code: 'LEPAL_AUTH_UNKNOWN_ACTION',
        error: `Unknown action: ${req.method ?? ''} ${action}`,
      })
    } catch (error) {
      if (error instanceof LePalAuthRouteError) {
        sendJson(res, error.status, { ok: false, code: error.code, error: error.message })
        return
      }
      sendJson(res, 500, { ok: false, code: 'LEPAL_AUTH_INTERNAL', error: errorMessage(error) })
    }
  }
}

/**
 * LePal sign-in Host plugin. It registers the local callback and authenticated
 * account API, and exposes the in-process `ctx.lepalAuth` service. Access
 * tokens stay inside this Host process and are never returned to the browser.
 */
export class LePalAuthService extends Service {
  static inject = ['webServer', 'credentials']
  static Config = Config

  private readonly host: LePalAuthHost

  /**
   * @param ctx - Host context with WebServer and credentials services.
   * @param config - validated issuer and deadline configuration.
   */
  constructor(ctx: Context, config: Config) {
    super(ctx, 'lepalAuth')
    const host = new LePalAuthHost({
      issuer: config.issuer ?? LEPAL_AUTH_DEFAULT_ISSUER,
      webServerOrigin: () => ctx.webServer.getOrigin(),
      credentials: ctx.credentials,
      requestTimeoutMs: config.requestTimeoutMs ?? 15_000,
      attemptTimeoutMs: config.attemptTimeoutMs ?? 600_000,
      revokeTimeoutMs: config.revokeTimeoutMs ?? 3_000,
      onChanged: (reason) => {
        try {
          ctx.emit('lepal-auth/changed', reason)
        } catch {
          // Event listeners must not break authorization flows.
        }
      },
    })
    this.host = host
    ctx.effect(() => () => { host.dispose() }, 'ui-lepal-auth: attempt lifetime')
    ctx.effect(() => ctx.webServer.register({
      kind: 'exact',
      path: LEPAL_AUTH_CALLBACK_PATH,
      auth: 'anonymous',
      handler: (req, res) => host.handleCallback(req, res),
    }), 'ui-lepal-auth: callback route')
    ctx.effect(() => ctx.webServer.register({
      kind: 'prefix',
      path: LEPAL_AUTH_API_ROUTE,
      auth: 'required',
      handler: handlerFor(host),
    }), 'ui-lepal-auth: account route')
  }

  /**
   * Read client-safe sign-in state.
   * @returns safe account state without credentials or PKCE secrets.
   */
  getState(): Promise<AuthState> {
    return this.host.getState()
  }

  /**
   * Read the current access grant for another bundled Host plugin, refreshing
   * through the single shared refresher shortly before expiry.
   * @returns access token, expiry and safe user, or undefined when signed out.
   */
  getAccessGrant(): Promise<LePalAccessGrant | undefined> {
    return this.host.getAccessGrant()
  }
}

export default LePalAuthService
