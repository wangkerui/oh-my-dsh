// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { Context } from '@deepseek-ai/cordis'
import { afterEach, describe, expect, it, vi } from 'vitest'
import * as plugin from '../src/client/index.ts'
import { AuthAction, type AuthActionProps } from '../src/client/AuthAction.tsx'
import { LePalAuthApiError, type AuthApi } from '../src/client/api.ts'
import { en, zh, type LePalAuthKey } from '../src/client/locales.ts'
import type { AuthState } from '../src/contract.ts'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  delete (globalThis as { dshDesktop?: unknown }).dshDesktop
})

const ISSUER = 'http://127.0.0.1:4400'
const USER = { id: 'user-1', username: 'lin.xiao', displayName: 'Lin Xiao' }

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
    ...overrides,
  }
}

function renderAction(api: AuthApi, wide = true) {
  const props = { wide, api, t: translate } as AuthActionProps
  return render(<AuthAction {...props} />)
}

describe('LePal auth client registration', () => {
  it('registers the footer entry below Settings with bundled dictionaries', () => {
    interface RegistrationOptions {
      name: string
      id?: string
      order?: number
      locale?: string
      inject?: () => { api: unknown; t: unknown }
    }
    const register = vi.fn((_options: RegistrationOptions, _component: unknown) => () => {})
    const inject = vi.fn((_name: string, install: () => unknown) => install())
    const ctx = new Context()
    ctx.provide('locale', { register: () => () => {}, bind: () => (key: string) => key } as never)
    ctx.provide('slots', { inject, register } as never)
    plugin.apply(ctx)
    expect(inject).toHaveBeenCalledWith('sidebar.footer.after-settings', expect.any(Function))
    const entry = register.mock.calls[0]
    expect(entry).toBeDefined()
    if (entry === undefined) throw new Error('footer entry was not registered')
    expect(entry[0]).toEqual(expect.objectContaining({
      name: 'sidebar.footer.after-settings',
      id: 'lepal-auth',
      order: 10,
      locale: 'lepalAuth',
    }))
    expect(entry[1]).toBe(AuthAction)
    const injected = entry[0].inject?.()
    expect(typeof injected?.api).toBe('object')
    expect(typeof injected?.t).toBe('function')
  })

  it('keeps the English and Chinese dictionaries key-for-key', () => {
    expect(Object.keys(zh).sort()).toEqual(Object.keys(en).sort())
  })
})

describe('LePal auth dialog', () => {
  it('opens the system-browser flow from the compact entry, shows pending state, and cancels', async () => {
    const api = makeApi(signedOut())
    const popup = { closed: false, opener: {}, location: { replace: vi.fn() }, close: vi.fn() }
    const open = vi.spyOn(window, 'open').mockReturnValue(popup as never)
    renderAction(api, false)
    expect(api.state).toHaveBeenCalledOnce()
    const entry = screen.getByRole('button', { name: 'Sign in' })
    expect(screen.queryByText('Sign in')).toBeNull()
    fireEvent.click(entry)
    expect(await screen.findByRole('dialog', { name: 'LePal account' })).toBeTruthy()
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
    await waitFor(() => { expect(api.cancel).toHaveBeenCalledWith('attempt-1') })
    expect(await screen.findByText('Sign in to LePal')).toBeTruthy()
    expect(popup.close).toHaveBeenCalled()
  })

  it('opens Desktop sign-in directly through window.open instead of preopening about:blank', async () => {
    Object.defineProperty(globalThis, 'dshDesktop', { value: {}, configurable: true, writable: true })
    const api = makeApi(signedOut(), { start: vi.fn(async () => waiting()) })
    const open = vi.spyOn(window, 'open').mockReturnValue(null)
    renderAction(api)
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Sign in with browser' }))
    await waitFor(() => {
      expect(open).toHaveBeenCalledWith(`${ISSUER}/oauth/authorize?state=secret`, '_blank', 'noopener,noreferrer')
    })
    expect(open).toHaveBeenCalledOnce()
    expect(await screen.findByText('Continue in your browser')).toBeTruthy()
  })

  it('shows the signed-in identity and signs out from the dialog', async () => {
    const api = makeApi(signedIn())
    vi.spyOn(window, 'open').mockReturnValue(null)
    renderAction(api)
    const entry = await screen.findByRole('button', { name: 'Lin Xiao — LePal account' })
    expect(entry.textContent).toBe('Lin Xiao — LePal account')
    fireEvent.click(entry)
    expect(await screen.findByText('Signed in')).toBeTruthy()
    expect(screen.getByText('Lin Xiao')).toBeTruthy()
    expect(screen.getByText('@lin.xiao')).toBeTruthy()
    expect(screen.getByText('You are signed in to LePal.')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }))
    await waitFor(() => { expect(api.logout).toHaveBeenCalledOnce() })
    expect(await screen.findByText('Sign in to LePal')).toBeTruthy()
  })

  it('localizes start failures and terminal attempt errors', async () => {
    const api = makeApi(signedOut(), {
      start: vi.fn(async () => { throw new LePalAuthApiError('LEPAL_AUTH_NETWORK', 'offline') }),
    })
    vi.spyOn(window, 'open').mockReturnValue(null)
    const view = renderAction(api)
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Sign in with browser' }))
    expect(await screen.findByRole('alert')).toHaveProperty('textContent', 'Could not reach the local LePal sign-in route.')
    view.unmount()

    const failedApi = makeApi({
      ok: true, signedIn: false, issuer: ISSUER,
      attempt: { id: 'attempt-2', phase: 'failed', errorCode: 'TOKEN_EXCHANGE_REJECTED' },
    })
    renderAction(failedApi)
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))
    expect(await screen.findByRole('alert')).toHaveProperty('textContent', 'The browser sign-in could not be verified. Start again.')
  })

  it('offers a retry when the initial local state cannot be read', async () => {
    const state = vi.fn(async () => signedOut())
      .mockRejectedValueOnce(new LePalAuthApiError('LEPAL_AUTH_NETWORK', 'offline'))
      .mockRejectedValueOnce(new LePalAuthApiError('LEPAL_AUTH_NETWORK', 'offline'))
    const api = makeApi(signedOut(), { state })
    renderAction(api)
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))
    expect(await screen.findByText('Could not reach the local LePal sign-in route.')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    await waitFor(() => { expect(state).toHaveBeenCalledTimes(3) })
    expect(await screen.findByText('Sign in to LePal')).toBeTruthy()
  })
})
