/**
 * WeKnora configuration page, browser half: registers the Settings section and
 * its navigation icon. The Host half serves the authenticated route.
 */
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-client-ui-settings/client'
import { api } from './api.ts'
import { WeknoraConfigIcon } from './Icon.tsx'
import { WeknoraConfigPage } from './Page.tsx'
import { en, zh, ja, es, fr, de, ru, pt, type WeknoraConfigKey } from './locales.ts'

/** Dictionary namespace owned by this plugin. */
const NS = 'weknoraConfig'

/** Settings section id shared by the page and its navigation icon. */
const SECTION_ID = 'weknora-config'

declare module '@deepseek-ai/dsh-client-ui-slots/client' {
  interface LocaleNamespaceMap {
    /** WeKnora configuration page copy. */
    weknoraConfig: WeknoraConfigKey
  }
}

/** Services required by the browser half. */
export const inject = ['slots', 'locale']

/**
 * Register the dictionaries, Settings section, and navigation icon.
 * @param ctx - browser plugin context.
 */
export function apply(ctx: Context): void {
  ctx.effect(() => ctx.locale.register(NS, { zh, en, ja, es, fr, de, ru, pt }), 'ui-lepal-weknora-config: dictionaries')
  const t = ctx.locale.bind(NS) as (key: WeknoraConfigKey) => string
  ctx.slots.inject('settings.section', () => ctx.slots.register({
    name: 'settings.section',
    id: SECTION_ID,
    order: 80,
    label: () => t('title'),
    locale: NS,
    inject: () => ({ api }),
  }, WeknoraConfigPage))
  ctx.slots.inject('settings.section.icon', () => ctx.slots.register({
    name: 'settings.section.icon',
    id: SECTION_ID,
    locale: NS,
  }, WeknoraConfigIcon))
}
