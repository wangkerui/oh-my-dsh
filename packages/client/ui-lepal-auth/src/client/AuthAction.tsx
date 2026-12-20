/** Sidebar account entry and dialog; the password is only entered in the system browser. */
import { useCallback, useEffect, useRef, useState } from 'react'
import {
  Button,
  IconCloseOutlineRegular,
  IconLoadingOutlineRegular,
  Modal,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { AuthAttempt, AuthState } from '../contract.ts'
import { LePalAuthApiError, type AuthApi } from './api.ts'
import type { LePalAuthKey } from './locales.ts'
import css from './AuthAction.module.css'

/** Business operations injected into the footer entry. */
export interface AuthActionInjected {
  /** Local account API. */
  api: AuthApi
}

/** Props supplied by the after-settings footer slot. */
export type AuthActionProps =
  PropsRuntime<'sidebar.footer.after-settings'>
  & PropsLocale<'lepalAuth'>
  & InjectFace<AuthActionInjected>

type Busy = '' | 'start' | 'cancel' | 'logout'

const ATTEMPT_ERROR_KEYS: Readonly<Record<string, LePalAuthKey>> = {
  ACCESS_DENIED: 'errorDenied',
  AUTH_SERVER_ERROR: 'errorRejected',
  CALLBACK_CANCELLED: 'errorDenied',
  CALLBACK_INVALID: 'errorRejected',
  LOGIN_EXPIRED: 'errorExpired',
  REFRESH_REJECTED: 'errorRejected',
  SESSION_EXPIRED: 'errorSessionExpired',
  STORAGE_FAILED: 'errorStorage',
  TOKEN_EXCHANGE_FAILED: 'errorRejected',
  TOKEN_EXCHANGE_REJECTED: 'errorRejected',
  USERINFO_FAILED: 'errorRejected',
}

function attemptErrorKey(attempt: AuthAttempt | undefined): LePalAuthKey | undefined {
  if (attempt === undefined) return undefined
  if (attempt.phase === 'expired') return 'errorExpired'
  if (attempt.phase !== 'failed') return undefined
  return ATTEMPT_ERROR_KEYS[attempt.errorCode ?? ''] ?? 'errorGeneric'
}

function apiErrorKey(error: unknown): LePalAuthKey {
  if (error instanceof LePalAuthApiError) {
    switch (error.code) {
      case 'LEPAL_AUTH_UNSUPPORTED_TRANSPORT': return 'fileMode'
      case 'LEPAL_AUTH_NETWORK': return 'networkError'
      case 'LEPAL_AUTH_BAD_RESPONSE': return 'badResponse'
      default: return 'requestFailed'
    }
  }
  return 'requestFailed'
}

function initialFor(displayName: string): string {
  return Array.from(displayName.trim())[0]?.toLocaleUpperCase() ?? '?'
}

function viewStateOf(loading: boolean, state: AuthState | null, active: boolean): string {
  if (loading) return 'loading'
  if (state === null) return 'error'
  if (state.signedIn) return 'signed-in'
  if (active) return state.attempt?.phase ?? 'waiting-browser'
  if (state.attempt?.phase === 'failed' || state.attempt?.phase === 'expired') return 'failed'
  return 'signed-out'
}

function openBlankPopup(): Window | null {
  try {
    return window.open('about:blank', '_blank')
  } catch (_blocked) {
    // A blocked popup leaves the manual authorize link visible in the dialog.
    return null
  }
}

/**
 * Render the sidebar account entry and its dialog.
 * @param props - slot column state, copy, and injected local API.
 * @returns the footer action and an optional portaled dialog.
 */
export function AuthAction({ wide, api, t }: AuthActionProps) {
  const [open, setOpen] = useState(false)
  const [state, setState] = useState<AuthState | null>(null)
  const [failed, setFailed] = useState(false)
  const [busy, setBusy] = useState<Busy>('')
  const [actionError, setActionError] = useState<LePalAuthKey | undefined>(undefined)
  const mounted = useRef(true)
  const popupRef = useRef<Window | null>(null)

  const closePopup = useCallback(() => {
    const popup = popupRef.current
    popupRef.current = null
    if (popup !== null && !popup.closed) {
      try {
        popup.close()
      } catch (_closed) {
        // A cross-origin popup may already be closed by the browser.
      }
    }
  }, [])

  const refresh = useCallback(async () => {
    try {
      const next = await api.state()
      if (!mounted.current) return
      setState(next)
      setFailed(false)
    } catch {
      if (mounted.current) setFailed(true)
    }
  }, [api])

  useEffect(() => {
    mounted.current = true
    void refresh()
    return () => {
      mounted.current = false
      closePopup()
    }
  }, [closePopup, refresh])

  const active = state?.attempt?.phase === 'waiting-browser' || state?.attempt?.phase === 'exchanging'

  useEffect(() => {
    if (active !== true) return undefined
    const timer = window.setTimeout(() => { void refresh() }, 1_000)
    return () => { window.clearTimeout(timer) }
  }, [active, refresh, state])

  useEffect(() => {
    // A navigated success page stays open so the browser user can read its
    // confirmation and close the tab themselves; only the pending reference is released.
    if (state?.signedIn === true) popupRef.current = null
  }, [state?.signedIn])

  const openDialog = useCallback(() => {
    setOpen(true)
    void refresh()
  }, [refresh])

  const dismiss = useCallback(() => { setOpen(false) }, [])

  const start = useCallback(async () => {
    if (busy !== '') return
    setActionError(undefined)
    setBusy('start')
    const desktop = 'dshDesktop' in globalThis
    let popup: Window | null = null
    // A plain browser needs the tab opened during the click; Desktop routes
    // window.open to the system browser through its existing external-link handler.
    if (!desktop) {
      popup = openBlankPopup()
      if (popup !== null) popup.opener = null
    }
    try {
      const next = await api.start()
      if (!mounted.current) {
        if (popup !== null && !popup.closed) popup.close()
        return
      }
      setState(next)
      setFailed(false)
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
    } catch (error) {
      if (popup !== null && !popup.closed) popup.close()
      if (mounted.current) setActionError(apiErrorKey(error))
    } finally {
      if (mounted.current) setBusy('')
    }
  }, [api, busy])

  const cancel = useCallback(async () => {
    const attemptId = state?.attempt?.id
    if (busy !== '' || attemptId === undefined) return
    setActionError(undefined)
    setBusy('cancel')
    try {
      const next = await api.cancel(attemptId)
      if (!mounted.current) return
      setState(next)
      closePopup()
    } catch (error) {
      if (mounted.current) setActionError(apiErrorKey(error))
    } finally {
      if (mounted.current) setBusy('')
    }
  }, [api, busy, closePopup, state])

  const logout = useCallback(async () => {
    if (busy !== '') return
    setActionError(undefined)
    setBusy('logout')
    try {
      const next = await api.logout()
      if (!mounted.current) return
      setState(next)
      closePopup()
    } catch (error) {
      if (mounted.current) setActionError(apiErrorKey(error))
    } finally {
      if (mounted.current) setBusy('')
    }
  }, [api, busy, closePopup])

  const retryLoad = useCallback(() => { void refresh() }, [refresh])
  const startLogin = useCallback(() => { void start() }, [start])
  const cancelLogin = useCallback(() => { void cancel() }, [cancel])
  const signOut = useCallback(() => { void logout() }, [logout])

  const entryLabel = state?.signedIn === true && state.user !== undefined
    ? t('signedInAs', { name: state.user.displayName })
    : active === true ? t('entry.signingIn') : t('entry.signIn')
  const attempt = state?.attempt
  const errorKey = actionError ?? attemptErrorKey(attempt)
  const loading = state === null && !failed
  const displayName = state?.user?.displayName ?? ''
  const viewState = viewStateOf(loading, state, active === true)

  return (
    <div className={css.layer} data-lepal-auth="">
      <button
        type="button"
        className={wide ? css.action : `${css.action} ${css.compact}`}
        aria-label={entryLabel}
        title={entryLabel}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={openDialog}
      >
        <svg viewBox="0 0 18 18" width="18" height="18" fill="none" stroke="currentColor"
          strokeWidth="1.35" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <circle cx="9" cy="9" r="6.75" />
          <circle cx="9" cy="7.2" r="2.15" />
          <path d="M4.9 14.1c.75-1.75 2.25-2.65 4.1-2.65s3.35.9 4.1 2.65" />
        </svg>
        {wide ? <span className={css.label}>{entryLabel}</span> : null}
      </button>
      {open && (
        <Modal open headless title={t('title')} onClose={dismiss} className={css.dialog as string}>
          <div className={css.content}>
            <div className={css.header}>
              <h2 className={css.title}>{t('title')}</h2>
              <button type="button" className={css.close} aria-label={t('close')} onClick={dismiss}>
                <IconCloseOutlineRegular size={14} />
              </button>
            </div>
            <div className={css.body} data-lepal-auth-state={viewState}>
              {loading && (
                <p className={css.status} role="status">
                  <IconLoadingOutlineRegular size={16} className={css.spinner} />
                  <span>{t('loading')}</span>
                </p>
              )}
              {state === null && failed && (
                <>
                  <p className={css.alert} role="alert">{t('networkError')}</p>
                  <Button variant="outline" size="sm" data-lepal-auth-action="retry" onClick={retryLoad}>{t('retry')}</Button>
                </>
              )}
              {state?.signedIn === true && state.user !== undefined && (
                <>
                  <h3 className={css.statusTitle}>{t('signedInTitle')}</h3>
                  <div className={css.identity}>
                    <span className={css.avatar} aria-hidden="true">{initialFor(displayName)}</span>
                    <div className={css.identityCopy}>
                      <strong>{displayName}</strong>
                      <span>{t('username', { username: state.user.username })}</span>
                    </div>
                  </div>
                  <p className={css.description}>{t('signedInDescription')}</p>
                  {errorKey !== undefined && <p className={css.alert} role="alert">{t(errorKey)}</p>}
                  <p className={css.meta}>{t('accountService', { issuer: state.issuer })}</p>
                  <div className={css.actions}>
                    <Button variant="outline" size="sm" data-lepal-auth-action="sign-out" disabled={busy !== ''} onClick={signOut}>
                      {busy === 'logout' ? t('signingOut') : t('signOut')}
                    </Button>
                  </div>
                </>
              )}
              {state !== null && state.signedIn !== true && (
                <>
                  <h3 className={css.statusTitle}>{t(active === true ? 'waitingTitle' : 'signedOutTitle')}</h3>
                  {errorKey !== undefined && <p className={css.alert} role="alert">{t(errorKey)}</p>}
                  <p className={css.description}>
                    {t(active === true ? 'waitingDescription' : 'signedOutDescription')}
                  </p>
                  {active === true && (
                    <p className={css.status} role="status">
                      <IconLoadingOutlineRegular size={16} className={css.spinner} />
                      <span>{t(attempt?.phase === 'exchanging' ? 'exchanging' : 'waiting')}</span>
                    </p>
                  )}
                  {failed && errorKey === undefined && <p className={css.alert} role="alert">{t('networkError')}</p>}
                  <div className={css.actions}>
                    {active === true ? (
                      <>
                        {attempt?.phase === 'waiting-browser' && attempt.authorizeUrl !== undefined && (
                          <a className={css.linkButton} data-lepal-auth-action="open-browser" href={attempt.authorizeUrl} target="_blank" rel="noopener noreferrer">
                            {t('openAgain')}
                          </a>
                        )}
                        <Button variant="outline" data-lepal-auth-action="cancel" disabled={busy !== '' || attempt?.phase === 'exchanging'}
                          onClick={cancelLogin}>
                          {t('cancel')}
                        </Button>
                      </>
                    ) : (
                      <Button variant="primary" disabled={busy !== ''} data-modal-autofocus data-lepal-auth-action="sign-in"
                        onClick={startLogin}>
                        {busy === 'start'
                          ? <><IconLoadingOutlineRegular size={16} className={css.spinner} /><span>{t('opening')}</span></>
                          : t('signInWithBrowser')}
                      </Button>
                    )}
                  </div>
                  {state.issuer !== '' && <p className={css.meta}>{t('accountService', { issuer: state.issuer })}</p>}
                </>
              )}
            </div>
          </div>
        </Modal>
      )}
    </div>
  )
}
