/**
 * LePal auth browser half: registers its dictionaries and the single sidebar
 * account launcher menu, which also carries the feedback entry.
 */
import type { Context } from '@deepseek-ai/cordis'
import type { SyncedConfig } from '@deepseek-ai/dsh-client-config/types'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-client-ui-settings/client'
import type {} from '@deepseek-ai/dsh-client-ui-slots/client'
import { LEPAL_AUTH_DEFAULT_FEEDBACK_URL, type LePalAuthSyncedConfig } from '../contract.ts'
import { api } from './api.ts'
import { AuthAction } from './AuthAction.tsx'
import { de, en, es, fr, ja, pt, ru, zh, type LePalAuthKey } from './locales.ts'

const NS = 'lepalAuth'

declare module '@deepseek-ai/dsh-client-ui-slots/client' {
  interface LocaleNamespaceMap {
    /** LePal account menu, feedback entry, and browser sign-in dialog copy. */
    lepalAuth: LePalAuthKey
  }
}

/** Services required by the browser half. */
export const inject = ['slots', 'locale']

/**
 * Register the dictionaries and the account launcher menu in the sidebar's
 * settings seat. The launcher shows the signed-in name and opens the Settings,
 * feedback, and account actions as one menu; registering it replaces the
 * default Settings trigger row content. Priority 1 leaves the upstream account
 * launcher visible when a composition explicitly enables it alongside this one.
 *
 * @param ctx - browser plugin context.
 * @param config - Host-synced feedback destination.
 */
export function apply(ctx: Context, config: SyncedConfig<LePalAuthSyncedConfig>): void {
  ctx.effect(() => ctx.locale.register(NS, { zh, en, ja, es, fr, de, ru, pt }), 'ui-lepal-auth: dictionaries')
  const t = ctx.locale.bind(NS) as (key: LePalAuthKey, params?: Record<string, unknown>) => string
  const readFeedbackUrl = (): URL => {
    const target = new URL(config.feedbackUrl.get() ?? LEPAL_AUTH_DEFAULT_FEEDBACK_URL)
    if (target.protocol !== 'https:') throw new Error('lepal-auth: feedbackUrl must use https')
    return target
  }
  readFeedbackUrl()
  const openFeedback = (): void => {
    window.open(readFeedbackUrl().toString(), '_blank', 'noopener,noreferrer')
  }
  ctx.slots.inject('settings.launcher', () => ctx.slots.register({
    name: 'settings.launcher',
    priority: 1,
    locale: NS,
    inject: () => ({ api, t, openFeedback }),
  }, AuthAction as never))
}
