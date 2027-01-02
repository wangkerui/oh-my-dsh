// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { Context } from '@deepseek-ai/cordis'
import { afterEach, describe, expect, it, vi } from 'vitest'
import * as plugin from '../src/client/index.ts'
import { AuthAction, type AuthActionProps } from '../src/client/AuthAction.tsx'
import { LePalAuthApiError, type AuthApi } from '../src/client/api.ts'
import { en, zh, type LePalAuthKey } from '../src/client/locales.ts'
import { LEPAL_AUTH_DEFAULT_FEEDBACK_URL, type AuthState, type PointsState } from '../src/contract.ts'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  delete (globalThis as { dshDesktop?: unknown }).dshDesktop
})

const ISSUER = 'http://127.0.0.1:4400'
const USER = { id: 'user-1', username: 'lin.xiao', displayName: 'Lin Xiao' }
const SETTINGS_SHORTCUT = { keys: ['⌘', ','], aria: 'Meta+,' }

function signedOut(): AuthState {
  return { ok: true, signedIn: false, issuer: ISSUER }
}

function waiting(): AuthState {
  return {
    ok: true,
    signedIn: false,
    issuer: ISSUER,
    attempt: {
      id: 'attempt-1',
      phase: 'waiting-browser',
      authorizeUrl: `${ISSUER}/oauth/authorize?state=secret`,
      expiresAt: Date.now() + 60_000,
    },
  }
}

function signedIn(): AuthState {
  return { ok: true, signedIn: true, issuer: ISSUER, user: USER, attempt: { id: 'attempt-1', phase: 'succeeded' } }
}

function pointsState(): PointsState {
  return { ok: true, signedIn: true, balance: 128, detailsUrl: `${ISSUER}/skills/points`, updatedAt: null }
}

function translate(key: LePalAuthKey, params?: Record<string, unknown>): string {
  let text: string = en[key]
  for (const [name, value] of Object.entries(params ?? {})) text = text.replaceAll(`{${name}}`, String(value))
  return text
}

function makeApi(initial: AuthState, overrides: Partial<AuthApi> = {}): AuthApi {
  return {
    state: vi.fn(async () => initial),
    start: vi.fn(async () => waiting()),
    cancel: vi.fn(async () => signedOut()),
    logout: vi.fn(async () => signedOut()),
    points: vi.fn(async () => pointsState()),
    ...overrides,
  }
}

function renderAction(api: AuthApi, options: {
  wide?: boolean
  settingsShortcut?: { keys: readonly string[]; aria?: string }
} = {}) {
  const openSettings = vi.fn()
  const openFeedback = vi.fn()
  const props = {
    wide: options.wide ?? true,
    settingsOpen: false,
    settingsShortcut: options.settingsShortcut,
    openSettings,
    openOnboarding: vi.fn(),
    api,
    t: translate,
    openFeedback,
  } as AuthActionProps
  return { ...render(<AuthAction {...props} />), openSettings, openFeedback }
}

function fakeContext() {
  interface RegistrationOptions {
    name: string
    id?: string
    order?: number
    priority?: number
    locale?: string
    inject?: () => { api: unknown; t: unknown; openFeedback: () => void }
  }
  const register = vi.fn((_options: RegistrationOptions, _component: unknown) => () => {})
  const inject = vi.fn((_name: string, install: () => unknown) => install())
  const ctx = new Context()
  ctx.provide('locale', { register: () => () => {}, bind: () => (key: string) => key } as never)
  ctx.provide('slots', { inject, register } as never)
  return { ctx, inject, register }
}

function syncedConfig(feedbackUrl: string | undefined = LEPAL_AUTH_DEFAULT_FEEDBACK_URL) {
  return { feedbackUrl: { get: () => feedbackUrl } } as never
}

describe('LePal auth client registration', () => {
  it('registers the account menu in the settings launcher with bundled dictionaries', () => {
    const { ctx, inject, register } = fakeContext()
    plugin.apply(ctx, syncedConfig())
    expect(inject).toHaveBeenCalledWith('settings.launcher', expect.any(Function))
    const entry = register.mock.calls[0]
    expect(entry).toBeDefined()
    if (entry === undefined) throw new Error('account menu was not registered')
    expect(entry[0]).toEqual(expect.objectContaining({
      name: 'settings.launcher',
      priority: 1,
      locale: 'lepalAuth',
    }))
    expect(entry[1]).toBe(AuthAction)
    const injected = entry[0].inject?.()
    expect(typeof injected?.api).toBe('object')
    expect(typeof injected?.t).toBe('function')
    expect(typeof injected?.openFeedback).toBe('function')
  })

  it('opens the configured HTTPS feedback form and defaults when the synced value is absent', () => {
    const open = vi.spyOn(window, 'open').mockReturnValue(null)
    const first = fakeContext()
    plugin.apply(first.ctx, syncedConfig('https://feedback.example.test/form'))
    const firstEntry = first.register.mock.calls[0]
    if (firstEntry === undefined) throw new Error('account menu was not registered')
    firstEntry[0].inject?.().openFeedback()
    expect(open).toHaveBeenCalledWith('https://feedback.example.test/form', '_blank', 'noopener,noreferrer')

    const second = fakeContext()
    plugin.apply(second.ctx, syncedConfig(undefined))
    const secondEntry = second.register.mock.calls[0]
    if (secondEntry === undefined) throw new Error('account menu was not registered')
    secondEntry[0].inject?.().openFeedback()
    expect(open).toHaveBeenCalledWith(new URL(LEPAL_AUTH_DEFAULT_FEEDBACK_URL).toString(), '_blank', 'noopener,noreferrer')
  })

  it('rejects a non-HTTPS feedback destination before registering the menu', () => {
    const { ctx, inject } = fakeContext()
    expect(() => { plugin.apply(ctx, syncedConfig('http://insecure.example')) }).toThrow(/https/u)
    expect(inject).not.toHaveBeenCalled()
  })

  it('keeps the English and Chinese dictionaries key-for-key', () => {
    expect(Object.keys(zh).sort()).toEqual(Object.keys(en).sort())
  })

  it('does not describe sign-in as a LePal account', () => {
    expect(Object.values(en).join('\n')).not.toMatch(/LePal account/iu)
    expect(Object.values(zh).join('\n')).not.toMatch(/LePal 账号/u)
  })
})

describe('LePal account menu', () => {
  it('offers Settings, Feedback, and Sign in from the signed-out menu and opens the browser dialog', async () => {
    const api = makeApi(signedOut())
    const { openSettings, openFeedback } = renderAction(api)
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))
    expect(screen.getAllByRole('menuitem').map(item => item.textContent)).toEqual(['Settings', 'Feedback', 'Sign in'])
    fireEvent.click(screen.getByRole('menuitem', { name: 'Feedback' }))
    expect(openFeedback).toHaveBeenCalledOnce()
    expect(screen.queryByRole('menu')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Settings' }))
    expect(openSettings).toHaveBeenCalledOnce()
    expect(screen.queryByRole('menu')).toBeNull()
  })

  it('shows the signed-in identity, exposes the settings shortcut, and signs out from the menu', async () => {
    const api = makeApi(signedIn())
    const { openSettings } = renderAction(api, { settingsShortcut: SETTINGS_SHORTCUT })
    const entry = await screen.findByRole('button', { name: 'Signed in as Lin Xiao' })
    expect(entry.textContent).toBe('LLin Xiao')
    fireEvent.click(entry)
    await waitFor(() => {
      expect(screen.getAllByRole('menuitem').map(item => item.textContent)).toEqual(['◆Points 128', 'Settings⌘,', 'Feedback', 'Sign out'])
    })
    expect(screen.getByRole('menuitem', { name: 'Settings' }).getAttribute('aria-keyshortcuts')).toBe('Meta+,')
    expect(screen.getAllByText('Lin Xiao').length).toBeGreaterThan(0)
    expect(screen.getByText('@lin.xiao')).toBeTruthy()
    fireEvent.click(screen.getByRole('menuitem', { name: 'Settings' }))
    expect(openSettings).toHaveBeenCalledOnce()
    expect(screen.queryByRole('menu')).toBeNull()
    fireEvent.click(entry)
    fireEvent.click(screen.getByRole('menuitem', { name: 'Sign out' }))
    await waitFor(() => { expect(api['logout']).toHaveBeenCalledOnce() })
    expect(await screen.findByRole('button', { name: 'Sign in' })).toBeTruthy()
  })

  it('shows points only after expanding the signed-in menu and opens the details page without extra copy', async () => {
    const open = vi.spyOn(window, 'open').mockReturnValue(null)
    const api = makeApi(signedIn())
    renderAction(api)
    const entry = await screen.findByRole('button', { name: 'Signed in as Lin Xiao' })
    expect(entry.textContent).toBe('LLin Xiao')
    expect(screen.queryByText(/Points/)).toBeNull()
    fireEvent.click(entry)
    const points = await screen.findByRole('menuitem', { name: 'Points 128' })
    expect(points.textContent).toBe('◆Points 128')
    expect(points.textContent).not.toContain('View details')
    fireEvent.click(points)
    expect(open).toHaveBeenCalledWith(`${ISSUER}/skills/points`, '_blank', 'noopener,noreferrer')
  })

  it('shows a toast when signing out fails and keeps the signed-in entry', async () => {
    const api = makeApi(signedIn(), {
      logout: vi.fn(async () => { throw new LePalAuthApiError('LEPAL_AUTH_NETWORK', 'offline') }),
    })
    renderAction(api)
    const entry = await screen.findByRole('button', { name: 'Signed in as Lin Xiao' })
    fireEvent.click(entry)
    fireEvent.click(screen.getByRole('menuitem', { name: 'Sign out' }))
    expect(await screen.findByRole('alert')).toHaveProperty('textContent', 'Could not reach the local LePal sign-in route.')
    expect(screen.getByRole('button', { name: 'Signed in as Lin Xiao' })).toBeTruthy()
  })

  it('opens the system-browser flow from the compact rail, shows pending state, and cancels', async () => {
    const api = makeApi(signedOut())
    const popup = { closed: false, opener: {}, location: { replace: vi.fn() }, close: vi.fn() }
    const open = vi.spyOn(window, 'open').mockReturnValue(popup as never)
    renderAction(api, { wide: false })
    expect(api['state']).toHaveBeenCalledOnce()
    const entry = screen.getByRole('button', { name: 'Sign in' })
    expect(screen.queryByText('Sign in')).toBeNull()
    fireEvent.click(entry)
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Sign in' }))
    expect(await screen.findByRole('dialog', { name: 'Account' })).toBeTruthy()
    expect(await screen.findByText('Sign in to LePal')).toBeTruthy()
    expect(screen.getByText('Sign-in service: http://127.0.0.1:4400')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Sign in with browser' }).hasAttribute('data-modal-autofocus')).toBe(true)

    fireEvent.click(screen.getByRole('button', { name: 'Sign in with browser' }))
    await waitFor(() => { expect(popup.location.replace).toHaveBeenCalledWith(`${ISSUER}/oauth/authorize?state=secret`) })
    expect(open).toHaveBeenNthCalledWith(1, 'about:blank', '_blank')
    expect(popup.opener).toBeNull()
    expect(await screen.findByText('Continue in your browser')).toBeTruthy()
    expect(screen.getByText('Waiting for browser sign-in…')).toBeTruthy()
    const manual = screen.getByRole('link', { name: 'Open sign-in page again' })
    expect(manual.getAttribute('href')).toContain('/oauth/authorize')
    expect(manual.getAttribute('rel')).toBe('noopener noreferrer')

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    await waitFor(() => { expect(api['cancel']).toHaveBeenCalledWith('attempt-1') })
    expect(await screen.findByText('Sign in to LePal')).toBeTruthy()
    expect(popup.close).toHaveBeenCalled()
  })

  it('opens Desktop sign-in directly through window.open instead of preopening about:blank', async () => {
    Object.defineProperty(globalThis, 'dshDesktop', { value: {}, configurable: true, writable: true })
    const api = makeApi(signedOut(), { start: vi.fn(async () => waiting()) })
    const open = vi.spyOn(window, 'open').mockReturnValue(null)
    renderAction(api)
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Sign in' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Sign in with browser' }))
    await waitFor(() => {
      expect(open).toHaveBeenCalledWith(`${ISSUER}/oauth/authorize?state=secret`, '_blank', 'noopener,noreferrer')
    })
    expect(open).toHaveBeenCalledOnce()
    expect(await screen.findByText('Continue in your browser')).toBeTruthy()
  })

  it('closes the dialog when the browser sign-in completes and shows the signed-in name', async () => {
    const api = makeApi(signedOut(), { start: vi.fn(async () => signedIn()) })
    vi.spyOn(window, 'open').mockReturnValue(null)
    renderAction(api)
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Sign in' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Sign in with browser' }))
    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull() })
    expect(await screen.findByRole('button', { name: 'Signed in as Lin Xiao' })).toBeTruthy()
  })

  it('localizes start failures and terminal attempt errors', async () => {
    const api = makeApi(signedOut(), {
      start: vi.fn(async () => { throw new LePalAuthApiError('LEPAL_AUTH_NETWORK', 'offline') }),
    })
    vi.spyOn(window, 'open').mockReturnValue(null)
    const view = renderAction(api)
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Sign in' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Sign in with browser' }))
    expect(await screen.findByRole('alert')).toHaveProperty('textContent', 'Could not reach the local LePal sign-in route.')
    view.unmount()

    const failedApi = makeApi({
      ok: true, signedIn: false, issuer: ISSUER,
      attempt: { id: 'attempt-2', phase: 'failed', errorCode: 'TOKEN_EXCHANGE_REJECTED' },
    })
    renderAction(failedApi)
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Sign in' }))
    expect(await screen.findByRole('alert')).toHaveProperty('textContent', 'The browser sign-in could not be verified. Start again.')
  })

  it('offers a retry when the initial local state cannot be read', async () => {
    const state = vi.fn(async () => signedOut())
      .mockRejectedValueOnce(new LePalAuthApiError('LEPAL_AUTH_NETWORK', 'offline'))
      .mockRejectedValueOnce(new LePalAuthApiError('LEPAL_AUTH_NETWORK', 'offline'))
    const api = makeApi(signedOut(), { state })
    renderAction(api)
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Sign in' }))
    expect(await screen.findByText('Could not reach the local LePal sign-in route.')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    await waitFor(() => { expect(state).toHaveBeenCalledTimes(3) })
    expect(await screen.findByText('Sign in to LePal')).toBeTruthy()
  })
})
