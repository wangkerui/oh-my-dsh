/**
 * LePal WeKnora configuration page, Host half.
 *
 * The page edits the built-in `weknora` plugin row through `configEditor`, so a
 * saved value is validated and reconciled by the ordinary Loader path. The HTTP
 * route is registered with the WebServer's default required authentication.
 * @module @deepseek-ai/dsh-client-ui-lepal-weknora-config
 */
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Context } from '@deepseek-ai/cordis'
import type { Entry } from '@deepseek-ai/cordis-plugin-loader'
import { errorMessage, HarnessError } from '@deepseek-ai/dsh-error'
import type { WebRoute } from '@deepseek-ai/dsh-host-webserver'
import type {} from '@deepseek-ai/dsh-config-editor'
import { normalizeBaseUrl, resolveConfig, type Config as WeknoraConfig } from '@wxg-prc-cpg/dsh-weknora'
import {
  DEFAULT_CONFIG,
  saveRequestSchema,
  testRequestSchema,
  WEKNORA_CONFIG_ROUTE,
  type ApiKeyState,
  type ConfigState,
  type ConfigValues,
  type SaveRequest,
  type SaveResult,
  type SourceMap,
  type TestRequest,
  type TestResult,
  type ToolToggles,
} from './contract.ts'

/** Loader id of the built-in WeKnora plugin row. */
const ENTRY_ID = 'weknora'

/** Package name of the WeKnora plugin row. */
const PLUGIN_NAME = '@wxg-prc-cpg/dsh-weknora'

/** Largest accepted JSON request body; the form posts fewer than 1 KiB. */
const MAX_BODY_BYTES = 64 * 1024

/** Connection test timeout; shorter than the WeKnora plugin's own request timeout. */
const PROBE_TIMEOUT_MS = 8_000

/** Environment variables read as the layer below the profile override. */
const ENV_KEYS = {
  baseUrl: 'WEKNORA_BASE_URL',
  apiKey: 'WEKNORA_API_KEY',
  tenantId: 'WEKNORA_TENANT_ID',
  knowledgeBaseIds: 'WEKNORA_KNOWLEDGE_BASE_IDS',
  agentId: 'WEKNORA_AGENT_ID',
} as const

type EnvField = keyof typeof ENV_KEYS

/** Expected configuration failures with stable codes and HTTP statuses. */
type WeknoraConfigErrorCode =
  | 'WEKNORA_CONFIG_INVALID_REQUEST'
  | 'WEKNORA_CONFIG_BODY_TOO_LARGE'
  | 'WEKNORA_CONFIG_ENTRY_MISSING'
  | 'WEKNORA_CONFIG_EDITOR_UNAVAILABLE'
  | 'WEKNORA_CONFIG_INVALID'
  | 'WEKNORA_CONFIG_APPLY_FAILED'
  | 'WEKNORA_CONFIG_UNKNOWN_ACTION'

/** A request failure routed to one HTTP response. */
class WeknoraConfigError extends HarnessError {
  constructor(message: string, code: WeknoraConfigErrorCode, readonly status: number, options?: ErrorOptions) {
    super(message, code, options)
  }
}

/** Values read from the process environment for one configuration snapshot. */
interface EnvValues {
  readonly names: string[]
  readonly baseUrl?: string
  readonly apiKey?: string
  readonly tenantId?: string
  readonly knowledgeBaseIds?: string[]
  readonly agentId?: string
}

/** Effective values of one row together with each field's source. */
interface EffectiveValues {
  readonly values: ConfigValues
  readonly source: SourceMap
  readonly apiKey: ApiKeyState
  readonly apiKeyValue: string | undefined
}

/** Whether a value is a plain JSON object. */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Trim a string-valued field; blank values count as absent. */
function readString(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim()
  return trimmed === '' ? undefined : trimmed
}

/** A non-empty trimmed string list, or undefined when the value is not such a list. */
function readStringList(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined
  const items: string[] = []
  for (const item of value) {
    if (typeof item !== 'string') return undefined
    const trimmed = item.trim()
    if (trimmed !== '') items.push(trimmed)
  }
  return items
}

/** A positive integer field, floored when the input is a finite positive number. */
function readPositiveInt(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) return Math.floor(value)
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value)
    if (Number.isFinite(parsed) && parsed > 0) return Math.floor(parsed)
  }
  return undefined
}

/** Boolean tool switches present in a raw tools value. */
function readToolOverrides(value: unknown): Partial<ToolToggles> | undefined {
  if (!isRecord(value)) return undefined
  const overrides: Partial<ToolToggles> = {}
  if (typeof value.listKnowledgeBases === 'boolean') overrides.listKnowledgeBases = value.listKnowledgeBases
  if (typeof value.search === 'boolean') overrides.search = value.search
  if (typeof value.readDocument === 'boolean') overrides.readDocument = value.readDocument
  if (typeof value.ask === 'boolean') overrides.ask = value.ask
  return overrides
}

/** Parse the comma-separated knowledge-base id environment variable. */
function parseIdList(raw: string): string[] {
  return raw.split(',').map(item => item.trim()).filter(item => item !== '')
}

/** Read the environment layer. Only non-empty values count as present. */
function readEnv(environment: NodeJS.ProcessEnv = process.env): EnvValues {
  const names: string[] = []
  let baseUrl: string | undefined
  let apiKey: string | undefined
  let tenantId: string | undefined
  let knowledgeBaseIds: string[] | undefined
  let agentId: string | undefined
  for (const [field, key] of Object.entries(ENV_KEYS) as Array<[EnvField, string]>) {
    const value = readString(environment[key])
    if (value === undefined) continue
    names.push(key)
    if (field === 'baseUrl') baseUrl = value
    else if (field === 'apiKey') apiKey = value
    else if (field === 'tenantId') tenantId = value
    else if (field === 'knowledgeBaseIds') knowledgeBaseIds = parseIdList(value)
    else agentId = value
  }
  return {
    names,
    ...(baseUrl === undefined ? {} : { baseUrl }),
    ...(apiKey === undefined ? {} : { apiKey }),
    ...(tenantId === undefined ? {} : { tenantId }),
    ...(knowledgeBaseIds === undefined ? {} : { knowledgeBaseIds }),
    ...(agentId === undefined ? {} : { agentId }),
  }
}

/** Last four characters of a secret, never the secret itself. */
function mask(value: string): string {
  return value.length <= 4 ? '****' : `****${value.slice(-4)}`
}

/** Compute the effective row values in profile > environment > default order. */
function currentValues(override: Record<string, unknown>, env: EnvValues): EffectiveValues {
  const source: SourceMap = {}
  const stringField = (field: 'baseUrl' | 'tenantId' | 'agentId', envValue: string | undefined, fallback: string): string => {
    const own = readString(override[field])
    if (own !== undefined) {
      source[field] = 'profile'
      return own
    }
    if (envValue !== undefined) {
      source[field] = 'env'
      return envValue
    }
    source[field] = 'default'
    return fallback
  }
  let knowledgeBaseIds: string[]
  const ownKnowledgeBaseIds = readStringList(override.knowledgeBaseIds)
  if (ownKnowledgeBaseIds !== undefined) {
    source.knowledgeBaseIds = 'profile'
    knowledgeBaseIds = ownKnowledgeBaseIds
  } else if (env.knowledgeBaseIds !== undefined) {
    source.knowledgeBaseIds = 'env'
    knowledgeBaseIds = env.knowledgeBaseIds
  } else {
    source.knowledgeBaseIds = 'default'
    knowledgeBaseIds = []
  }

  const numberField = (field: 'maxResults' | 'maxChunkChars' | 'requestTimeoutMs' | 'chatTimeoutMs', fallback: number): number => {
    const own = readPositiveInt(override[field])
    if (own !== undefined) {
      source[field] = 'profile'
      return own
    }
    source[field] = 'default'
    return fallback
  }

  const resourceUrls = override.resourceUrls === 'public' || override.resourceUrls === 'handle'
    ? override.resourceUrls
    : undefined
  if (resourceUrls === undefined) source.resourceUrls = 'default'
  else source.resourceUrls = 'profile'

  const toolPrefix = readString(override.toolPrefix)
  if (toolPrefix === undefined) source.toolPrefix = 'default'
  else source.toolPrefix = 'profile'

  const toolOverrides = readToolOverrides(override.tools)
  if (toolOverrides === undefined) source.tools = 'default'
  else source.tools = 'profile'

  const tools: ToolToggles = { ...DEFAULT_CONFIG.tools, ...(toolOverrides ?? {}) }
  const values: ConfigValues = {
    baseUrl: stringField('baseUrl', env.baseUrl, DEFAULT_CONFIG.baseUrl),
    tenantId: stringField('tenantId', env.tenantId, DEFAULT_CONFIG.tenantId),
    knowledgeBaseIds,
    agentId: stringField('agentId', env.agentId, DEFAULT_CONFIG.agentId),
    maxResults: numberField('maxResults', DEFAULT_CONFIG.maxResults),
    maxChunkChars: numberField('maxChunkChars', DEFAULT_CONFIG.maxChunkChars),
    requestTimeoutMs: numberField('requestTimeoutMs', DEFAULT_CONFIG.requestTimeoutMs),
    chatTimeoutMs: numberField('chatTimeoutMs', DEFAULT_CONFIG.chatTimeoutMs),
    resourceUrls: resourceUrls ?? DEFAULT_CONFIG.resourceUrls,
    toolPrefix: toolPrefix ?? DEFAULT_CONFIG.toolPrefix,
    tools,
  }

  const overrideKey = readString(override.apiKey)
  const apiKeyValue = overrideKey ?? env.apiKey
  let apiKeySource: ApiKeyState['source']
  if (overrideKey !== undefined) apiKeySource = 'profile'
  else if (apiKeyValue !== undefined) apiKeySource = 'env'
  else apiKeySource = 'none'
  const apiKey: ApiKeyState = {
    present: apiKeyValue !== undefined,
    source: apiKeySource,
    ...(apiKeyValue === undefined ? {} : { hint: mask(apiKeyValue) }),
  }
  return { values, source, apiKey, apiKeyValue }
}

/** Find the active WeKnora row by its Loader id. */
function findEntry(ctx: Context): Entry | undefined {
  const loader = ctx.get('loader')
  if (loader === undefined) return undefined
  for (const entry of loader.entries()) {
    if (entry.options.id === ENTRY_ID) return entry
  }
  return undefined
}

/** Read the profile patch override for the WeKnora row. */
function readOverride(ctx: Context, entry: Entry | undefined): Record<string, unknown> {
  const editor = ctx.get('configEditor')
  if (editor === undefined || entry === undefined) return {}
  const row = editor.configuration().find(candidate => candidate.entry.options.id === ENTRY_ID)
  return row?.override ?? {}
}

/** Build the GET state response from the active row and environment. */
function readState(ctx: Context, env: EnvValues = readEnv()): ConfigState {
  const entry = findEntry(ctx)
  const editor = ctx.get('configEditor')
  const envValues: Record<string, unknown> = {}
  if (env.baseUrl !== undefined) envValues.baseUrl = env.baseUrl
  if (env.tenantId !== undefined) envValues.tenantId = env.tenantId
  if (env.knowledgeBaseIds !== undefined) envValues.knowledgeBaseIds = env.knowledgeBaseIds
  if (env.agentId !== undefined) envValues.agentId = env.agentId
  const state: ConfigState = {
    ok: true,
    weknoraInstalled: entry !== undefined,
    editable: entry !== undefined && editor !== undefined,
    entryId: ENTRY_ID,
    pluginName: PLUGIN_NAME,
    ...(editor?.documentPath === undefined ? {} : { patchPath: editor.documentPath }),
    defaults: DEFAULT_CONFIG,
    env: env.names,
    envValues,
  }
  if (entry === undefined) return state
  const effective = currentValues(readOverride(ctx, entry), env)
  return {
    ...state,
    values: effective.values,
    source: effective.source,
    apiKey: effective.apiKey,
  }
}

/** Convert a save request into the complete raw config a profile patch will store. */
function buildConfig(body: SaveRequest, current: EffectiveValues): WeknoraConfig {
  const tools = body.tools ?? {}
  const config: WeknoraConfig = {
    baseUrl: readString(body.baseUrl) ?? DEFAULT_CONFIG.baseUrl,
    knowledgeBaseIds: body.knowledgeBaseIds?.map(item => item.trim()).filter(item => item !== '') ?? [],
    maxResults: body.maxResults ?? current.values.maxResults,
    maxChunkChars: body.maxChunkChars ?? current.values.maxChunkChars,
    requestTimeoutMs: body.requestTimeoutMs ?? current.values.requestTimeoutMs,
    chatTimeoutMs: body.chatTimeoutMs ?? current.values.chatTimeoutMs,
    resourceUrls: body.resourceUrls ?? DEFAULT_CONFIG.resourceUrls,
    toolPrefix: readString(body.toolPrefix) ?? DEFAULT_CONFIG.toolPrefix,
    tools: {
      listKnowledgeBases: tools.listKnowledgeBases ?? true,
      search: tools.search ?? true,
      readDocument: tools.readDocument ?? true,
      ask: tools.ask ?? true,
    },
  }
  const tenantId = readString(body.tenantId)
  if (tenantId !== undefined) config.tenantId = tenantId
  const agentId = readString(body.agentId)
  if (agentId !== undefined) config.agentId = agentId
  const submittedKey = readString(body.apiKey)
  if (submittedKey !== undefined) config.apiKey = submittedKey
  else if (body.clearApiKey !== true && current.apiKeyValue !== undefined) config.apiKey = current.apiKeyValue
  return config
}

/** Validate a candidate row with the WeKnora plugin's own load-time rules. */
function validateConfig(config: WeknoraConfig): void {
  try {
    resolveConfig(config)
  } catch (error) {
    throw new WeknoraConfigError(errorMessage(error), 'WEKNORA_CONFIG_INVALID', 400, { cause: error })
  }
}

/** Persist a validated candidate and return the refreshed state. */
async function saveConfig(ctx: Context, body: SaveRequest): Promise<SaveResult> {
  const entry = findEntry(ctx)
  if (entry === undefined) {
    throw new WeknoraConfigError(`No "${ENTRY_ID}" plugin row is active in this profile.`, 'WEKNORA_CONFIG_ENTRY_MISSING', 409)
  }
  const editor = ctx.get('configEditor')
  if (editor === undefined) {
    throw new WeknoraConfigError(
      'This composition has no configEditor service, so the profile configuration cannot be written.',
      'WEKNORA_CONFIG_EDITOR_UNAVAILABLE',
      501,
    )
  }
  const env = readEnv()
  const current = currentValues(readOverride(ctx, entry), env)
  const candidate = buildConfig(body, current)
  validateConfig(candidate)
  try {
    await editor.edit(entry, () => ({ ...candidate }))
  } catch (error) {
    throw new WeknoraConfigError(errorMessage(error), 'WEKNORA_CONFIG_APPLY_FAILED', 400, { cause: error })
  }
  return { ...readState(ctx, env), applied: true }
}

/** Normalize a payload's knowledge-base collection into the response shape. */
function knowledgeBases(payload: unknown): unknown[] | undefined {
  if (Array.isArray(payload)) return payload as unknown[]
  if (!isRecord(payload)) return undefined
  for (const key of ['data', 'items', 'knowledge_bases', 'knowledgeBases']) {
    const candidate = payload[key]
    if (Array.isArray(candidate)) return candidate as unknown[]
  }
  if (isRecord(payload.data) && Array.isArray(payload.data.items)) return payload.data.items as unknown[]
  return undefined
}

/** Display names from knowledge-base records, skipping entries without one. */
function knowledgeBaseNames(items: readonly unknown[]): string[] {
  const names: string[] = []
  for (const item of items) {
    if (!isRecord(item)) continue
    const name = item.name ?? item.title ?? item.id
    if (typeof name === 'string' && name !== '') names.push(name)
  }
  return names
}

/** Turn a failed fetch into a stable code plus its deepest message. */
function probeFailure(error: unknown): { code: string; detail: string } {
  const codes: string[] = []
  const messages: string[] = []
  const seen = new Set<object>()
  const visit = (value: unknown): void => {
    if (typeof value !== 'object' || value === null || seen.has(value)) return
    seen.add(value)
    if (isRecord(value)) {
      if (typeof value.code === 'string') codes.push(value.code)
      if (value.name === 'TimeoutError') codes.push('TIMEOUT')
      if (typeof value.message === 'string' && value.message !== '') messages.push(value.message)
      if (Array.isArray(value.errors)) for (const nested of value.errors) visit(nested)
      visit(value.cause)
    }
  }
  visit(error)
  const badPort = messages.some(message => /bad port/iu.test(message))
  const code = codes[0] ?? (badPort ? 'BAD_PORT' : 'UNKNOWN')
  return { code, detail: messages.at(-1) ?? 'Request failed' }
}

/** Run a non-mutating GET /knowledge-bases probe with the form's current values. */
async function testConnection(ctx: Context, body: TestRequest): Promise<TestResult> {
  const env = readEnv()
  const entry = findEntry(ctx)
  const current = currentValues(readOverride(ctx, entry), env)
  const key = readString(body.apiKey) ?? current.apiKeyValue
  const baseUrlInput = body.baseUrl === undefined
    ? current.values.baseUrl
    : readString(body.baseUrl) ?? DEFAULT_CONFIG.baseUrl
  const baseUrl = normalizeBaseUrl(baseUrlInput)
  const tenantId = body.tenantId === undefined ? current.values.tenantId : (readString(body.tenantId) ?? '')
  const headers: Record<string, string> = { Accept: 'application/json' }
  if (key !== undefined) headers['X-API-Key'] = key
  if (tenantId !== '') headers['X-Tenant-ID'] = tenantId
  const started = Date.now()
  let response: Response
  try {
    response = await fetch(`${baseUrl}/knowledge-bases`, {
      method: 'GET',
      headers,
      signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
    })
  } catch (error) {
    const failure = probeFailure(error)
    return {
      ok: false,
      reachable: false,
      ms: Date.now() - started,
      baseUrl,
      code: failure.code,
      detail: failure.detail,
    }
  }
  const elapsed = Date.now() - started
  const raw = await response.text().catch(() => '')
  if (!response.ok) {
    return {
      ok: false,
      reachable: true,
      status: response.status,
      ms: elapsed,
      baseUrl,
      code: response.status === 401 || response.status === 403 ? 'HTTP_AUTH' : 'HTTP_STATUS',
      detail: raw.slice(0, 300),
    }
  }
  let payload: unknown
  try {
    payload = JSON.parse(raw)
  } catch (error) {
    return {
      ok: false,
      reachable: true,
      status: response.status,
      ms: elapsed,
      baseUrl,
      code: 'INVALID_RESPONSE',
      detail: errorMessage(error),
    }
  }
  const items = knowledgeBases(payload)
  return {
    ok: true,
    reachable: true,
    status: response.status,
    ms: elapsed,
    baseUrl,
    apiKeyPresent: key !== undefined,
    names: items === undefined ? [] : knowledgeBaseNames(items).slice(0, 20),
    ...(items === undefined ? {} : { count: items.length }),
  }
}

/** Format zod issue paths for one request error. */
function formatIssues(issues: readonly { path: readonly PropertyKey[]; message: string }[]): string {
  return issues.map((issue) => {
    const path = issue.path.length === 0 ? 'body' : issue.path.map(String).join('.')
    return `${path}: ${issue.message}`
  }).join('; ')
}

/** Read and parse one bounded JSON request body. */
/* jscpd:ignore-start -- each LePal client plugin owns its bounded route body error type and message. */
async function readRequestBody(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of req) {
    const buffer: Buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as Uint8Array | string)
    size += buffer.length
    if (size > MAX_BODY_BYTES) {
      throw new WeknoraConfigError('Request body is too large.', 'WEKNORA_CONFIG_BODY_TOO_LARGE', 413)
    }
    chunks.push(buffer)
  }
  const text = Buffer.concat(chunks).toString('utf8')
  if (text.trim() === '') {
    throw new WeknoraConfigError('Request body is required.', 'WEKNORA_CONFIG_INVALID_REQUEST', 400)
  }
  try {
    return JSON.parse(text)
  } catch (error) {
    throw new WeknoraConfigError('Request body must be valid JSON.', 'WEKNORA_CONFIG_INVALID_REQUEST', 400, { cause: error })
  }
}
/* jscpd:ignore-end */

/** JSON response helper with no caching. */
function send(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  })
  res.end(JSON.stringify(body))
}

/** Build the HTTP handler backed by the current Context services. */
function handlerFor(ctx: Context): WebRoute['handler'] {
  return async (req, res) => {
    try {
      const url = new URL(req.url ?? '/', 'http://localhost')
      const action = url.pathname.slice(WEKNORA_CONFIG_ROUTE.length).replace(/^\/+/u, '').replace(/\/+$/u, '')
      if (req.method === 'GET' && (action === '' || action === 'state')) {
        send(res, 200, readState(ctx))
        return
      }
      if (req.method === 'POST' && action === 'save') {
        const parsed = saveRequestSchema.safeParse(await readRequestBody(req))
        if (!parsed.success) {
          throw new WeknoraConfigError(formatIssues(parsed.error.issues), 'WEKNORA_CONFIG_INVALID_REQUEST', 400)
        }
        send(res, 200, await saveConfig(ctx, parsed.data))
        return
      }
      if (req.method === 'POST' && action === 'test') {
        const parsed = testRequestSchema.safeParse(await readRequestBody(req))
        if (!parsed.success) {
          throw new WeknoraConfigError(formatIssues(parsed.error.issues), 'WEKNORA_CONFIG_INVALID_REQUEST', 400)
        }
        send(res, 200, await testConnection(ctx, parsed.data))
        return
      }
      send(res, 404, {
        ok: false,
        code: 'UNKNOWN_ACTION',
        error: `Unknown action: ${req.method ?? ''} ${action}`,
      })
    } catch (error) {
      if (error instanceof WeknoraConfigError) {
        send(res, error.status, { ok: false, code: error.code, error: error.message })
        return
      }
      send(res, 500, { ok: false, code: 'WEKNORA_CONFIG_INTERNAL', error: errorMessage(error) })
    }
  }
}

/** Services required by the Host half. */
export const inject = ['webServer']

/**
 * Register the authenticated configuration route.
 * @param ctx - Host plugin context with the WebServer service.
 */
export function apply(ctx: Context): void {
  const handler = handlerFor(ctx)
  ctx.effect(() => ctx.webServer.register({
    kind: 'prefix',
    path: WEKNORA_CONFIG_ROUTE,
    auth: 'required',
    handler,
  }), 'ui-lepal-weknora-config: route')
}
