/** Durable completion state for the one-time LePal welcome window. */

import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { writeFileAtomic } from '@deepseek-ai/dsh-atomic-write'

/** File under Desktop's LePal user-data directory. */
export const WELCOME_STATE_FILENAME = 'welcome.json'

/** Schema version written beside the completion flag. */
const WELCOME_STATE_VERSION = 1

/**
 * Resolve the welcome-state file for one Desktop user-data directory.
 * @param userData - Electron application user-data directory.
 * @returns Absolute path of the state file.
 */
export function welcomeStatePath(userData: string): string {
  return join(userData, WELCOME_STATE_FILENAME)
}

/**
 * Read whether the user completed the first-run welcome.
 *
 * A missing, malformed, or unreadable file means incomplete: showing the
 * welcome again is safe, while skipping it would hide the only product
 * introduction. The caller may log an unreadable-file diagnostic.
 * @param path - Absolute welcome-state file path.
 * @returns True only for a valid completed record.
 */
export async function readWelcomeCompleted(path: string): Promise<boolean> {
  let text: string
  try {
    text = await readFile(path, 'utf8')
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code
    if (code !== 'ENOENT' && code !== 'EACCES') throw error
    return false
  }
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch (error) {
    if (error instanceof SyntaxError) return false
    throw error
  }
  return typeof value === 'object' && value !== null
    && Reflect.get(value, 'version') === WELCOME_STATE_VERSION
    && Reflect.get(value, 'completed') === true
}

/**
 * Record that the user completed the first-run welcome.
 * @param path - Absolute welcome-state file path.
 * @returns Completion after the replacement is durable.
 */
export async function writeWelcomeCompleted(path: string): Promise<void> {
  await writeFileAtomic(path, `${JSON.stringify({ version: WELCOME_STATE_VERSION, completed: true })}\n`, { mode: 0o600 })
}
