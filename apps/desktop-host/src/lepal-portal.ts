/** Build-embedded LePal portal service defaults for packaged Desktop Host processes. */
import { readFileSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { z } from 'zod'

const lepalPortalUrl = z.url().refine(value => value.startsWith('http://') || value.startsWith('https://'))

const lepalPortalSchema = z.object({
  origin: lepalPortalUrl,
  authIssuer: lepalPortalUrl,
  feedbackUrl: lepalPortalUrl,
  pluginIndexUrls: z.array(lepalPortalUrl).min(1),
  feedbackToken: z.string().min(1).optional(),
})

/** Service defaults embedded by Desktop packaging from the single LePal portal origin. */
export type LePalPortalDefaults = z.infer<typeof lepalPortalSchema>

/**
 * Parse the `dshLePalPortal` field that Desktop packaging writes into the packaged manifest.
 * @param value Raw manifest value.
 * @returns Validated portal defaults, or `undefined` when the build embeds none.
 * @throws {Error} When the field is present but does not match the packaged format.
 */
export function parsePackagedLePalPortal(value: unknown): LePalPortalDefaults | undefined {
  if (value === undefined) return undefined
  const parsed = lepalPortalSchema.safeParse(value)
  if (!parsed.success) throw new Error('desktop-host: invalid packaged dshLePalPortal metadata')
  return parsed.data
}

/**
 * Read the embedded LePal portal defaults from a packaged application archive.
 * Unpackaged runtimes have no application archive beside the runtime directory and return `undefined`.
 * @param runtimeDir Runtime directory below the packaged archive, or a development runtime directory.
 * @returns Validated portal defaults, or `undefined` when this runtime is not a packaged LePal application.
 * @throws {Error} When the archive manifest exists but cannot be read or carries invalid portal defaults.
 */
export function readPackagedLePalPortal(runtimeDir: string): LePalPortalDefaults | undefined {
  const archive = basename(dirname(runtimeDir)) === 'app.asar' ? dirname(runtimeDir) : undefined
  if (archive === undefined) return undefined
  const manifestPath = join(archive, 'package.json')
  let manifest: unknown
  try {
    manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
  } catch (error) {
    throw new Error(`desktop-host: cannot read the packaged manifest at ${manifestPath}`, { cause: error })
  }
  if (typeof manifest !== 'object' || manifest === null || !('dshLePalPortal' in manifest)) return undefined
  return parsePackagedLePalPortal(manifest.dshLePalPortal)
}

/**
 * Install packaged LePal portal defaults as the lowest-precedence service configuration.
 * Explicit `LEPAL_AUTH_SERVER_URL`, `LEPAL_FEEDBACK_SERVER_URL`, `LEPAL_FEEDBACK_SERVER_TOKEN`,
 * and `LEPAL_PLUGIN_INDEX_URLS` values, including values loaded from `.env` layers, keep priority:
 * these packaged defaults use separate internal variables that the Web configuration reads as fallbacks.
 * @param runtimeDir Runtime directory whose enclosing application archive may carry embedded defaults.
 * @param environment Process environment to update in place; existing internal variables are preserved.
 * @returns Nothing. Unpackaged runtimes and builds without embedded defaults are unchanged.
 */
export function installPackagedLePalPortalEnvironment(
  runtimeDir: string,
  environment: NodeJS.ProcessEnv = process.env,
): void {
  const portal = readPackagedLePalPortal(runtimeDir)
  if (portal === undefined) return
  const defaults: Record<string, string> = {
    LEPAL_PACKAGED_AUTH_SERVER_URL: portal.authIssuer,
    LEPAL_PACKAGED_FEEDBACK_SERVER_URL: portal.feedbackUrl,
    LEPAL_PACKAGED_PLUGIN_INDEX_URLS: JSON.stringify(portal.pluginIndexUrls),
    ...portal.feedbackToken === undefined ? {} : { LEPAL_PACKAGED_FEEDBACK_SERVER_TOKEN: portal.feedbackToken },
  }
  for (const [name, value] of Object.entries(defaults)) {
    if (environment[name] === undefined) environment[name] = value
  }
}
