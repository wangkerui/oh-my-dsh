/** Startup policy for optional Electron shell preferences, independent of the Host. */
import {
  DesktopSettingsFile, type DesktopStartupPagePolicy, type DesktopUpdatePreferences,
} from './settings-file.ts'

/** Default startup-page policy: the brand page appears on every process launch. */
export const DEFAULT_STARTUP_PAGE_POLICY: DesktopStartupPagePolicy = 'every-launch'

/** Resolved shell preferences; channel failures do not disable a valid popup preference. */
export interface DesktopSettings {
  readonly updates: Pick<DesktopUpdatePreferences, 'allowTestAuthPopupWindow'>
  readonly startupPage: DesktopStartupPagePolicy
}

/**
 * Initialize the shared document explicitly at startup, then resolve shell preferences.
 * @param userData - Electron userData, independent of DSH_HOME.
 * @returns Validated preferences, with defaults and a diagnostic on failure; changes require restart.
 */
export async function readDesktopSettings(userData: string): Promise<DesktopSettings> {
  const file = new DesktopSettingsFile(userData)
  const result = await file.initialize()
  const preference = result.kind === 'ready' ? result.fields.allowTestAuthPopupWindow : undefined
  const startupPage = result.kind === 'ready' ? result.fields.startupPage : undefined
  const policy = startupPage?.kind === 'valid' ? startupPage.value : DEFAULT_STARTUP_PAGE_POLICY
  const popup = preference?.kind === 'valid' ? preference.value : false
  const error = result.kind === 'error'
    ? result.error
    : preference?.kind === 'invalid'
      ? preference.error
      : startupPage?.kind === 'invalid' ? startupPage.error : undefined
  if (error) {
    try { console.warn(`desktop settings: ${file.path}: using defaults because settings could not be loaded`, error) } catch (_logError) {
      // Optional startup and popup settings still resolve to their defaults when diagnostics are unavailable.
    }
  }
  return { updates: { allowTestAuthPopupWindow: popup }, startupPage: policy }
}
