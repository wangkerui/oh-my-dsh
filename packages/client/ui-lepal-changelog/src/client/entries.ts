/** User-visible release notes rendered by the Settings changelog page. */
import type { ChangelogKey } from './locales.ts'

/** One released version and its grouped points. */
export interface ChangelogEntry {
  /** Product version, without the release-tag prefix. */
  readonly version: string
  /** Release date in ISO form. */
  readonly releasedAt: string
  readonly groups: readonly {
    readonly title: ChangelogKey
    readonly items: readonly ChangelogKey[]
  }[]
}

/** Newest first. Add one entry per release and keep lepal/LEPAL_CHANGELOG.md in step. */
export const ENTRIES: readonly ChangelogEntry[] = [{
  version: '0.2.1',
  releasedAt: '2026-12-08',
  groups: [
    { title: 'brand.title', items: ['brand.identity', 'brand.startup', 'brand.policy', 'brand.about', 'brand.mission', 'brand.model'] },
    { title: 'skills.title', items: ['skills.entry', 'skills.browse', 'skills.edit', 'skills.archive', 'skills.clawpartner', 'skills.bundled'] },
    { title: 'feedback.title', items: ['feedback.entry'] },
    { title: 'knowledge.title', items: ['knowledge.entry'] },
    { title: 'desktop.title', items: ['desktop.version', 'desktop.updates', 'desktop.command'] },
    { title: 'cli.title', items: ['cli.command', 'cli.home', 'cli.workspace'] },
    { title: 'privacy.title', items: ['privacy.telemetry', 'privacy.legal'] },
    { title: 'account.title', items: ['account.entry'] },
  ],
}]
