// @vitest-environment jsdom
/** Inactive tabs stay mounted so drafts and list filters survive tab switches. */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { SkillExplorerPanel } from '../src/client/panel.tsx'

const t = (key: string): string => key

afterEach(() => { cleanup(); vi.unstubAllGlobals() })

it('keeps create drafts and skill filters when switching tabs', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({
    cwd: '/workspace', userRoot: '/home/user/.lepal/skills', complete: true,
    workspaces: [{ id: 'ws', title: 'Workspace', path: '/workspace', projectRoot: '/workspace' }],
    groups: [{ key: 'project-dsh', title: 'project', skills: [{
      name: 'alpha-skill', description: 'Alpha', source: 'project-dsh',
      path: '/workspace/.dsh/skills/alpha-skill/SKILL.md',
      modelInvocable: true, userInvocable: true, writable: true,
    }] }],
  })))
  render(<SkillExplorerPanel t={t} />)
  await screen.findByText('alpha-skill')

  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'alpha' } })
  fireEvent.click(screen.getByRole('tab', { name: 'tab.create' }))
  fireEvent.change(screen.getByLabelText('form.name'), { target: { value: 'draft-skill' } })
  fireEvent.change(screen.getByLabelText('form.description'), { target: { value: 'Draft description' } })
  fireEvent.click(screen.getByRole('tab', { name: 'tab.skills' }))
  await waitFor(() => { expect((screen.getByRole('searchbox') as HTMLInputElement).value).toBe('alpha') })
  fireEvent.click(screen.getByRole('tab', { name: 'tab.create' }))
  expect((screen.getByLabelText('form.name') as HTMLInputElement).value).toBe('draft-skill')
  expect((screen.getByLabelText('form.description') as HTMLTextAreaElement).value).toBe('Draft description')
})
