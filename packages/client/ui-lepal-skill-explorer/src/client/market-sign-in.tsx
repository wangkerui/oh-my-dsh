/** Shared LePal sign-in gate for skill marketplace browsing, installing, and sharing. */
import { useCallback, useEffect, useRef, useState } from 'react'
import { Button } from '@deepseek-ai/dsh-client-ui-primitives/client'
import { readMarketAccount, startMarketSignIn, type MarketAccountState } from './api.ts'
import type { SkillExplorerKey } from './locales.ts'
import css from './panel.module.css'

type Translate = (key: SkillExplorerKey) => string

function messageOf(reason: unknown, fallback: string): string {
  return reason instanceof Error && reason.message !== '' ? reason.message : fallback
}

/** Local account state and browser sign-in controls for marketplace pages. */
export function useMarketAccount(t: Translate, active = true) {
  const [state, setState] = useState<MarketAccountState>()
  const [loading, setLoading] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const mounted = useRef(true)
  const popupRef = useRef<Window | null>(null)

  const closePopup = useCallback(() => {
    const popup = popupRef.current
    popupRef.current = null
    if (popup !== null && !popup.closed) {
      try {
        popup.close()
      } catch (_crossOrigin) {
        // A cross-origin popup may already be closed by the browser.
      }
    }
  }, [])

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      closePopup()
    }
  }, [closePopup])

  const refresh = useCallback(async (): Promise<void> => {
    if (!active) return
    setLoading(true)
    try {
      const next = await readMarketAccount()
      if (!mounted.current) return
      setState(next)
      setError('')
    } catch (reason) {
      if (mounted.current) setError(messageOf(reason, t('market.signIn.networkError')))
    } finally {
      if (mounted.current) setLoading(false)
    }
  }, [active, t])

  useEffect(() => {
    if (active) void refresh()
  }, [active, refresh])

  const attempt = state?.attempt?.phase
  const activeAttempt = attempt === 'waiting-browser' || attempt === 'exchanging'
  useEffect(() => {
    if (!active || !activeAttempt) return
    const timer = window.setTimeout(() => {
      void readMarketAccount().then((next) => {
        if (!mounted.current) return
        setState(next)
        setError('')
      }).catch((reason: unknown) => {
        if (mounted.current) setError(messageOf(reason, t('market.signIn.networkError')))
      })
    }, 1_000)
    return () => { window.clearTimeout(timer) }
  }, [active, activeAttempt, state, t])

  useEffect(() => {
    if (state?.signedIn === true) popupRef.current = null
  }, [state?.signedIn])

  const signIn = useCallback(async (): Promise<void> => {
    if (busy) return
    setBusy(true)
    setError('')
    const desktop = 'dshDesktop' in globalThis
    let popup: Window | null = null
    if (!desktop) {
      try {
        popup = window.open('about:blank', '_blank')
      } catch (_blocked) {
        popup = null
      }
      if (popup !== null) popup.opener = null
    }
    try {
      const next = await startMarketSignIn()
      if (!mounted.current) {
        if (popup !== null && !popup.closed) popup.close()
        return
      }
      setState(next)
      const authorizeUrl = next.attempt?.authorizeUrl
      if (!next.signedIn && authorizeUrl !== undefined) {
        if (desktop) {
          window.open(authorizeUrl, '_blank', 'noopener,noreferrer')
        } else if (popup !== null && !popup.closed) {
          popup.location.replace(authorizeUrl)
          popupRef.current = popup
        }
      } else if (popup !== null && !popup.closed) {
        popup.close()
      }
    } catch (reason) {
      if (popup !== null && !popup.closed) popup.close()
      if (mounted.current) setError(messageOf(reason, t('market.signIn.networkError')))
    } finally {
      if (mounted.current) setBusy(false)
    }
  }, [busy, t])

  const retry = useCallback((): void => { void refresh() }, [refresh])
  const start = useCallback((): void => { void signIn() }, [signIn])

  return { state, loading, busy, error, refresh: retry, signIn: start }
}

/** Visible sign-in requirement used before any marketplace operation. */
export function MarketSignInPanel({ t, account }: {
  readonly t: Translate
  readonly account: ReturnType<typeof useMarketAccount>
}) {
  const state = account.state
  if (state?.signedIn === true) return null
  const attempt = state?.attempt
  const active = attempt?.phase === 'waiting-browser' || attempt?.phase === 'exchanging'
  return <section className={css.marketGate} data-dsh-part="skill-market-sign-in">
    <h3 className={css.formSectionTitle}>{t('market.signIn.title')}</h3>
    <p className={css.formSectionHint}>{t('market.signIn.description')}</p>
    {account.loading && state === undefined ? <p className={css.empty} role="status">{t('market.signIn.loading')}</p> : null}
    {account.error !== '' ? <p className={css.error} role="alert">{account.error}</p> : null}
    {state === undefined ? (account.error === '' ? null : <div className={css.marketGateActions}>
      <Button variant="outline" size="sm" onClick={account.refresh}>{t('market.signIn.retry')}</Button>
    </div>) : <div className={css.marketGateActions}>
      {active ? <>
        <p className={css.formSectionHint} role="status">{t(attempt.phase === 'exchanging'
          ? 'market.signIn.exchanging'
          : 'market.signIn.waiting')}</p>
        {attempt.phase === 'waiting-browser' && attempt.authorizeUrl !== undefined
          ? <a className={css.linkButton} href={attempt.authorizeUrl} target="_blank" rel="noopener noreferrer">
            {t('market.signIn.openAgain')}
          </a>
          : null}
      </> : <Button variant="primary" disabled={account.busy} onClick={account.signIn}>
        {account.busy ? t('market.signIn.opening') : t('market.signIn.button')}
      </Button>}
      {account.error === '' ? null : <Button variant="outline" size="sm" onClick={account.refresh}>
        {t('market.signIn.retry')}
      </Button>}
    </div>}
    {state !== undefined && state.issuer !== ''
      ? <p className={css.marketMeta}>{t('market.signIn.service').replace('{issuer}', state.issuer)}</p>
      : null}
  </section>
}
