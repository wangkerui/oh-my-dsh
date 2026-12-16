// @vitest-environment jsdom
/** The row export action downloads the host-built skill zip. */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { SkillExplorerPanel } from '../src/client/panel.tsx'

const t = (key: string): string => key

afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks() })

it('requests a zip and starts a download from the more menu', async () => {
  const clicks = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
  const create = vi.fn(() => 'blob:skill')
  const revoke = vi.fn()
  Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: create })
  Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: revoke })
  const fetch = vi.fn(async (input: string) => {
    if (input.includes('/export')) return new Response(new Blob(['zip']), { status: 200 })
    return Response.json({
      cwd: '/workspace', userRoot: '/home/user/.lepal/skills', complete: true,
      workspaces: [{ id: 'ws', title: 'Workspace', path: '/workspace', projectRoot: '/workspace' }],
      groups: [{ key: 'unclassified', title: 'unclassified', skills: [{
        name: 'project-helper', description: 'Project helper', source: 'project-dsh',
        category: 'unclassified', categorySource: 'unclassified',
        path: '/workspace/.dsh/skills/project-helper/SKILL.md',
        modelInvocable: true, userInvocable: true, writable: true,
      }] }],
    })
  })
  vi.stubGlobal('fetch', fetch)
  render(<SkillExplorerPanel t={t} />)
  await screen.findByText('project-helper')
  fireEvent.click(screen.getByRole('button', { name: 'action.more' }))
  fireEvent.click(screen.getByRole('menuitem', { name: 'action.export' }))
  await waitFor(() => {
    expect(fetch).toHaveBeenCalledWith(expect.stringContaining('/export?name=project-helper'), expect.objectContaining({ headers: { accept: 'application/zip' } }))
  })
  expect(create).toHaveBeenCalledOnce()
  expect(clicks).toHaveBeenCalledOnce()
  await waitFor(() => { expect(revoke).toHaveBeenCalledWith('blob:skill') })
})
