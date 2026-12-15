// @vitest-environment jsdom
/** Switching Workspace reloads project skills for the selected real path. */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { SkillExplorerPanel } from '../src/client/panel.tsx'

const t = (key: string): string => key

afterEach(() => { cleanup(); vi.unstubAllGlobals() })

it('reloads skills when the Workspace selector changes', async () => {
  const workspaces = [
    { id: 'a', title: 'Alpha', path: '/workspace-a', projectRoot: '/workspace-a' },
    { id: 'b', title: 'Beta', path: '/workspace-b', projectRoot: '/workspace-b' },
  ]
  const fetch = vi.fn(async (input: string) => {
    const beta = input.includes('cwd=%2Fworkspace-b')
    return Response.json({
      cwd: beta ? '/workspace-b' : '/workspace-a',
      userRoot: '/home/user/.lepal/skills',
      workspaces,
      complete: true,
      groups: [{ key: 'unclassified', title: 'unclassified', skills: [{
        name: beta ? 'beta-skill' : 'alpha-skill', description: 'Project skill', source: 'project-dsh',
        category: 'unclassified', categorySource: 'unclassified',
        path: `${beta ? '/workspace-b' : '/workspace-a'}/.dsh/skills/${beta ? 'beta-skill' : 'alpha-skill'}/SKILL.md`,
        modelInvocable: true, userInvocable: true, writable: true,
      }] }],
    })
  })
  vi.stubGlobal('fetch', fetch)
  render(<SkillExplorerPanel t={t} />)
  await screen.findByText('alpha-skill')
  fireEvent.change(screen.getByLabelText('filter.workspace'), { target: { value: '/workspace-b' } })
  await waitFor(() => { expect(screen.getByText('beta-skill')).toBeTruthy() })
  expect(fetch).toHaveBeenCalledWith(expect.stringContaining('cwd=%2Fworkspace-b'), expect.anything())
})

it('summarizes project skills from every Workspace', async () => {
  const workspaces = [
    { id: 'a', title: 'Alpha', path: '/workspace-a', projectRoot: '/workspace-a' },
    { id: 'b', title: 'Beta', path: '/workspace-b', projectRoot: '/workspace-b' },
  ]
  const fetch = vi.fn(async (input: string) => {
    const beta = input.includes('cwd=%2Fworkspace-b')
    return Response.json({
      cwd: beta ? '/workspace-b' : '/workspace-a',
      userRoot: '/home/user/.lepal/skills', workspaces, complete: true,
      groups: [{ key: 'unclassified', title: 'unclassified', skills: [{
        name: beta ? 'beta-skill' : 'alpha-skill', description: 'Project skill', source: 'project-dsh',
        category: 'unclassified', categorySource: 'unclassified',
        path: `${beta ? '/workspace-b' : '/workspace-a'}/.dsh/skills/${beta ? 'beta-skill' : 'alpha-skill'}/SKILL.md`,
        modelInvocable: true, userInvocable: true, writable: true,
      }] }],
    })
  })
  vi.stubGlobal('fetch', fetch)
  render(<SkillExplorerPanel t={t} />)
  await screen.findByText('alpha-skill')
  fireEvent.change(screen.getByLabelText('filter.workspace'), { target: { value: 'all' } })
  await waitFor(() => {
    expect(screen.getByText('alpha-skill')).toBeTruthy()
    expect(screen.getByText('beta-skill')).toBeTruthy()
  })
  expect(screen.getAllByText('Alpha')).not.toHaveLength(0)
  expect(screen.getAllByText('Beta')).not.toHaveLength(0)
})
