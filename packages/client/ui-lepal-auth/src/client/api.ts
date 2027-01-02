/**
 * Browser client for the local LePal auth routes. Requests stay on the same
 * origin; the browser never receives a password, authorization code, or token.
 */
import { HarnessError } from '@deepseek-ai/dsh-error'
import type { ZodType } from 'zod'
import {
  LEPAL_AUTH_API_ROUTE,
  authStateSchema,
  errorResponseSchema,
  pointsStateSchema,
  type AuthState,
  type PointsState,
} from '../contract.ts'

/** A local sign-in route failure with a stable code for localized copy. */
export class LePalAuthApiError extends HarnessError {
  /** Raw local route detail safe to append to localized text. */
  readonly detail: string | undefined

  constructor(code: string, message: string, options?: ErrorOptions & { detail?: string }) {
    super(message, code, options)
    this.detail = options?.detail
  }
}

/** Operations exposed to the account entry and dialog. */
export interface AuthApi {
  /** Read safe local sign-in state. */
  state(): Promise<AuthState>
  /** Join or create one browser sign-in attempt. */
  start(): Promise<AuthState>
  /** Cancel the named waiting attempt. */
  cancel(attemptId: string): Promise<AuthState>
  /** Remove the local grant and revoke it remotely when reachable. */
  logout(): Promise<AuthState>
  /** Read the signed-in user's points total through the local Host. */
  points(): Promise<PointsState>
}

function guardTransport(): void {
  if (typeof location !== 'undefined' && location.protocol === 'file:') {
    throw new LePalAuthApiError('LEPAL_AUTH_UNSUPPORTED_TRANSPORT', 'LEPAL_AUTH_UNSUPPORTED_TRANSPORT')
  }
}

async function request<T>(path: string, schema: ZodType<T>, init?: RequestInit): Promise<T> {
  guardTransport()
  let response: Response
  try {
    response = await fetch(`${LEPAL_AUTH_API_ROUTE}${path}`, {
      credentials: 'same-origin',
      ...init,
      headers: {
        Accept: 'application/json',
        ...(init?.body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
    })
  } catch (cause) {
    throw new LePalAuthApiError('LEPAL_AUTH_NETWORK', 'LEPAL_AUTH_NETWORK', { cause })
  }
  let text: string
  try {
    text = await response.text()
  } catch (cause) {
    throw new LePalAuthApiError('LEPAL_AUTH_BAD_RESPONSE', 'LEPAL_AUTH_BAD_RESPONSE', { cause })
  }
  if (!response.ok) {
    let body: unknown
    try {
      body = text === '' ? undefined : JSON.parse(text)
    } catch {
      // A proxy or transport failure may return a non-JSON page with the HTTP status.
      throw new LePalAuthApiError('LEPAL_AUTH_HTTP', String(response.status), { detail: String(response.status) })
    }
    const parsed = errorResponseSchema.safeParse(body)
    if (parsed.success) {
      const detail = parsed.data.error ?? parsed.data.code
      throw new LePalAuthApiError(parsed.data.code, parsed.data.code, { detail })
    }
    throw new LePalAuthApiError('LEPAL_AUTH_HTTP', String(response.status), { detail: String(response.status) })
  }
  let body: unknown
  try {
    body = text === '' ? undefined : JSON.parse(text)
  } catch (cause) {
    throw new LePalAuthApiError('LEPAL_AUTH_BAD_RESPONSE', 'LEPAL_AUTH_BAD_RESPONSE', { cause })
  }
  const parsed = schema.safeParse(body)
  if (!parsed.success) {
    throw new LePalAuthApiError('LEPAL_AUTH_BAD_RESPONSE', 'LEPAL_AUTH_BAD_RESPONSE', { cause: parsed.error })
  }
  return parsed.data
}

/** Local sign-in operations bound to the Host route prefix. */
export const api: AuthApi = {
  state: () => request('/state', authStateSchema),
  start: () => request('/start', authStateSchema, { method: 'POST' }),
  cancel: attemptId => request('/cancel', authStateSchema, {
    method: 'POST',
    body: JSON.stringify({ attemptId }),
  }),
  logout: () => request('/logout', authStateSchema, { method: 'POST' }),
  points: () => request('/points', pointsStateSchema),
}
