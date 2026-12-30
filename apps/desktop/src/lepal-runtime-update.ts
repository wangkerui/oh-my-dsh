/** Runtime LePal update-server overrides from profile/home cordis.patch.yml and packaged update metadata. */
import { existsSync, readFileSync } from 'node:fs'
import { dirname, isAbsolute, join } from 'node:path'
import { load as loadYaml } from 'js-yaml'
import { loadOptionalPatches } from '@deepseek-ai/dsh-app-boot'
import type { DesktopPolicyConfig } from './mandatory-update-policy.ts'

function record(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined
}

function applyLePalServicesPatch(
  config: Record<string, unknown> | undefined,
  candidate: unknown,
): Record<string, unknown> | undefined {
  const patch = record(candidate)
  if (patch === undefined) return config
  let current = config
  const insert: readonly unknown[] = Array.isArray(patch.insert) ? patch.insert as readonly unknown[] : []
  const entries: unknown[] = [patch, ...insert]
  for (const entry of entries) {
    const row = record(entry)
    if (row?.id !== 'lepal-services' || row.config === undefined) continue
    const next = record(row.config)
    if (next === undefined) throw new Error('desktop update: lepal-services config in cordis.patch.yml must be a mapping')
    current = next
  }
  return current
}

function literalUpdateOrigin(raw: unknown, allowInsecureHttp: boolean): string | undefined {
  if (raw === undefined || raw === null) return undefined
  if (typeof raw !== 'string') {
    throw new Error('desktop update: lepal-services.updateServerUrl in cordis.patch.yml must be a literal HTTP(S) origin')
  }
  const value = raw.trim()
  if (value === '') return undefined
  let url: URL
  try { url = new URL(value) } catch {
    throw new Error('desktop update: lepal-services.updateServerUrl must be an absolute HTTP(S) origin')
  }
  const httpAllowed = url.protocol === 'http:' && allowInsecureHttp
  if ((url.protocol !== 'https:' && !httpAllowed)
    || url.username !== '' || url.password !== '' || url.pathname !== '/' || url.search !== '' || url.hash !== '') {
    throw new Error(allowInsecureHttp
      ? 'desktop update: lepal-services.updateServerUrl must be an HTTP(S) origin without credentials, path, query, or fragment'
      : 'desktop update: lepal-services.updateServerUrl must be an HTTPS origin without credentials, path, query, or fragment')
  }
  return url.origin
}

/**
 * Read a runtime update-server origin from the profile and home `cordis.patch.yml`.
 * Later layers replace the `lepal-services` row config, matching Cordis patch semantics.
 * @param profileDir Desktop profile directory containing its `cordis.patch.yml`.
 * @param allowInsecureHttp Whether the packaged policy deployment permits HTTP test origins.
 * @returns Normalized update origin, or undefined when the row does not override it.
 * @throws {Error} When the patch cannot be parsed or `updateServerUrl` is not a valid literal origin.
 */
export function readLePalRuntimeUpdateServerUrl(profileDir: string, allowInsecureHttp: boolean): string | undefined {
  const homeDir = isAbsolute(profileDir) ? dirname(dirname(profileDir)) : undefined
  let config: Record<string, unknown> | undefined
  const files = [join(profileDir, 'cordis.patch.yml'), ...homeDir === undefined ? [] : [join(homeDir, 'cordis.patch.yml')]]
  for (const file of files) {
    const patches = loadOptionalPatches('lepal', file)
    if (patches === undefined) continue
    for (const patch of patches) config = applyLePalServicesPatch(config, patch)
  }
  return literalUpdateOrigin(config?.updateServerUrl, allowInsecureHttp)
}

/**
 * Point the packaged generic update feed at a runtime origin while keeping its
 * packaged release prefix, platform directory, channel path, and query.
 * @param resourcesDir Packaged resources directory containing `app-update.yml`.
 * @param updateServerUrl Validated runtime update origin.
 * @returns Overridden generic feed base URL, or undefined when the build has no packaged update source.
 * @throws {Error} When the packaged feed metadata exists but is not a readable generic provider.
 */
export function resolveLePalRuntimeUpdateFeedUrl(resourcesDir: string, updateServerUrl: string): string | undefined {
  const path = join(resourcesDir, 'app-update.yml')
  if (!existsSync(path)) return undefined
  let parsed: unknown
  try { parsed = loadYaml(readFileSync(path, 'utf8')) } catch (error) {
    throw new Error('desktop update: cannot parse the packaged app-update.yml', { cause: error })
  }
  const config = record(parsed)
  if (config === undefined || config.provider !== 'generic' || typeof config.url !== 'string') {
    throw new Error('desktop update: packaged app-update.yml must describe a generic feed')
  }
  const original = new URL(config.url)
  return `${new URL(updateServerUrl).origin}${original.pathname}${original.search}`
}

/**
 * Apply a runtime update-server origin to the validated mandatory-update policy.
 * The new origin also becomes an allowed policy page/auth origin so a blocking
 * decision hosted by the overridden server can display its download/login pages.
 * @param config Packaged or development policy configuration, if any.
 * @param updateServerUrl Validated runtime update origin.
 * @returns Policy configuration using the runtime server, or undefined when policy is disabled.
 */
export function applyLePalRuntimeUpdatePolicy(
  config: DesktopPolicyConfig | undefined,
  updateServerUrl: string,
): DesktopPolicyConfig | undefined {
  if (config === undefined) return undefined
  const includeOrigin = (origins: readonly string[]): readonly string[] =>
    origins.includes(updateServerUrl) ? origins : [...origins, updateServerUrl]
  return {
    ...config,
    origin: updateServerUrl,
    allowedPageOrigins: includeOrigin(config.allowedPageOrigins),
    allowedAuthOrigins: config.authentication === 'feishu-test' ? includeOrigin(config.allowedAuthOrigins) : config.allowedAuthOrigins,
  }
}
