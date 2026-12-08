/** Operations available to the isolated native welcome renderer. */

import type { DesktopLocale } from './locale.ts'

/** Private native startup-page channels, installed only while its window exists. */
export const WELCOME_IPC = {
  enter: 'dsh-welcome:enter',
} as const

/** Host-owned operations used by the startup page. */
export interface WelcomeOperations {
  /**
   * Enter the workspace from the per-launch brand page.
   * @returns completion after the main window becomes visible.
   */
  enterWorkspace(): Promise<void>
}

/** The renderer receives localized copy and the only workspace entry operation. */
export type WelcomeApi = DesktopLocale & WelcomeOperations
