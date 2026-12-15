/**
 * Browser client for the WeKnora configuration route.
 *
 * Requests stay on the same origin so the WebServer's authenticated route and
 * the Desktop application scheme both work without the page handling a token.
 */
import { HarnessError } from '@deepseek-ai/dsh-error'
import type { ZodType } from 'zod'
import {
  configStateSchema,
  errorResponseSchema,
  saveResultSchema,
  testResultSchema,
  WEKNORA_CONFIG_ROUTE,
  type ConfigState,
  type ConfigValues,
  type SaveResult,
  type TestResult,
} from '../contract.ts'

/** A configuration request failure with a stable code for localized display. */
export class WeknoraConfigApiError extends HarnessError {
  /** Raw server or network detail that the page can append to its localized summary. */
  readonly detail: string | undefined

  constructor(code: string, message: string, options?: ErrorOptions & { detail?: string }) {
    super(message, code, options)
    this.detail = options?.detail
  }
}

/** Extra save options: a new key, or an explicit request to clear the saved one. */
export interface SaveOptions {
  apiKey?: string
  clearApiKey?: boolean
}

/** The configuration page's data operations. */
export interface ConfigApi {
  /** Read the current effective configuration. */
  state(): Promise<ConfigState>
  /** Persist the complete form values and return the refreshed state. */
  save(values: ConfigValues, options?: SaveOptions): Promise<SaveResult>
  /** Probe the connection with unsaved form values. */
  test(values: ConfigValues, apiKey?: string): Promise<TestResult>
}

/** The native file transport cannot reach the Host's same-origin route. */
function guardTransport(): void {
  if (typeof location !== 'undefined' && location.protocol === 'file:') {
    throw new WeknoraConfigApiError(
      'WEKNORA_CONFIG_UNSUPPORTED_TRANSPORT',
      'WEKNORA_CONFIG_UNSUPPORTED_TRANSPORT',
    )
  }
}

/** Send one request and validate its response with the shared schema. */
async function request<T>(path: string, schema: ZodType<T>, init?: RequestInit): Promise<T> {
  guardTransport()
  let response: Response
  try {
    response = await fetch(`${WEKNORA_CONFIG_ROUTE}${path}`, {
      credentials: 'same-origin',
      ...init,
      headers: {
        Accept: 'application/json',
        ...(init?.body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
    })
  } catch (cause) {
    throw new WeknoraConfigApiError('WEKNORA_CONFIG_NETWORK', 'WEKNORA_CONFIG_NETWORK', { cause })
  }
  let text: string
  try {
    text = await response.text()
  } catch (cause) {
    throw new WeknoraConfigApiError('WEKNORA_CONFIG_BAD_RESPONSE', 'WEKNORA_CONFIG_BAD_RESPONSE', { cause })
  }
  if (!response.ok) {
    let body: unknown
    try {
      body = text === '' ? undefined : JSON.parse(text)
    } catch {
      // A proxy or transport error can carry a non-JSON page; it still names an HTTP failure.
      throw new WeknoraConfigApiError('WEKNORA_CONFIG_HTTP', String(response.status), { detail: String(response.status) })
    }
    const parsedError = errorResponseSchema.safeParse(body)
    if (parsedError.success) {
      const message = parsedError.data.error ?? String(response.status)
      throw new WeknoraConfigApiError(parsedError.data.code ?? 'WEKNORA_CONFIG_HTTP', message, { detail: message })
    }
    throw new WeknoraConfigApiError('WEKNORA_CONFIG_HTTP', String(response.status), { detail: String(response.status) })
  }
  let body: unknown
  try {
    body = text === '' ? undefined : JSON.parse(text)
  } catch (cause) {
    throw new WeknoraConfigApiError('WEKNORA_CONFIG_BAD_RESPONSE', 'WEKNORA_CONFIG_BAD_RESPONSE', { cause })
  }
  const parsed = schema.safeParse(body)
  if (!parsed.success) {
    throw new WeknoraConfigApiError(
      'WEKNORA_CONFIG_BAD_RESPONSE',
      'WEKNORA_CONFIG_BAD_RESPONSE',
      { cause: parsed.error },
    )
  }
  return parsed.data
}

/** Configuration operations bound to the Host route prefix. */
export const api: ConfigApi = {
  state: () => request('/state', configStateSchema),
  save: (values, options = {}) => request('/save', saveResultSchema, {
    method: 'POST',
    body: JSON.stringify({ ...values, ...options }),
  }),
  test: (values, apiKey) => request('/test', testResultSchema, {
    method: 'POST',
    body: JSON.stringify({ ...values, ...(apiKey === undefined ? {} : { apiKey }) }),
  }),
}
