/** Pure resolution of LePal client service addresses from patch config and the process environment. */
import z from '@deepseek-ai/schemastery'
import type { Config, LePalServices } from './index.ts'

/** Validated runtime override fields for the LePal service rows. */
export const LePalServicesConfigSchema: z<Config> = z.object({
  authServerUrl: z.string(),
  feedbackServerUrl: z.string(),
  feedbackServerToken: z.string(),
  pluginIndexUrls: z.array(z.string()),
  updateServerUrl: z.string(),
})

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
