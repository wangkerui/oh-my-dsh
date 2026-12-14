// @vitest-environment jsdom
/** The row switch invokes set-enabled and refreshes the list. */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { SkillExplorerPanel } from '../src/client/panel.tsx'

const t = (key: string): string => key
let enabled = true

afterEach(() => { cleanup(); vi.unstubAllGlobals(); enabled = true })

it('sends the opposite enable state when the switch is clicked', async () => {
  const fetch = vi.fn(async (input: string) => {
    if (input.includes('/set-enabled')) {
      enabled = false
      return Response.json({ ok: true, enabled: false })
    }
    return Response.json({
      cwd: '/workspace', userRoot: '/home/user/.lepal/skills', complete: true,
      workspaces: [{ id: 'ws', title: 'Workspace', path: '/workspace', projectRoot: '/workspace' }],
      groups: [{ key: 'project-dsh', title: 'project', skills: [{
        name: 'project-helper', description: 'Project helper', source: 'project-dsh',
        path: '/workspace/.dsh/skills/project-helper/SKILL.md',
        modelInvocable: enabled, userInvocable: true, writable: true,
      }] }],
    })
  })
  vi.stubGlobal('fetch', fetch)
  render(<SkillExplorerPanel t={t} />)
  const toggle = await screen.findByRole('switch')
  expect(toggle.getAttribute('aria-checked')).toBe('true')
  fireEvent.click(toggle)
  await waitFor(() => {
    expect(fetch).toHaveBeenCalledWith('api/lepal-skill-explorer/set-enabled', expect.objectContaining({
      method: 'POST', body: expect.stringContaining('"enabled":false'),
    }))
  })
  await waitFor(() => { expect(screen.getByRole('switch').getAttribute('aria-checked')).toBe('false') })
})
