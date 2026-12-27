/** LePal launcher policy for the inherited Session-telemetry opt-out switch. */

/** One composed Cordis patch entry relevant to runtime feedback configuration. */
export interface LePalRuntimePatch {
  readonly id?: unknown
  readonly config?: unknown
  readonly insert?: unknown
}

function record(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined
}

function nonBlank(value: unknown): boolean {
  return typeof value === 'string' ? value.trim() !== '' : value !== undefined && value !== null
}

function patchEnablesFeedback(patch: Record<string, unknown>): boolean {
  const config = record(patch.config)
  if (config === undefined) return false
  if (patch.id === 'lepal-services') return nonBlank(config.feedbackServerUrl)
  if (patch.id !== 'session-telemetry-otel') return false
  if (config.mode === 'DISABLED') return false
  if (config.mode === 'FEEDBACK_ONLY') return true
  const url = record(config.exporter)?.url
  return typeof url === 'string' && url.trim() !== ''
}

/**
 * Detect a composed patch layer that explicitly configures a feedback collector.
 * The shipped web-app defaults use `!!js` expressions; only literal user values
 * (or a `lepal-services.feedbackServerUrl`/telemetry URL override) count as opt-in.
 * @param patches Composed bundle, profile, home, and overlay patch layers.
 * @returns Whether a patch explicitly enables a feedback collector at runtime.
 */
export function hasExplicitLePalFeedbackConfiguration(patches: readonly LePalRuntimePatch[]): boolean {
  for (const candidate of patches) {
    const patch = record(candidate)
    if (patch === undefined) continue
    if (patchEnablesFeedback(patch)) return true
    if (Array.isArray(patch.insert)) {
      for (const inserted of patch.insert) {
        const entry = record(inserted)
        if (entry !== undefined && patchEnablesFeedback(entry)) return true
      }
    }
  }
  return false
}

/**
 * Resolve the launch-time telemetry opt-out for LePal. An explicit
 * `DSH_TELEMETRY_DISABLED` value always wins; when it is absent, the packaged
 * built-in embedded as `LEPAL_PACKAGED_FEEDBACK_SERVER_URL`, a source/development
 * `LEPAL_PORTAL_URL`, or an explicit runtime `cordis.patch.yml` feedback
 * configuration opts into feedback uploads and every other environment keeps
 * the upstream collector disabled. Per-service environment URLs are not consulted.
 * @param env - process environment after layered `.env` files were applied.
 * @param runtimeFeedbackConfigured - whether a composed runtime patch explicitly configures a feedback endpoint.
 * @returns the value passed to profile boot as `telemetryDisabledEnv`.
 */
export function resolveLePalTelemetryDisabledEnv(
  env: NodeJS.ProcessEnv,
  runtimeFeedbackConfigured = false,
): string | undefined {
  if (env.DSH_TELEMETRY_DISABLED !== undefined) return env.DSH_TELEMETRY_DISABLED
  return env.LEPAL_PACKAGED_FEEDBACK_SERVER_URL?.trim() || env.LEPAL_PORTAL_URL?.trim() || runtimeFeedbackConfigured ? '' : '1'
}
