// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import type { GlobalStandardProps } from '@deepseek-ai/dsh-client-ui-slots/client'
import { ChangelogSection } from '../src/client/ChangelogSection.tsx'
import { en, zh, type ChangelogKey } from '../src/client/locales.ts'

afterEach(cleanup)

const unusedHook = (() => { throw new Error('unused by the changelog fixture') }) as never
const kit = {
  useResource: unusedHook, usePanelInfo: unusedHook,
  useSessions: unusedHook, useSessionStatus: unusedHook, useSessionRetainInfo: unusedHook,
  useSessionAccess: unusedHook, useWorkspaces: unusedHook, useWorkspaceAccess: unusedHook,
  useRemoteAccess: unusedHook, useContextMenu: unusedHook,
  useMediaQuery: unusedHook, useMobile: unusedHook, useDocumentPortal: unusedHook,
  useDocumentViewport: unusedHook, useTheme: unusedHook,
} satisfies GlobalStandardProps

function mount(dictionary: Record<ChangelogKey, string>) {
  const t = (key: string) => (dictionary as Record<string, string>)[key] ?? key
  return render(<ChangelogSection {...kit} close={() => {}} t={t} />)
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
