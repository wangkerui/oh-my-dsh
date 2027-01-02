/** Sidebar account launcher, its menu, and the localized browser sign-in dialog. */
import { useCallback, useEffect, useRef, useState } from 'react'
import {
  Button,
  IconChevronDownOutlineRegular,
  IconCloseOutlineRegular,
  IconLoadingOutlineRegular,
  IconPaperPlaneOutlineRegular,
  IconSettingsOutlineRegular,
  IconUserOutlineRegular,
  Menu,
  MenuItemButton,
  Modal,
  Toast,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type {} from '@deepseek-ai/dsh-client-ui-settings/client'
import type { AuthAttempt, AuthState, PointsState } from '../contract.ts'
import { LePalAuthApiError, type AuthApi } from './api.ts'
import type { LePalAuthKey } from './locales.ts'
import css from './AuthAction.module.css'

/** Business operations injected into the account menu. */
export interface AuthActionInjected {
  /** Local account API. */
  api: AuthApi
  /** Open the configured feedback collection form. */
  openFeedback: () => void
}

/** Props supplied by the settings launcher slot. */
export type AuthActionProps =
  PropsRuntime<'settings.launcher'>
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
 * Render the single sidebar account launcher, its menu, and the sign-in dialog.
 * @param props - settings launcher geometry and callbacks, copy, and injected local API.
 * @returns the launcher menu and an optional portaled sign-in dialog.
 */
export function AuthAction({ wide, settingsShortcut, openSettings, api, t, openFeedback }: AuthActionProps) {
  const [menuOpen, setMenuOpen] = useState(false)
  const [dialogOpen, setDialogOpen] = useState(false)
  const [state, setState] = useState<AuthState | null>(null)
  const [points, setPoints] = useState<PointsState | null>(null)
  const [failed, setFailed] = useState(false)
  const [busy, setBusy] = useState<Busy>('')
  const [actionError, setActionError] = useState<LePalAuthKey | undefined>(undefined)
  const [toast, setToast] = useState<{ key: number; text: string } | null>(null)
  const toastKey = useRef(0)
  const triggerRef = useRef<HTMLButtonElement>(null)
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

  const refreshPoints = useCallback(async () => {
    try {
      const next = await api.points()
      if (mounted.current) setPoints(next)
    } catch {
      // Points are supplementary; account state and sign-in stay available when the portal is unreachable.
      if (mounted.current) setPoints(null)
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
    if (!active) return undefined
    const timer = window.setTimeout(() => { void refresh() }, 1_000)
    return () => { window.clearTimeout(timer) }
  }, [active, refresh, state])

  useEffect(() => {
    if (state?.signedIn !== true) {
      setPoints(null)
      return undefined
    }
    void refreshPoints()
    const timer = window.setInterval(() => { void refreshPoints() }, 60_000)
    return () => { window.clearInterval(timer) }
  }, [refreshPoints, state?.signedIn])

  useEffect(() => {
    // A navigated success page stays open so the browser user can read its
    // confirmation and close the tab themselves; only the pending reference is released.
    if (state?.signedIn === true) popupRef.current = null
  }, [state?.signedIn])

  useEffect(() => {
    // Successful browser sign-in is visible in the trigger; the waiting dialog is no longer needed.
    if (dialogOpen && state?.signedIn === true) setDialogOpen(false)
  }, [dialogOpen, state?.signedIn])

  const notifyError = useCallback((key: LePalAuthKey) => {
    toastKey.current += 1
    setToast({ key: toastKey.current, text: t(key) })
  }, [t])
  const dismissToast = useCallback(() => { setToast(null) }, [])

  const toggleMenu = useCallback(() => {
    setMenuOpen(open => !open)
  }, [])
  const closeMenu = useCallback(() => { setMenuOpen(false) }, [])

  const openDialog = useCallback(() => {
    setMenuOpen(false)
    setDialogOpen(true)
    void refresh()
  }, [refresh])
  const dismiss = useCallback(() => { setDialogOpen(false) }, [])

  const selectSettings = useCallback(() => {
    setMenuOpen(false)
    triggerRef.current?.focus()
    openSettings()
  }, [openSettings])
  const selectPoints = useCallback(() => {
    setMenuOpen(false)
    const url = points?.detailsUrl ?? (state?.issuer ? `${state.issuer}/skills/points` : '')
    if (url !== '') window.open(url, '_blank', 'noopener,noreferrer')
  }, [points?.detailsUrl, state?.issuer])
  const selectFeedback = useCallback(() => {
    setMenuOpen(false)
    openFeedback()
  }, [openFeedback])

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
      if (mounted.current) notifyError(apiErrorKey(error))
    } finally {
      if (mounted.current) setBusy('')
    }
  }, [api, busy, closePopup, notifyError])

  const retryLoad = useCallback(() => { void refresh() }, [refresh])
  const startLogin = useCallback(() => { void start() }, [start])
  const cancelLogin = useCallback(() => { void cancel() }, [cancel])
  const selectSignOut = useCallback(() => {
    setMenuOpen(false)
    void logout()
  }, [logout])

  const signedIn = state?.signedIn === true && state.user !== undefined
  const user = state?.user
  const displayName = user?.displayName ?? ''
  const entryLabel = signedIn
    ? t('signedInAs', { name: displayName })
    : active ? t('entry.signingIn') : t('entry.signIn')
  const triggerText = signedIn ? displayName : active ? t('entry.signingIn') : t('entry.signIn')
  const attempt = state?.attempt
  const errorKey = actionError ?? attemptErrorKey(attempt)
  const loading = state === null && !failed
  const viewState = viewStateOf(loading, state, active)

  return (
    <div className={css.root} data-lepal-auth="">
      {toast !== null && <Toast key={toast.key} text={toast.text} onDone={dismissToast} />}
      <Menu
        open={menuOpen}
        side="top"
        portal
        autoFocus
        className={css.anchor}
        listClassName={css.menu}
        anchor={(
          <button
            ref={triggerRef}
            type="button"
            className={css.trigger}
            data-collapsed={!wide}
            aria-label={entryLabel}
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            onClick={toggleMenu}
          >
            {signedIn
              ? <span className={css.avatar} aria-hidden="true">{initialFor(displayName)}</span>
              : <IconUserOutlineRegular size={18} className={css.triggerIcon} />}
            {wide && <span className={css.label}>{triggerText}</span>}
            {wide && <IconChevronDownOutlineRegular size={14} className={css.chevron} />}
          </button>
        )}
        onClose={closeMenu}
      >
        {signedIn && user !== undefined && (
          <div className={css.identity} role="presentation" data-lepal-auth-identity="">
            <span className={css.avatar} aria-hidden="true">{initialFor(displayName)}</span>
            <span className={css.identityCopy}>
              <strong>{displayName}</strong>
              <span>{t('username', { username: user.username })}</span>
            </span>
          </div>
        )}
        {signedIn && (
          <MenuItemButton icon={<span aria-hidden="true" className={css.pointsMenuIcon}>◆</span>} onSelect={selectPoints}>
            {t('menu.points', { points: points?.signedIn === true ? points.balance : '…' })}
          </MenuItemButton>
        )}
        <MenuItemButton
          icon={<IconSettingsOutlineRegular size={14} />}
          {...(settingsShortcut === undefined ? {} : { shortcut: settingsShortcut })}
          onSelect={selectSettings}
        >
          {t('menu.settings')}
        </MenuItemButton>
        <MenuItemButton icon={<IconPaperPlaneOutlineRegular size={14} />} onSelect={selectFeedback}>
          {t('menu.feedback')}
        </MenuItemButton>
        {signedIn ? (
          <MenuItemButton
            icon={<span aria-hidden="true" />}
            separatorBefore
            disabled={busy !== ''}
            onSelect={selectSignOut}
          >
            {t('signOut')}
          </MenuItemButton>
        ) : (
          <MenuItemButton icon={<IconUserOutlineRegular size={14} />} separatorBefore onSelect={openDialog}>
            {t('entry.signIn')}
          </MenuItemButton>
        )}
      </Menu>
      {dialogOpen && (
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
              {state !== null && !state.signedIn && (
                <>
                  <h3 className={css.statusTitle}>{t(active ? 'waitingTitle' : 'signedOutTitle')}</h3>
                  {errorKey !== undefined && <p className={css.alert} role="alert">{t(errorKey)}</p>}
                  <p className={css.description}>
                    {t(active ? 'waitingDescription' : 'signedOutDescription')}
                  </p>
                  {active && (
                    <p className={css.status} role="status">
                      <IconLoadingOutlineRegular size={16} className={css.spinner} />
                      <span>{t(attempt?.phase === 'exchanging' ? 'exchanging' : 'waiting')}</span>
                    </p>
                  )}
                  {failed && errorKey === undefined && <p className={css.alert} role="alert">{t('networkError')}</p>}
                  <div className={css.actions}>
                    {active ? (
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
