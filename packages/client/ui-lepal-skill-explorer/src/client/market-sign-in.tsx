/** Shared LePal sign-in gate for skill marketplace browsing, installing, and sharing. */
import { useCallback, useEffect, useRef, useState } from 'react'
import { Button } from '@deepseek-ai/dsh-client-ui-primitives/client'
import { readMarketAccount, type MarketAccountState } from './api.ts'
import type { SkillExplorerKey } from './locales.ts'
import css from './panel.module.css'

type Translate = (key: SkillExplorerKey) => string
const ACCOUNT_POLL_MS = 2_000

function messageOf(reason: unknown, fallback: string): string {
  return reason instanceof Error && reason.message !== '' ? reason.message : fallback
}

/** Local account state for marketplace pages; sign-in itself stays in the bottom-left account menu. */
export function useMarketAccount(t: Translate, active = true) {
  const [state, setState] = useState<MarketAccountState>()
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const mounted = useRef(true)

  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])

  const load = useCallback(async (showLoading: boolean): Promise<void> => {
    if (!active) return
    if (showLoading) setLoading(true)
    try {
      const next = await readMarketAccount()
      if (!mounted.current) return
      setState(next)
      setError('')
    } catch (reason) {
      if (mounted.current) setError(messageOf(reason, t('market.signIn.networkError')))
    } finally {
      if (showLoading && mounted.current) setLoading(false)
    }
  }, [active, t])

  useEffect(() => {
    if (active) void load(true)
  }, [active, load])

  const signedIn = state?.signedIn === true
  useEffect(() => {
    if (!active || signedIn) return
    const timer = window.setInterval(() => { void load(false) }, ACCOUNT_POLL_MS)
    return () => { window.clearInterval(timer) }
  }, [active, load, signedIn])

  const refresh = useCallback((): void => { void load(true) }, [load])
  return { state, loading, error, refresh }
}

/** Visible sign-in requirement; it points to the account menu at the bottom left. */
export function MarketSignInPanel({ t, account }: {
  readonly t: Translate
  readonly account: ReturnType<typeof useMarketAccount>
}) {
  if (account.state?.signedIn === true) return null
  return <section className={css.marketGate} data-dsh-part="skill-market-sign-in">
    <h3 className={css.formSectionTitle}>{t('market.signIn.title')}</h3>
    <p className={css.formSectionHint}>{t('market.signIn.description')}</p>
    {account.loading && account.state === undefined
      ? <p className={css.empty} role="status">{t('market.signIn.loading')}</p> : null}
    {account.error === '' ? null : <p className={css.error} role="alert">{account.error}</p>}
    <div className={css.marketGateActions}>
      <Button variant="outline" size="sm" disabled={account.loading} onClick={account.refresh}>
        {t('market.signIn.retry')}
      </Button>
    </div>
  </section>
}
