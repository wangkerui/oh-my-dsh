// @vitest-environment jsdom
/** The panel renders grouped skills and opens the editor for a writable row. */
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { SkillExplorerPanel } from '../src/client/panel.tsx'

const t = (key: string): string => ({
  'panel.title': 'Skill Explorer',
  'panel.search': 'Search skills',
  'panel.empty': 'No skills found.',
  'panel.error': 'Could not load skills.',
  'panel.loading': 'Loading skills…',
  'panel.count': '{count} skills',
  'panel.detail': 'Skill details',
  'panel.back': 'Back to skills',
  'panel.file': 'Instruction file',
  'list.details': 'Details',
  'list.hideDetails': 'Hide details',
  'list.when': 'When: {when}',
}[key] ?? key)

afterEach(() => { cleanup(); vi.unstubAllGlobals() })

it('lists grouped skills, filters by search, and reads a skill body', async () => {
  vi.stubGlobal('fetch', vi.fn(async (input: string) => {
    if (input.includes('/list')) {
      return Response.json({
        cwd: '/workspace', userRoot: '/home/user/.lepal/skills', workspaces: [{ id: 'ws', title: 'Workspace', path: '/workspace', projectRoot: '/workspace' }], complete: true, groups: [{
          key: 'data', title: 'data', skills: [{
            name: 'skill-creator', description: 'Create and improve skills', source: 'bundled', path: '/skills/skill-creator/SKILL.md',
            category: 'data', categorySource: 'explicit', modelInvocable: true, userInvocable: true, writable: false,
          }],
        }, {
          key: 'unclassified', title: 'unclassified', skills: [{
            name: 'project-helper', description: 'Project helper', source: 'project-dsh', path: '/workspace/.dsh/skills/project-helper/SKILL.md',
            category: 'unclassified', categorySource: 'unclassified', modelInvocable: true, userInvocable: true, writable: true,
          }],
        }],
      })
    }
    return Response.json({ name: 'skill-creator', description: 'Create and improve skills', path: '/skills/skill-creator/SKILL.md', content: '# Skill Creator\n\nBody', modelInvocable: true, userInvocable: true, writable: false })
  }))

  render(<SkillExplorerPanel t={t} />)
  await waitFor(() => { expect(screen.getByText('project-helper')).toBeTruthy() })
  expect(screen.queryByText('skill-creator')).toBeNull()
  expect(screen.getByText('project-helper')).toBeTruthy()

  fireEvent.click(screen.getByRole('button', { name: 'filter.toggle' }))
  fireEvent.click(screen.getByRole('button', { name: 'filter.mark.readonly' }))
  await waitFor(() => { expect(screen.getByText('skill-creator')).toBeTruthy() })

  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'creator' } })
  expect(screen.queryByText('project-helper')).toBeNull()
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: '' } })
  await waitFor(() => { expect(screen.getByText('project-helper')).toBeTruthy() })
  fireEvent.click(screen.getByRole('button', { name: 'action.edit' }))
  fireEvent.click(await screen.findByRole('button', { name: 'form.next' }))
  await waitFor(() => { expect(screen.getByDisplayValue(/# Skill Creator/)).toBeTruthy() })
})

it('keeps details hidden until the info control is activated', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({
    cwd: '/workspace', userRoot: '/home/user/.lepal/skills', complete: true,
    workspaces: [{ id: 'ws', title: 'Workspace', path: '/workspace', projectRoot: '/workspace' }],
    groups: [{ key: 'unclassified', title: 'unclassified', skills: [{
      name: 'project-helper', description: 'Project helper', whenToUse: 'For project support tasks',
      source: 'project-dsh', path: '/workspace/.dsh/skills/project-helper/SKILL.md',
      category: 'unclassified', categorySource: 'unclassified',
      modelInvocable: true, userInvocable: true, writable: true,
    }] }],
  })))
  render(<SkillExplorerPanel t={t} />)
  const card = (await screen.findByText('project-helper')).closest('article')
  if (card === null) throw new Error('skill card missing')
  expect(within(card).queryByText('/workspace/.dsh/skills/project-helper/SKILL.md')).toBeNull()
  fireEvent.click(within(card).getByRole('button', { name: 'Details' }))
  expect(within(card).getByText('When: For project support tasks')).toBeTruthy()
  expect(within(card).getByText('/workspace/.dsh/skills/project-helper/SKILL.md')).toBeTruthy()
  fireEvent.click(within(card).getByRole('button', { name: 'Hide details' }))
  expect(within(card).queryByText('/workspace/.dsh/skills/project-helper/SKILL.md')).toBeNull()
})

it('hides read-only skills by default and reveals them through the Show filter', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({
    cwd: '/workspace', userRoot: '/home/user/.lepal/skills', complete: true,
    workspaces: [{ id: 'ws', title: 'Workspace', path: '/workspace', projectRoot: '/workspace' }],
    groups: [{ key: 'unclassified', title: 'unclassified', skills: [{
      name: 'bundled-skill', description: 'Bundled', source: 'bundled',
      category: 'unclassified', categorySource: 'unclassified',
      modelInvocable: true, userInvocable: true, writable: false,
    }] }],
  })))
  render(<SkillExplorerPanel t={t} />)
  await screen.findByText('list.emptyReadonly')
  expect(screen.queryByText('bundled-skill')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'filter.toggle' }))
  fireEvent.click(screen.getByRole('button', { name: 'filter.mark.readonly' }))
  expect(await screen.findByText('bundled-skill')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'filter.clear' }))
  await screen.findByText('list.emptyReadonly')
  expect(screen.queryByText('bundled-skill')).toBeNull()
})

it('changes a card category through the Host and regroups it', async () => {
  let category = 'unclassified'
  let categorySource = 'unclassified'
  const fetch = vi.fn(async (input: string, init?: RequestInit) => {
    if (input.includes('/set-category')) {
      const bytes = init?.body
      if (typeof bytes !== 'string') throw new Error('expected JSON body')
      const parsed: unknown = JSON.parse(bytes)
      if (typeof parsed !== 'object' || parsed === null) throw new Error('expected JSON object')
      const next = (parsed as Record<string, unknown>).category
      category = typeof next === 'string' ? next : 'unclassified'
      categorySource = typeof next === 'string' ? 'explicit' : 'unclassified'
      return Response.json({ ok: true, category: next })
    }
    return Response.json({
      cwd: '/workspace', userRoot: '/home/user/.lepal/skills', complete: true,
      workspaces: [{ id: 'ws', title: 'Workspace', path: '/workspace', projectRoot: '/workspace' }],
      groups: [{ key: category, title: category, skills: [{
        name: 'project-helper', description: 'Project helper', source: 'project-dsh',
        category, categorySource, path: '/workspace/.dsh/skills/project-helper/SKILL.md',
        modelInvocable: true, userInvocable: true, writable: true,
      }] }],
    })
  })
  vi.stubGlobal('fetch', fetch)
  render(<SkillExplorerPanel t={t} />)
  const card = (await screen.findByText('project-helper')).closest('article')
  if (card === null) throw new Error('skill card missing')
  fireEvent.click(within(card).getByRole('button', { name: 'action.more' }))
  fireEvent.click(screen.getByRole('menuitem', { name: 'list.category' }))
  fireEvent.click(screen.getByRole('menuitem', { name: 'category.data' }))
  await waitFor(() => {
    expect(fetch).toHaveBeenCalledWith('api/lepal-skill-explorer/set-category', expect.any(Object))
  })
  const call = fetch.mock.calls.find(([input]) => input === 'api/lepal-skill-explorer/set-category')
  const body = call?.[1]?.body
  if (typeof body !== 'string') throw new Error('expected JSON body')
  expect(JSON.parse(body)).toMatchObject({ name: 'project-helper', category: 'data' })
  await waitFor(() => {
    expect(document.querySelector('[data-category="data"][data-count="1"]')).not.toBeNull()
  })
  const regrouped = (await screen.findByText('project-helper')).closest('article')
  if (regrouped === null) throw new Error('regrouped skill card missing')
  fireEvent.click(within(regrouped).getByRole('button', { name: 'Details' }))
  expect(within(regrouped).queryByText('category.data')).toBeNull()
  expect(within(regrouped).queryByText('category.source.explicit')).toBeNull()
  expect(within(regrouped).getByText('/workspace/.dsh/skills/project-helper/SKILL.md')).toBeTruthy()
})

it('moves delete and its confirmation into the more menu', async () => {
  const fetch = vi.fn(async (input: string) => {
    if (input.includes('/delete')) return Response.json({ ok: true, moved: '/workspace/.dsh/skills/.trash/project-helper' })
    return Response.json({
      cwd: '/workspace', userRoot: '/home/user/.lepal/skills', complete: true,
      workspaces: [{ id: 'ws', title: 'Workspace', path: '/workspace', projectRoot: '/workspace' }],
      groups: [{ key: 'unclassified', title: 'unclassified', skills: [{
        name: 'project-helper', description: 'Project helper', source: 'project-dsh',
        path: '/workspace/.dsh/skills/project-helper/SKILL.md', category: 'unclassified', categorySource: 'unclassified',
        modelInvocable: true, userInvocable: true, writable: true,
      }] }],
    })
  })
  vi.stubGlobal('fetch', fetch)
  render(<SkillExplorerPanel t={t} />)
  const card = (await screen.findByText('project-helper')).closest('article')
  if (card === null) throw new Error('skill card missing')
  expect(within(card).queryByRole('button', { name: 'action.delete' })).toBeNull()
  expect(within(card).queryByRole('button', { name: 'action.export' })).toBeNull()
  fireEvent.click(within(card).getByRole('button', { name: 'action.more' }))
  expect(screen.getByRole('menuitem', { name: 'action.export' })).toBeTruthy()
  expect(screen.getByRole('menuitem', { name: 'list.category' })).toBeTruthy()
  fireEvent.click(screen.getByRole('menuitem', { name: 'action.delete' }))
  fireEvent.click(screen.getByRole('menuitem', { name: 'action.confirmDelete' }))
  await waitFor(() => { expect(fetch).toHaveBeenCalledWith('api/lepal-skill-explorer/delete', expect.objectContaining({ method: 'POST' })) })
})

it('styles failed and rejected review badges as errors', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({
    cwd: '/workspace', userRoot: '/home/user/.lepal/skills', complete: true,
    workspaces: [{ id: 'ws', title: 'Workspace', path: '/workspace', projectRoot: '/workspace' }],
    groups: [{ key: 'unclassified', title: 'unclassified', skills: [{
      name: 'errored-skill', description: 'Errored', source: 'project-dsh',
      path: '/workspace/.dsh/skills/errored-skill/SKILL.md', category: 'unclassified', categorySource: 'unclassified',
      modelInvocable: false, userInvocable: true, writable: true,
      review: { status: 'error', reviewedAt: '2026-12-16T00:00:00.000Z', message: 'model failed' },
    }, {
      name: 'rejected-skill', description: 'Rejected', source: 'project-dsh',
      path: '/workspace/.dsh/skills/rejected-skill/SKILL.md', category: 'unclassified', categorySource: 'unclassified',
      modelInvocable: false, userInvocable: true, writable: true,
      review: { status: 'rejected', reviewedAt: '2026-12-16T00:00:00.000Z', verdict: 'block', summary: 'Blocked' },
    }] }],
  })))
  render(<SkillExplorerPanel t={t} />)
  await screen.findByText('errored-skill')
  expect(screen.getByText('review.status.error').getAttribute('data-tone')).toBe('danger')
  expect(screen.getByText('review.status.rejected').getAttribute('data-tone')).toBe('danger')
})
