// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Welcome } from '../src/client/WelcomePage.tsx'
import { resolveDesktopLocale } from '../src/locale.ts'
import type { WelcomeApi } from '../src/welcome-api.ts'

const html = readFileSync(join(import.meta.dirname, '../renderer/welcome.html'), 'utf8')
const brand = readFileSync(join(import.meta.dirname, '../renderer/assets/welcome-brand.svg'), 'utf8')
afterEach(cleanup)

function mount(language = 'zh-CN', enterWorkspace = vi.fn(async () => {})): { api: WelcomeApi; enterWorkspace: typeof enterWorkspace } {
  cleanup()
  const api: WelcomeApi = {
    ...resolveDesktopLocale(language),
    enterWorkspace,
  }
  render(<Welcome api={api} />)
  return { api, enterWorkspace }
}

describe('desktop welcome presentation', () => {
  it.each([
    ['en', ['LePal', 'LePal /ˈlə pæl/, your Leasing Pal', 'To become a leader in the financial leasing industry', 'Get started']],
    ['zh-CN', ['LePal', 'LePal /ˈlə pæl/, your Leasing Pal', '成为金融租赁行业的领先者', '开始使用']],
  ] as const)('renders the %s brand entry and company vision', (language, [brandName, heading, vision, action]) => {
    const { api } = mount(language)
    const image = document.querySelector('img')!
    expect(document.documentElement.lang).toBe(language)
    expect(document.title).toBe(brandName)
    expect(image.getAttribute('src')).toBe('assets/welcome-brand.svg')
    expect(image.getAttribute('alt')).toBe(brandName)
    expect(document.querySelector('#welcome-heading')?.textContent).toBe(heading)
    expect([...document.querySelectorAll('#welcome-heading strong')].map(node => node.textContent)).toEqual(['LePal', 'Le', 'Pal'])
    expect(document.querySelector('#welcome-heading .phonetic')?.textContent?.trim()).toBe('/ˈlə pæl/')
    expect(document.querySelector('#welcome-vision')?.textContent).toBe(vision)
    expect(screen.getByRole('button', { name: action }).textContent).toBe(action)
    expect(document.activeElement).toBe(screen.getByRole('button', { name: action }))
    expect(document.querySelector('form')).toBeNull()
    expect(document.querySelector('input')).toBeNull()
    expect(api.messages.welcomeStart).toBe(action)
  })

  it('prevents a competing completion and shows a retryable failure', async () => {
    const pending = Promise.withResolvers<undefined>()
    const enterWorkspace = vi.fn(() => pending.promise)
    mount('en', enterWorkspace)
    const button = screen.getByRole('button', { name: 'Get started' })
    fireEvent.click(button)
    fireEvent.click(button)
    expect(enterWorkspace).toHaveBeenCalledOnce()
    expect(button).toHaveProperty('disabled', true)
    expect(button.getAttribute('aria-busy')).toBe('true')
    pending.reject(new Error('private startup failure'))
    await vi.waitFor(() => { expect(button).toHaveProperty('disabled', false) })
    expect(document.querySelector('#welcome-error')?.textContent).toBe('Could not open the workspace. Please try again.')
    expect(document.body.textContent).not.toContain('private startup failure')
    fireEvent.click(button)
    expect(enterWorkspace).toHaveBeenCalledTimes(2)
  })

  it('keeps visible copy in locale dictionaries and denies network access', () => {
    expect([...html.matchAll(/>([^<]*\p{L}[^<]*)</gu)]).toEqual([])
    expect(html).toContain("default-src 'none'")
    expect(html).toContain("form-action 'none'")
    expect(brand).not.toMatch(/DeepSeek|Harness/u)
  })
})
