// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { DesktopStartupPageRow } from '../src/client/DesktopStartupPageRow.tsx'
import { en, zh } from '../src/client/locales.ts'

afterEach(cleanup)

function mount(dictionary = en, bridge = {
  get: vi.fn(async () => 'every-launch' as const),
  set: vi.fn(async (policy: 'every-launch' | 'once' | 'signed-out') => policy),
}) {
  const t = ((key: keyof typeof dictionary) => dictionary[key]) as never
  const props = { bridge, t } as unknown as Parameters<typeof DesktopStartupPageRow>[0]
  render(<DesktopStartupPageRow {...props} />)
  return { bridge, dictionary }
}

describe('desktop startup page row', () => {
  it('shows the persisted policy and saves a new choice', async () => {
    const { bridge } = mount()
    const trigger = await screen.findByRole('button', { name: 'Startup page' })
    expect(trigger.textContent).toContain('Every launch')
    expect(screen.getByText('Applies to the next launch. The brand page appears on every app launch.')).toBeTruthy()
    fireEvent.click(trigger)
    fireEvent.click(await screen.findByRole('menuitem', { name: 'First launch only' }))
    await waitFor(() => { expect(bridge.set).toHaveBeenCalledWith('once') })
    await waitFor(() => { expect(trigger.textContent).toContain('First launch only') })
    expect(screen.getByText('Applies to the next launch. The brand page appears only on the first launch.')).toBeTruthy()
  })

  it('renders the Chinese choices through the locale seat', async () => {
    mount(zh)
    const trigger = await screen.findByRole('button', { name: '启动页显示' })
    fireEvent.click(trigger)
    expect(await screen.findByRole('menuitem', { name: '仅首次' })).toBeTruthy()
    expect(await screen.findByRole('menuitem', { name: '未登录时' })).toBeTruthy()
  })

  it('reports a read failure without inventing a policy', async () => {
    mount(en, { get: vi.fn(async () => { throw new Error('unavailable') }), set: vi.fn() })
    expect(await screen.findByRole('alert')).toHaveProperty('textContent', 'Could not read the startup page setting')
  })

  it('reports a save failure and keeps the previous policy', async () => {
    const bridge = { get: vi.fn(async () => 'every-launch' as const), set: vi.fn(async () => { throw new Error('write denied') }) }
    mount(en, bridge)
    const trigger = await screen.findByRole('button', { name: 'Startup page' })
    fireEvent.click(trigger)
    fireEvent.click(await screen.findByRole('menuitem', { name: 'When signed out' }))
    await waitFor(() => { expect(screen.getByRole('alert').textContent).toBe('Could not save the startup page setting') })
    expect(trigger.textContent).toContain('Every launch')
  })
})
