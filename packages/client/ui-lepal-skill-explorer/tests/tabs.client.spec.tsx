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
  await waitFor(() => { expect(screen.getByRole('searchbox')).toHaveProperty('value', 'alpha') })
  fireEvent.click(screen.getByRole('tab', { name: 'tab.create' }))
  expect(screen.getByLabelText('form.name')).toHaveProperty('value', 'draft-skill')
  expect(screen.getByLabelText('form.description')).toHaveProperty('value', 'Draft description')
})

it('opens the independent ClawPartner tab and imports a listed skill', async () => {
  const fetch = vi.fn(async (input: string) => {
    if (input.includes('/clawpartner/list')) return Response.json({
      root: '/home/user/.pal/workspaces/default/skills',
      skills: [{ name: 'partner-skill', description: 'Partner', source: 'clawpartner', path: '/partner/SKILL.md', modelInvocable: true, userInvocable: true, writable: false }],
    })
    if (input.includes('/clawpartner/import')) return Response.json({ imported: 1, skipped: 0, outcomes: [{ name: 'partner-skill', status: 'imported' }] })
    return Response.json({ cwd: '/workspace', userRoot: '/home/user/.lepal/skills', complete: true, workspaces: [], groups: [] })
  })
  vi.stubGlobal('fetch', fetch)
  render(<SkillExplorerPanel t={t} />)
  expect(fetch).not.toHaveBeenCalledWith('api/lepal-skill-explorer/clawpartner/list', expect.anything())
  fireEvent.click(screen.getByRole('tab', { name: 'tab.clawpartner' }))
  await screen.findByText('partner-skill')
  fireEvent.click(screen.getByRole('button', { name: 'clawpartner.importNamed' }))
  await screen.findByText('clawpartner.imported')
  expect(fetch).toHaveBeenCalledWith('api/lepal-skill-explorer/clawpartner/import', expect.objectContaining({ method: 'POST' }))
})
