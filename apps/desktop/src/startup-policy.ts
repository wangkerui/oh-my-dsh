/** Decide whether one Desktop process launch opens the branded startup page. */
import type { DesktopStartupPagePolicy } from './settings-file.ts'

/** Facts the startup policy reads at process launch. */
export interface StartupPageFacts {
  /** A completion record from a one-time policy exists. */
  readonly seen: boolean
  /** A stored account credential identifies the user. */
  readonly signedIn: boolean
}

/**
 * Resolve one launch's decision without mutating the record.
 * @param policy - Configured startup-page policy.
 * @param facts - Persisted completion and current sign-in state.
 * @returns Whether this launch opens the startup page.
 */
export function shouldShowStartupPage(policy: DesktopStartupPagePolicy, facts: StartupPageFacts): boolean {
  switch (policy) {
    case 'every-launch': return true
    case 'once': return !facts.seen
    case 'signed-out': return !facts.signedIn
    default: {
      const exhaustive: never = policy
      return exhaustive
    }
  }
}
