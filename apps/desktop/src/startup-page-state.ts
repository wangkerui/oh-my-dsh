/** Durable completion state for a one-time startup-page policy. */

import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { writeFileAtomic } from '@deepseek-ai/dsh-atomic-write'

/** File under Desktop's LePal user-data directory; the name preserves earlier releases. */
export const STARTUP_PAGE_STATE_FILENAME = 'welcome.json'

/** Schema version written beside the completion flag. */
const STARTUP_PAGE_STATE_VERSION = 1

/**
 * Resolve the completion-state file for one Desktop user-data directory.
 * @param userData - Electron application user-data directory.
 * @returns Absolute path of the state file.
 */
export function startupPageStatePath(userData: string): string {
  return join(userData, STARTUP_PAGE_STATE_FILENAME)
}

/**
 * Read whether the one-time startup page was completed.
 *
 * A missing, malformed, or unreadable file means incomplete: showing the
 * page again is safe, while skipping it would hide the only branded entry.
 * @param path - Absolute state file path.
 * @returns True only for a valid completed record.
 */
export async function readStartupPageSeen(path: string): Promise<boolean> {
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
    && Reflect.get(value, 'version') === STARTUP_PAGE_STATE_VERSION
    && Reflect.get(value, 'completed') === true
}

/**
 * Record that the user entered the workspace from the one-time startup page.
 * @param path - Absolute state file path.
 * @returns Completion after the replacement is durable.
 */
export async function writeStartupPageSeen(path: string): Promise<void> {
  await writeFileAtomic(path, `${JSON.stringify({ version: STARTUP_PAGE_STATE_VERSION, completed: true })}\n`, { mode: 0o600 })
}
