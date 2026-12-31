/**
 * Gate for forbidden credential or endpoint environment inlines in shipped
 * Cordis configuration.
 * @module scripts/verify-config-source-ownership
 */

import { globSync, readFileSync } from 'node:fs'
import { resolve, sep } from 'node:path'

const ROOT = resolve(import.meta.dirname, '..')

/** Shipped Cordis configuration these rules apply to. */
const SHIPPED_CONFIG_GLOBS = [
  'apps/*/config/**/*.yml',
  // Bundle identity comes from the package manifest, not the domain directory.
  'packages/*/*/cordis.patch.yml',
  'packages/*/*/presets/*.patch.yml',
  // The Python runtime ships its own default composition inside the wheel.
  'python/*/src/**/cordis.yml',
]

/** Ordinary single-line configuration assignments this source check inspects; not full YAML analysis. */
const INLINE_DENY = /^\s*(apiKey|baseURL|apiKeyEnv|authToken|headers)\s*:\s*!!js\b(.*)$/

/** Direct reads of the ambient process environment, which skip the launch snapshot and service owners. */
const PROCESS_ENV = /\bprocess\s*\.\s*env\b|\bprocess\s*\[\s*['"]env['"]\s*\]/

/** A value resolved by a Cordis context owner, such as a service or the launch environment snapshot. */
const SERVICE_SOURCE = /\bctx\s*\.\s*(?:get|reflect\.get)\s*\(/

/**
 * Whether one shipped configuration line inlines a credential or endpoint in
 * the rejected form: a literal expression, or one reading `process.env`.
 * @param line - one raw line of shipped Cordis configuration.
 * @returns true when the line assigns a denied key a literal or process-environment expression.
 */
export function isInlineEnvironmentSource(line: string): boolean {
  const match = INLINE_DENY.exec(line)
  if (match === null) return false
  const expression = match[2] ?? ''
  if (PROCESS_ENV.test(expression)) return true
  return !SERVICE_SOURCE.test(expression)
}

/** Return every forbidden inline environment form in shipped configuration. */
export function collectConfigSourceOwnershipViolations(root: string): string[] {
  const failures: string[] = []
  for (const glob of SHIPPED_CONFIG_GLOBS) {
    for (const file of globSync(glob, { cwd: root })) {
      const rel = file.split(sep).join('/')
      readFileSync(resolve(root, rel), 'utf8').split('\n').forEach((line, index) => {
        if (!isInlineEnvironmentSource(line)) return
        failures.push(
          `${rel}:${String(index + 1)}: inlines a credential or endpoint from the environment.`
          + ' The adapter resolves apiKeyEnv through ctx.credentials and the endpoint through the'
          + ' environment snapshot; inlining here bypasses both ladders.',
        )
      })
    }
  }
  return failures
}

if (process.argv[1] && import.meta.filename === resolve(process.argv[1])) {
  const failures = collectConfigSourceOwnershipViolations(ROOT)
  if (failures.length > 0) {
    process.stderr.write('verify-config-source-ownership: configuration source ownership violated:\n')
    for (const failure of failures) process.stderr.write(`  ${failure}\n`)
    process.exit(1)
  }

  process.stdout.write(
    'verify-config-source-ownership: no credential or endpoint uses the ordinary inline environment form'
    + ' in shipped configuration.\n',
  )
}
