/** Host-side client for the LePal skill marketplace API. */

import { MAX_SKILL_ARCHIVE_BYTES } from './bundle-limits.ts'

/** Stable marketplace failure mapped by the local Explorer routes. */
export class SkillMarketError extends Error {
  /**
   * @param status - HTTP status returned to the browser.
   * @param code - stable machine-readable error code.
   * @param message - user-facing explanation from the marketplace or transport.
   */
  constructor(readonly status: number, readonly code: string, message: string) {
    super(message)
    this.name = 'SkillMarketError'
  }
}

/* jscpd:ignore-start -- client and Host marketplace wire types are mirrored until shared type extraction. */
/** Public identity attached to a marketplace skill or version. */
export interface MarketPublisher {
  readonly sub: string
  readonly username: string
  readonly displayName: string
}

/** One immutable published version. */
export interface MarketSkillVersion {
  readonly version: string
  readonly changelog: string
  readonly createdAt: string
  readonly createdBy: MarketPublisher
  readonly size: number
  readonly sha256: string
  readonly fileCount: number
  readonly downloadCount: number
}

/** One skill summary shown in the marketplace list. */
export interface MarketSkillSummary {
  readonly name: string
  readonly title: string
  readonly description: string
  readonly createdAt: string
  readonly updatedAt: string
  readonly createdBy: MarketPublisher
  readonly latestVersion: string
  readonly latestChangelog: string
  readonly latestPublisher: MarketPublisher
  readonly versionCount: number
  readonly fileCount: number
  readonly archiveSize: number
  readonly subscriberCount: number
  readonly downloadCount: number
  readonly subscribed: boolean
}

/** Marketplace skill detail including every published version. */
export interface MarketSkillDetail extends MarketSkillSummary {
  readonly versions: readonly MarketSkillVersion[]
}

/** Aggregate counts returned with the skill list. */
export interface MarketStats {
  readonly skillCount: number
  readonly totalVersions: number
  readonly totalSubscriptions: number
  readonly totalDownloads: number
  readonly mySubscriptions: number
}

/** One marketplace list response. */
export interface MarketList {
  readonly items: readonly MarketSkillSummary[]
  readonly stats: MarketStats
  readonly generatedAt: string
}

/** Updated subscription and download counters. */
export interface MarketSubscriptionResult {
  readonly subscribed: boolean
  readonly subscriberCount: number
  readonly downloadCount: number
}

/** Metadata submitted when sharing one reviewed local skill. */
export interface MarketShareInput {
  readonly version: string
  readonly title?: string | undefined
  readonly description?: string | undefined
  readonly changelog?: string | undefined
}

/** Result of publishing a skill or a new version. */
export interface MarketShareResult {
  readonly created: boolean
  readonly skill: MarketSkillDetail
}
/* jscpd:ignore-end */

/** Marketplace transport configuration supplied by plugin Config. */
export interface MarketPortalOptions {
  readonly fetchImpl?: typeof fetch
  readonly requestTimeoutMs: number
  readonly transferTimeoutMs: number
  readonly maxArchiveBytes?: number
}

function invalidResponse(): SkillMarketError {
  return new SkillMarketError(502, 'SKILL_MARKET_BAD_RESPONSE', 'The skill marketplace returned an unexpected response.')
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function requiredText(source: Record<string, unknown>, key: string): string {
  const value = source[key]
  if (typeof value !== 'string') throw invalidResponse()
  return value
}

function optionalText(source: Record<string, unknown>, key: string): string {
  const value = source[key]
  if (value === undefined || value === null) return ''
  if (typeof value !== 'string') throw invalidResponse()
  return value
}

function requiredNumber(source: Record<string, unknown>, key: string): number {
  const value = source[key]
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) throw invalidResponse()
  return value
}

function publisher(value: unknown): MarketPublisher {
  if (!record(value)) throw invalidResponse()
  return {
    sub: requiredText(value, 'sub'),
    username: requiredText(value, 'username'),
    displayName: requiredText(value, 'displayName'),
  }
}

function skillSummary(value: unknown): MarketSkillSummary {
  if (!record(value)) throw invalidResponse()
  const subscribed = value.subscribed
  if (typeof subscribed !== 'boolean') throw invalidResponse()
  return {
    name: requiredText(value, 'name'),
    title: requiredText(value, 'title'),
    description: requiredText(value, 'description'),
    createdAt: requiredText(value, 'createdAt'),
    updatedAt: requiredText(value, 'updatedAt'),
    createdBy: publisher(value.createdBy),
    latestVersion: requiredText(value, 'latestVersion'),
    latestChangelog: optionalText(value, 'latestChangelog'),
    latestPublisher: publisher(value.latestPublisher),
    versionCount: requiredNumber(value, 'versionCount'),
    fileCount: requiredNumber(value, 'fileCount'),
    archiveSize: requiredNumber(value, 'archiveSize'),
    subscriberCount: requiredNumber(value, 'subscriberCount'),
    downloadCount: requiredNumber(value, 'downloadCount'),
    subscribed,
  }
}

function skillVersion(value: unknown): MarketSkillVersion {
  if (!record(value)) throw invalidResponse()
  return {
    version: requiredText(value, 'version'),
    changelog: optionalText(value, 'changelog'),
    createdAt: requiredText(value, 'createdAt'),
    createdBy: publisher(value.createdBy),
    size: requiredNumber(value, 'size'),
    sha256: requiredText(value, 'sha256'),
    fileCount: requiredNumber(value, 'fileCount'),
    downloadCount: requiredNumber(value, 'downloadCount'),
  }
}

function skillDetail(value: unknown): MarketSkillDetail {
  const summary = skillSummary(value)
  if (!record(value) || !Array.isArray(value.versions)) throw invalidResponse()
  return { ...summary, versions: value.versions.map(skillVersion) }
}

function marketStats(value: unknown): MarketStats {
  if (!record(value)) throw invalidResponse()
  return {
    skillCount: requiredNumber(value, 'skillCount'),
    totalVersions: requiredNumber(value, 'totalVersions'),
    totalSubscriptions: requiredNumber(value, 'totalSubscriptions'),
    totalDownloads: requiredNumber(value, 'totalDownloads'),
    mySubscriptions: requiredNumber(value, 'mySubscriptions'),
  }
}

function errorFromResponse(status: number, text: string): SkillMarketError {
  let code = `SKILL_MARKET_HTTP_${status}`
  let explanation = `The skill marketplace request failed with HTTP ${status}.`
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch (error) {
    // A proxy error page keeps the HTTP-status fallback.
    void error
  }
  if (record(parsed) && record(parsed.error)) {
    if (typeof parsed.error.code === 'string' && parsed.error.code !== '') code = parsed.error.code
    if (typeof parsed.error.message === 'string' && parsed.error.message !== '') explanation = parsed.error.message
  }
  return new SkillMarketError(status, code, explanation)
}

/** HTTP client for `/portal-api/skills` using the local OAuth access token. */
export class SkillMarketPortal {
  private readonly fetchImpl: typeof fetch
  private readonly requestTimeoutMs: number
  private readonly transferTimeoutMs: number
  private readonly maxArchiveBytes: number

  /** @param options - fetch implementation, deadlines, and archive size bound. */
  constructor(options: MarketPortalOptions) {
    this.fetchImpl = options.fetchImpl ?? ((input, init) => fetch(input, init))
    this.requestTimeoutMs = options.requestTimeoutMs
    this.transferTimeoutMs = options.transferTimeoutMs
    this.maxArchiveBytes = options.maxArchiveBytes ?? MAX_SKILL_ARCHIVE_BYTES
  }

  private url(origin: string, path: string): URL {
    return new URL(`/portal-api/skills${path}`, `${origin}/`)
  }

  private async send(
    origin: string,
    path: string,
    token: string,
    init: RequestInit,
    timeoutMs: number,
  ): Promise<Response> {
    const headers = new Headers(init.headers)
    if (!headers.has('accept')) headers.set('accept', 'application/json')
    headers.set('authorization', `Bearer ${token}`)
    let response: Response
    try {
      response = await this.fetchImpl(this.url(origin, path), {
        ...init,
        headers,
        redirect: 'error',
        signal: AbortSignal.timeout(timeoutMs),
      })
    } catch (error) {
      const timeout = error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError')
      throw new SkillMarketError(
        timeout ? 504 : 502,
        timeout ? 'SKILL_MARKET_TIMEOUT' : 'SKILL_MARKET_UNAVAILABLE',
        timeout ? 'The skill marketplace did not respond in time.' : 'Could not reach the skill marketplace.',
      )
    }
    if (!response.ok) {
      const text = await response.text().catch(() => '')
      throw errorFromResponse(response.status, text)
    }
    return response
  }

  private async json(
    origin: string,
    path: string,
    token: string,
    init: RequestInit = {},
    timeoutMs = this.requestTimeoutMs,
  ): Promise<unknown> {
    const response = await this.send(origin, path, token, init, timeoutMs)
    const text = await response.text().catch(() => {
      throw invalidResponse()
    })
    try {
      return text.trim() === '' ? {} : JSON.parse(text)
    } catch (_invalidJson) {
      throw invalidResponse()
    }
  }

  /**
   * List skills with the signed-in user's subscription flags.
   * @param origin - LePal portal origin that issued the local grant.
   * @param token - local OAuth access token.
   * @returns marketplace items, aggregate stats, and generation time.
   */
  async list(origin: string, token: string): Promise<MarketList> {
    const payload = await this.json(origin, '', token)
    if (!record(payload) || !Array.isArray(payload.items)) throw invalidResponse()
    return {
      items: payload.items.map(skillSummary),
      stats: marketStats(payload.stats),
      generatedAt: requiredText(payload, 'generatedAt'),
    }
  }

  /**
   * Read one skill and its immutable version history.
   * @param origin - LePal portal origin that issued the local grant.
   * @param token - local OAuth access token.
   * @param name - marketplace skill name.
   * @returns skill detail with ordered versions.
   */
  async detail(origin: string, token: string, name: string): Promise<MarketSkillDetail> {
    const payload = await this.json(origin, `/${encodeURIComponent(name)}`, token)
    if (!record(payload)) throw invalidResponse()
    return skillDetail(payload.skill)
  }

  /**
   * Subscribe or unsubscribe idempotently.
   * @param origin - LePal portal origin that issued the local grant.
   * @param token - local OAuth access token.
   * @param name - marketplace skill name.
   * @param subscribed - desired subscription state.
   * @returns updated subscription and download counters.
   */
  async subscribe(
    origin: string,
    token: string,
    name: string,
    subscribed: boolean,
  ): Promise<MarketSubscriptionResult> {
    const payload = await this.json(
      origin,
      `/${encodeURIComponent(name)}/subscribe`,
      token,
      { method: subscribed ? 'POST' : 'DELETE' },
    )
    if (!record(payload) || typeof payload.subscribed !== 'boolean') throw invalidResponse()
    return {
      subscribed: payload.subscribed,
      subscriberCount: requiredNumber(payload, 'subscriberCount'),
      downloadCount: requiredNumber(payload, 'downloadCount'),
    }
  }

  /**
   * Download one immutable version archive.
   * @param origin - LePal portal origin that issued the local grant.
   * @param token - local OAuth access token.
   * @param name - marketplace skill name.
   * @param version - exact published version.
   * @returns bounded ZIP archive bytes.
   */
  async download(origin: string, token: string, name: string, version: string): Promise<Uint8Array> {
    const response = await this.send(
      origin,
      `/${encodeURIComponent(name)}/versions/${encodeURIComponent(version)}/download`,
      token,
      { headers: { accept: 'application/zip' } },
      this.transferTimeoutMs,
    )
    const declared = response.headers.get('content-length')
    if (declared !== null && /^\d+$/u.test(declared) && Number(declared) > this.maxArchiveBytes) {
      await response.body?.cancel().catch(() => {})
      throw new SkillMarketError(413, 'SKILL_ARCHIVE_TOO_LARGE', 'The marketplace skill archive exceeds the size limit.')
    }
    const bytes = new Uint8Array(await response.arrayBuffer().catch(() => {
      throw new SkillMarketError(502, 'SKILL_MARKET_BAD_RESPONSE', 'Could not read the marketplace skill archive.')
    }))
    if (bytes.byteLength === 0) throw invalidResponse()
    if (bytes.byteLength > this.maxArchiveBytes) {
      throw new SkillMarketError(413, 'SKILL_ARCHIVE_TOO_LARGE', 'The marketplace skill archive exceeds the size limit.')
    }
    return bytes
  }

  /**
   * Publish a local skill archive as a new skill or a new immutable version.
   * @param origin - LePal portal origin that issued the local grant.
   * @param token - local OAuth access token.
   * @param archive - validated local skill ZIP bytes.
   * @param input - release metadata for the published version.
   * @returns creation flag and the updated marketplace skill.
   */
  async share(
    origin: string,
    token: string,
    archive: Uint8Array,
    input: MarketShareInput,
  ): Promise<MarketShareResult> {
    const query = new URLSearchParams({ version: input.version })
    if (input.title !== undefined && input.title.trim() !== '') query.set('title', input.title.trim())
    if (input.description !== undefined && input.description.trim() !== '') query.set('description', input.description.trim())
    if (input.changelog !== undefined && input.changelog.trim() !== '') query.set('changelog', input.changelog.trim())
    const payload = await this.json(
      origin,
      `?${query.toString()}`,
      token,
      {
        method: 'POST',
        headers: { 'content-type': 'application/zip' },
        body: Buffer.from(archive),
      },
      this.transferTimeoutMs,
    )
    if (!record(payload) || typeof payload.created !== 'boolean') throw invalidResponse()
    return { created: payload.created, skill: skillDetail(payload.skill) }
  }
}
