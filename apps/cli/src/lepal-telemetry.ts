/** LePal launcher policy for the inherited Session-telemetry opt-out switch. */

/**
 * Resolve the launch-time telemetry opt-out for LePal. An explicit
 * `DSH_TELEMETRY_DISABLED` value always wins; when it is absent, a non-blank
 * `LEPAL_FEEDBACK_SERVER_URL`, or the packaged fallback embedded as
 * `LEPAL_PACKAGED_FEEDBACK_SERVER_URL`, opts into feedback uploads and every
 * other environment keeps the upstream collector disabled.
 * @param env - process environment after layered `.env` files were applied.
 * @returns the value passed to profile boot as `telemetryDisabledEnv`.
 */
export function resolveLePalTelemetryDisabledEnv(env: NodeJS.ProcessEnv): string | undefined {
  if (env.DSH_TELEMETRY_DISABLED !== undefined) return env.DSH_TELEMETRY_DISABLED
  return env.LEPAL_FEEDBACK_SERVER_URL?.trim() || env.LEPAL_PACKAGED_FEEDBACK_SERVER_URL?.trim() ? '' : '1'
}
