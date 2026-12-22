/** Resolve LePal's unified portal origin into packaging settings and packaged service defaults. */

/** Packaging setting that supplies the LePal portal origin. */
export const LEPAL_PORTAL_URL: 'LEPAL_PORTAL_URL'

/** Optional client-visible feedback ingest token embedded beside the feedback URL. */
export const LEPAL_FEEDBACK_SERVER_TOKEN: 'LEPAL_FEEDBACK_SERVER_TOKEN'

/** Default test update release ID shared with the portal's default test deployment. */
export const LEPAL_DEFAULT_UPDATE_RELEASE_ID: '0123456789abcdef0123456789abcdef'

/** Client service defaults derived from one portal origin. */
export interface LePalPortalServices {
  origin: string
  authIssuer: string
  feedbackUrl: string
  pluginIndexUrls: string[]
}

/**
 * Normalize one LePal portal origin and reject values that are not a plain HTTP(S) origin.
 * @param value Configured portal URL.
 * @returns Normalized origin without a trailing slash.
 */
export function resolveLePalPortalOrigin(value: string): string

/**
 * Derive every LePal client service URL from the portal origin.
 * @param value Configured portal URL.
 * @returns Resolved client service defaults.
 */
export function resolveLePalPortalServices(value: string): LePalPortalServices

/**
 * Fill packaging settings that the single portal origin owns.
 * @param environment File-owned packaging settings.
 * @returns A new environment with derived LePal packaging defaults.
 */
export function resolveLePalPortalPackagingEnvironment(environment: NodeJS.ProcessEnv): NodeJS.ProcessEnv
