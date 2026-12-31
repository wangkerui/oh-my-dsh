/**
 * LePal changelog plugin, browser half: registers the Settings
 * `settings.section` page and its dictionaries. Entries are bundled data,
 * so the page needs no Host or network access.
 */
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-client-ui-settings/client'
import { ChangelogSection } from './ChangelogSection.tsx'
import { de, en, es, fr, ja, pt, ru, zh, type ChangelogKey } from './locales.ts'

const NS = 'changelog'

declare module '@deepseek-ai/dsh-client-ui-slots/client' {
  interface LocaleNamespaceMap {
    'changelog': ChangelogKey
  }
}

/** Services required by the Settings page. */
export const inject = ['slots', 'locale']

/**
 * @param ctx - plugin-owned Client context.
 */
export function apply(ctx: Context): void {
  ctx.effect(() => ctx.locale.register(NS, { zh, en, ja, es, fr, de, ru, pt }), 'ui-lepal-changelog: dictionaries')
  const t = ctx.locale.bind(NS) as (key: ChangelogKey) => string
  ctx.slots.inject('settings.section', () => ctx.slots.register({
    name: 'settings.section',
    id: 'changelog',
    order: 90,
    label: () => t('nav'),
    locale: NS,
  }, ChangelogSection))
}
