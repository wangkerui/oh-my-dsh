// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { ChangelogSection } from '../src/client/ChangelogSection.tsx'
import { en, zh, type ChangelogKey } from '../src/client/locales.ts'

afterEach(cleanup)

function mount(dictionary: Record<ChangelogKey, string>) {
  const t = ((key: ChangelogKey) => dictionary[key]) as never
  const props = { t } as unknown as Parameters<typeof ChangelogSection>[0]
  return render(<ChangelogSection {...props} />)
}

describe('changelog settings section', () => {
  it('renders the newest release with the latest badge and grouped points', () => {
    const view = mount(en)
    expect(view.getByRole('heading', { name: 'Changelog' })).toBeTruthy()
    expect(view.getByRole('heading', { name: '0.2.1' })).toBeTruthy()
    expect(view.getByText('Latest')).toBeTruthy()
    expect(view.getByText('2026-12-08')).toBeTruthy()
    expect(view.getByRole('heading', { name: 'Skill Explorer (new)' })).toBeTruthy()
    expect(view.getByText(/Bundled skill-creator and skill-reviewer/)).toBeTruthy()
  })

  it('renders the Chinese copy through the locale seat', () => {
    const view = mount(zh)
    expect(view.getByRole('heading', { name: '更新日志' })).toBeTruthy()
    expect(view.getByRole('heading', { name: '技能中心（新）' })).toBeTruthy()
    expect(view.getByText('最新')).toBeTruthy()
  })
})
