/** Runtime LePal client service addresses resolved from patch config, packaged defaults, and the portal origin. */
import { Context, Service } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'

/** Client service addresses consumed by LePal Host plugins. */
export interface LePalServices {
  /** Browser-facing auth server origin. */
  readonly authServerUrl: string
  /** Full OTLP/HTTP logs endpoint, or undefined when feedback upload is not configured. */
  readonly feedbackServerUrl: string | undefined
  /** Optional Bearer token sent to the feedback endpoint. */
  readonly feedbackServerToken: string | undefined
  /** Ordered plugin index URLs shown in Discover. */
  readonly pluginIndexUrls: readonly string[]
}

/** Runtime overrides set by the `lepal-services` row in a profile or home `cordis.patch.yml`. */
export interface Config {
  /** Auth server origin overriding the packaged and portal-derived default. */
  authServerUrl?: string
  /** Full feedback collector URL overriding the packaged and portal-derived default. */
  feedbackServerUrl?: string
  /** Feedback Bearer token overriding the packaged default. */
  feedbackServerToken?: string
  /** Plugin index URLs overriding the packaged and portal-derived defaults. */
  pluginIndexUrls?: string[]
  /**
   * Update server origin consumed by Desktop's Electron updater and mandatory-update policy.
   * The packaged release prefix, target directory, and channel path are preserved.
   */
  updateServerUrl?: string
}

/** Validated runtime override fields for {@link LePalServicesProvider}. */
export const Config: z<Config> = z.object({
  authServerUrl: z.string(),
  feedbackServerUrl: z.string(),
  feedbackServerToken: z.string(),
  pluginIndexUrls: z.array(z.string()),
  updateServerUrl: z.string(),
})

declare module '@deepseek-ai/cordis' {
  interface Context {
    /** Resolved LePal client service addresses, provided by `@deepseek-ai/dsh-lepal-services`. */
    lepalServices: LePalServices
  }
}

const DEFAULT_AUTH_SERVER_URL = 'http://127.0.0.1:8080'

function nonBlank(value: string | undefined): string | undefined {
  const trimmed = value?.trim()
  return trimmed === undefined || trimmed === '' ? undefined : trimmed
}

/**
 * Resolve effective service addresses. Explicit fields from a Cordis patch win,
 * then packaged Desktop defaults, then the shared `LEPAL_PORTAL_URL` source/development
 * fallback, and finally local-development defaults. Runtime per-service environment
 * variables are intentionally not consulted. The packaged feedback token is reused
 * only while the effective feedback URL is still the packaged endpoint; overriding
 * the URL requires its own token to avoid sending one deployment's ingest credential
 * to another collector.
 * @param config Runtime overrides from the `lepal-services` row.
 * @param environment Process environment, including packaged `LEPAL_PACKAGED_*` defaults.
 * @returns Resolved addresses and token for the current process.
 * @throws {Error} When a portal or JSON index setting cannot be parsed.
 */
export function resolveLePalServices(config: Config = {}, environment: NodeJS.ProcessEnv = process.env): LePalServices {
  const portal = nonBlank(environment.LEPAL_PORTAL_URL)
  const portalOrigin = portal === undefined ? undefined : new URL(portal).origin
  const authServerUrl = nonBlank(config.authServerUrl)
    ?? nonBlank(environment.LEPAL_PACKAGED_AUTH_SERVER_URL)
    ?? portalOrigin
    ?? DEFAULT_AUTH_SERVER_URL
  const packagedFeedbackServerUrl = nonBlank(environment.LEPAL_PACKAGED_FEEDBACK_SERVER_URL)
  const feedbackServerUrl = nonBlank(config.feedbackServerUrl)
    ?? packagedFeedbackServerUrl
    ?? (portal === undefined ? undefined : new URL('/v1/logs', portal).href)
  const packagedFeedbackServerToken = nonBlank(environment.LEPAL_PACKAGED_FEEDBACK_SERVER_TOKEN)
  const packagedTokenApplies = packagedFeedbackServerUrl !== undefined && feedbackServerUrl === packagedFeedbackServerUrl
  const feedbackServerToken = nonBlank(config.feedbackServerToken)
    ?? (packagedTokenApplies ? packagedFeedbackServerToken : undefined)
  let pluginIndexUrls: string[]
  if (config.pluginIndexUrls !== undefined) {
    pluginIndexUrls = [...config.pluginIndexUrls]
  } else {
    const rawIndexes = nonBlank(environment.LEPAL_PACKAGED_PLUGIN_INDEX_URLS)
    if (rawIndexes !== undefined) {
      const parsed: unknown = JSON.parse(rawIndexes)
      if (!Array.isArray(parsed)) throw new Error('lepal-services: plugin index URLs must be a JSON array of strings')
      const urls: string[] = []
      for (const item of parsed) {
        if (typeof item !== 'string') throw new Error('lepal-services: plugin index URLs must be a JSON array of strings')
        urls.push(item)
      }
      pluginIndexUrls = urls
    } else {
      pluginIndexUrls = portal === undefined
        ? []
        : [new URL('/private/index.json', portal).href, new URL('/public/index.json', portal).href]
    }
  }
  return { authServerUrl, feedbackServerUrl, feedbackServerToken, pluginIndexUrls }
}

/** Provides {@link LePalServices} from runtime Cordis patch overrides and packaging defaults. */
export default class LePalServicesProvider extends Service implements LePalServices {
  static Config = Config

  /** Browser-facing auth server origin. */
  readonly authServerUrl: string
  /** Full OTLP/HTTP logs endpoint, or undefined when feedback upload is not configured. */
  readonly feedbackServerUrl: string | undefined
  /** Optional Bearer token sent to the feedback endpoint. */
  readonly feedbackServerToken: string | undefined
  /** Ordered plugin index URLs shown in Discover. */
  readonly pluginIndexUrls: readonly string[]

  /**
   * @param ctx Host context that owns this service.
   * @param config Runtime override fields from the mounted `lepal-services` row.
   */
  constructor(ctx: Context, config: Config = {}) {
    super(ctx, 'lepalServices')
    const resolved = resolveLePalServices(config)
    this.authServerUrl = resolved.authServerUrl
    this.feedbackServerUrl = resolved.feedbackServerUrl
    this.feedbackServerToken = resolved.feedbackServerToken
    this.pluginIndexUrls = resolved.pluginIndexUrls
  }
}
