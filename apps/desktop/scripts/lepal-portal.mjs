/** Resolve LePal's unified portal origin into packaging settings and packaged service defaults. */

/** Packaging setting that supplies the LePal portal origin. */
export const LEPAL_PORTAL_URL = 'LEPAL_PORTAL_URL'

/** Optional client-visible feedback ingest token embedded beside the feedback URL. */
export const LEPAL_FEEDBACK_SERVER_TOKEN = 'LEPAL_FEEDBACK_SERVER_TOKEN'

/**
 * Release ID used by the portal's default test update deployment
 * (`LEPAL_UPDATE_SERVER_RELEASE_ID` in `lepal-portal`). An explicit
 * `DOWNLOAD_TEST_RELEASE_ID` selects another portal release ID.
 */
export const LEPAL_DEFAULT_UPDATE_RELEASE_ID = '0123456789abcdef0123456789abcdef'

/**
 * Normalize one LePal portal origin and reject values that are not a plain HTTP(S) origin.
 * @param {string} value Configured portal URL.
 * @returns {string} Normalized origin without a trailing slash.
 * @throws {Error} When the value is not an HTTP(S) origin or names an upstream DeepSeek service.
 */
export function resolveLePalPortalOrigin(value) {
  let url
  try { url = new URL(value) }
  catch { throw new Error(`${LEPAL_PORTAL_URL} must be an absolute HTTP(S) origin`) }
  if ((url.protocol !== 'https:' && url.protocol !== 'http:') || url.username !== '' || url.password !== ''
    || url.pathname !== '/' || url.search !== '' || url.hash !== '') {
    throw new Error(`${LEPAL_PORTAL_URL} must be an HTTP(S) origin without credentials, path, query, or fragment`)
  }
  if (url.hostname === 'deepseek.com' || url.hostname.endsWith('.deepseek.com')) {
    throw new Error(`${LEPAL_PORTAL_URL} must name a LePal-owned origin, not the upstream DeepSeek service`)
  }
  return url.origin
}

/**
 * Derive every LePal client service URL from the portal origin.
 * The portal routes match `lepal-portal`: accounts at `/`, feedback at `/v1/logs`,
 * and the official and public plugin indexes at `/private/index.json` and `/public/index.json`.
 * @param {string} value Configured portal URL.
 * @returns {{
 *   origin: string,
 *   authIssuer: string,
 *   feedbackUrl: string,
 *   pluginIndexUrls: string[],
 * }} Resolved client service defaults.
 */
export function resolveLePalPortalServices(value) {
  const origin = resolveLePalPortalOrigin(value)
  return {
    origin,
    authIssuer: origin,
    feedbackUrl: `${origin}/v1/logs`,
    pluginIndexUrls: [`${origin}/private/index.json`, `${origin}/public/index.json`],
  }
}

function nonBlank(value) {
  const trimmed = value?.trim()
  return trimmed === undefined || trimmed === '' ? undefined : trimmed
}

/**
 * Fill packaging settings that the single portal origin owns.
 * Explicit per-service settings win, so existing files that already set an origin,
 * release ID, or policy keep their values. The default update release ID is the
 * portal's default test deployment ID; portal production deployment is not used here.
 * @param {NodeJS.ProcessEnv} environment File-owned packaging settings.
 * @returns {NodeJS.ProcessEnv} A new environment with derived LePal packaging defaults.
 */
export function resolveLePalPortalPackagingEnvironment(environment) {
  const portalValue = nonBlank(environment[LEPAL_PORTAL_URL])
  if (portalValue === undefined) return { ...environment }
  const services = resolveLePalPortalServices(portalValue)
  const token = nonBlank(environment[LEPAL_FEEDBACK_SERVER_TOKEN])
  if (token !== undefined && /[\r\n\0]/u.test(token)) {
    throw new Error(`${LEPAL_FEEDBACK_SERVER_TOKEN} cannot contain a line break or NUL character`)
  }
  const resolved = {
    ...environment,
    [LEPAL_PORTAL_URL]: services.origin,
    DOWNLOAD_TEST_ORIGIN: nonBlank(environment.DOWNLOAD_TEST_ORIGIN) ?? services.origin,
    DOWNLOAD_TEST_RELEASE_ID: nonBlank(environment.DOWNLOAD_TEST_RELEASE_ID) ?? LEPAL_DEFAULT_UPDATE_RELEASE_ID,
    DSH_DESKTOP_MANDATORY_UPDATE_TEST_ORIGIN: nonBlank(environment.DSH_DESKTOP_MANDATORY_UPDATE_TEST_ORIGIN) ?? services.origin,
    DSH_DESKTOP_MANDATORY_UPDATE_CONFIG: nonBlank(environment.DSH_DESKTOP_MANDATORY_UPDATE_CONFIG)
      ?? JSON.stringify({ allowedAuthOrigins: [services.origin] }),
  }
  if (token === undefined) delete resolved[LEPAL_FEEDBACK_SERVER_TOKEN]
  else resolved[LEPAL_FEEDBACK_SERVER_TOKEN] = token
  return resolved
}
