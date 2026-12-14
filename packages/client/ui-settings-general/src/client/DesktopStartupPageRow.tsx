/** Desktop startup-page policy row; persistence stays in Electron and applies next launch. */
import { useCallback, useEffect, useState } from 'react'
import { Menu, IconChevronDownOutlineRegular, IconLoadingOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { DesktopStartupPageBridge, DesktopStartupPagePolicy } from '../types.ts'
import css from './DesktopSettingRow.module.css'

/** Framework-bound shell bridge for the startup-page policy. */
export interface DesktopStartupPageRowInjected {
  bridge: DesktopStartupPageBridge
}

const LABEL: Record<DesktopStartupPagePolicy, 'desktop.startup.every-launch' | 'desktop.startup.once' | 'desktop.startup.signed-out'> = {
  'every-launch': 'desktop.startup.every-launch',
  once: 'desktop.startup.once',
  'signed-out': 'desktop.startup.signed-out',
}

const POLICIES = ['every-launch', 'once', 'signed-out'] as const

const DESCRIPTION: Record<DesktopStartupPagePolicy, 'desktop.startup.description.every-launch' | 'desktop.startup.description.once' | 'desktop.startup.description.signed-out'> = {
  'every-launch': 'desktop.startup.description.every-launch',
  once: 'desktop.startup.description.once',
  'signed-out': 'desktop.startup.description.signed-out',
}

/**
 * Render the Desktop-only startup-page control without a Host settings dependency.
 * @param props - Shell bridge and localized copy.
 * @returns The General settings row.
 */
export function DesktopStartupPageRow({ bridge, t }:
  PropsRuntime<'settings.general.item'> & PropsLocale<'settings'> & InjectFace<DesktopStartupPageRowInjected>) {
  const [policy, setPolicy] = useState<DesktopStartupPagePolicy>()
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<'read' | 'save'>()

  useEffect(() => {
    let live = true
    void bridge.get().then((value) => {
      if (live) setPolicy(value)
    }, () => {
      if (live) setError('read')
    })
    return () => { live = false }
  }, [bridge])

  const select = useCallback((next: DesktopStartupPagePolicy): void => {
    setOpen(false)
    if (busy) return
    setBusy(true)
    setError(undefined)
    void bridge.set(next).then((value) => {
      setPolicy(value)
    }, () => {
      setError('save')
    }).finally(() => { setBusy(false) })
  }, [bridge, busy])
  const closeMenu = useCallback((): void => { setOpen(false) }, [])
  const handleSelect = useCallback((id: string): void => {
    select(id as DesktopStartupPagePolicy)
  }, [select])

  return <div className={css.row} role="group" aria-label={t('desktop.startup.title')}>
    <div className={css.rowText}>
      <div className={css.title}>{t('desktop.startup.title')}</div>
      <div className={css.description}>{t(policy === undefined ? 'desktop.startup.description' : DESCRIPTION[policy])}</div>
      {error !== undefined && <div role="alert">{t(error === 'read' ? 'desktop.startup.readError' : 'desktop.startup.saveError')}</div>}
    </div>
    <Menu open={open} onClose={closeMenu} portal align="end"
      selectedId={policy ?? ''}
      items={POLICIES.map(id => ({ id, label: t(LABEL[id]) }))}
      onSelect={handleSelect}
      anchor={<button type="button" className={css.selector} disabled={busy || policy === undefined}
        aria-busy={busy} aria-label={t('desktop.startup.title')} aria-haspopup="menu" aria-expanded={open}
        onClick={() => { setOpen(!open) }}>
        {policy === undefined ? t('desktop.startup.readError') : t(LABEL[policy])}
        {busy ? <IconLoadingOutlineRegular className={css.spinner} /> : <IconChevronDownOutlineRegular className={css.chevron} />}
      </button>} />
  </div>
}
