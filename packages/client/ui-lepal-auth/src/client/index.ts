/**
 * LePal auth browser half: registers its dictionaries and the account entry
 * above Settings in the sidebar footer.
 */
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-client-ui-sidebar/client'
import type {} from '@deepseek-ai/dsh-client-ui-slots/client'
import { api } from './api.ts'
import { AuthAction } from './AuthAction.tsx'
import { en, zh, type LePalAuthKey } from './locales.ts'

const NS = 'lepalAuth'

declare module '@deepseek-ai/dsh-client-ui-slots/client' {
  interface LocaleNamespaceMap {
    /** LePal account entry and browser sign-in dialog copy. */
    lepalAuth: LePalAuthKey
  }
}

/** Services required by the browser half. */
export const inject = ['slots', 'locale']

/**
 * Register the dictionaries and the footer entry.
 *
 * The entry uses the existing `sidebar.footer.action` seat shared with the
 * LePal feedback entry. Order 60 places the account row below feedback and
 * directly above Settings.
 *
 * @param ctx - browser plugin context.
 */
export function apply(ctx: Context): void {
  ctx.effect(() => ctx.locale.register(NS, { en, zh }), 'ui-lepal-auth: dictionaries')
  const t = ctx.locale.bind(NS) as (key: LePalAuthKey, params?: Record<string, unknown>) => string
  ctx.slots.inject('sidebar.footer.action', () => ctx.slots.register({
    name: 'sidebar.footer.action',
    id: 'lepal-auth',
    order: 60,
    locale: NS,
    inject: () => ({ api, t }),
  }, AuthAction as never))
}
