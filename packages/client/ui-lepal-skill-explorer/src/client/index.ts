/** Browser half: registers the Skill Explorer sidebar row and center panel. */
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-client-ui-layout/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-client-ui-sidebar/client'
import type {} from '@deepseek-ai/dsh-client-ui-slots/client'
import { en, zh, ja, es, fr, de, ru, pt, type SkillExplorerKey } from './locales.ts'
import { SkillExplorerIcon, SkillExplorerPanel } from './panel.tsx'

const NS = 'lepal-skill-explorer'
const PANEL_ID = 'lepal-skill-explorer'
const PANEL_ORDER = 30

declare module '@deepseek-ai/dsh-client-ui-slots/client' {
  interface LocaleNamespaceMap {
    'lepal-skill-explorer': SkillExplorerKey
  }
}

/** Services required by the browser panel. */
export const inject = ['slots', 'locale']

/** Register the locale dictionary, sidebar row, and center page. */
export function apply(ctx: Context): void {
  ctx.effect(() => ctx.locale.register(NS, { zh, en, ja, es, fr, de, ru, pt }), 'lepal-skill-explorer: dictionaries')
  const t = ctx.locale.bind(NS)
  const slots = ctx.slots as {
    inject(key: string, callback: () => () => void): () => void
    register(options: Record<string, unknown>, component: unknown): () => void
  }
  const disposers: Array<() => void> = []
  disposers.push(slots.inject('sidebar.panellist', () => slots.register({
    name: 'sidebar.panellist',
    id: PANEL_ID,
    order: PANEL_ORDER,
    label: () => t('entry.label'),
  }, SkillExplorerIcon)))
  disposers.push(slots.inject('main', () => slots.register({
    name: 'main',
    key: PANEL_ID,
    inject: () => ({ t }),
  }, SkillExplorerPanel)))
  ctx.effect(() => () => { for (const dispose of disposers.splice(0)) dispose() }, 'lepal-skill-explorer: ui mounts')
}
