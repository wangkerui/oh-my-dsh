/** Operations available to the isolated native welcome renderer. */

import type { DesktopLocale } from './locale.ts'

/** Private native welcome channels, installed only while its window exists. */
export const WELCOME_IPC = {
  complete: 'dsh-welcome:complete',
} as const

/** Host-owned operations used by the welcome window. */
export interface WelcomeOperations {
  /**
   * Record completion and enter the workspace.
   * @returns completion after the main window becomes visible.
   */
  completeWelcome(): Promise<void>
}

/** The renderer receives localized copy and the only completion operation. */
export type WelcomeApi = DesktopLocale & WelcomeOperations

/** First-run facts supplied after Desktop preferences and persisted state load. */
export interface WelcomeEntryState {
  /** Whether a valid completion record already exists. */
  readonly completed: boolean
}

/**
 * Decide whether startup shows the one-time welcome.
 * @param state - Persisted completion state.
 * @returns True only before the user completes the welcome.
 */
export function needsWelcome(state: WelcomeEntryState): boolean {
  return !state.completed
}
