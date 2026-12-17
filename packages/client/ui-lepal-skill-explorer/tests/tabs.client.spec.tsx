// @vitest-environment jsdom
/** Inactive tabs stay mounted so drafts and list filters survive tab switches. */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { SkillExplorerPanel } from '../src/client/panel.tsx'

const t = (key: string): string => key

afterEach(() => { cleanup(); vi.unstubAllGlobals() })

it('keeps create drafts and skill filters when leaving the library', async () => {
  let listCalls = 0
  vi.stubGlobal('fetch', vi.fn(async (input: string) => {
    if (input.includes('/list')) listCalls += 1
    return Response.json({
      cwd: '/workspace', userRoot: '/home/user/.lepal/skills', complete: true,
      workspaces: [{ id: 'ws', title: 'Workspace', path: '/workspace', projectRoot: '/workspace' }],
      groups: [{ key: 'unclassified', title: 'unclassified', skills: [{
        name: 'alpha-skill', description: 'Alpha', source: 'project-dsh',
        category: 'unclassified', categorySource: 'unclassified',
        path: '/workspace/.dsh/skills/alpha-skill/SKILL.md',
        modelInvocable: true, userInvocable: true, writable: true,
      }] }],
    })
  }))
  render(<SkillExplorerPanel t={t} />)
  await screen.findByText('alpha-skill')

  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'alpha' } })
  fireEvent.click(screen.getByRole('button', { name: 'action.create' }))
  fireEvent.click(screen.getByRole('button', { name: 'form.fillManually' }))
  fireEvent.change(screen.getByLabelText('form.name'), { target: { value: 'draft-skill' } })
  fireEvent.change(screen.getByLabelText('form.description'), { target: { value: 'Draft description' } })
  fireEvent.click(screen.getByRole('button', { name: 'panel.back' }))
  await waitFor(() => { expect(screen.getByRole('searchbox')).toHaveProperty('value', 'alpha') })
  await waitFor(() => { expect(listCalls).toBeGreaterThanOrEqual(2) })
  fireEvent.click(screen.getByRole('button', { name: 'action.create' }))
  expect(screen.getByLabelText('form.name')).toHaveProperty('value', 'draft-skill')
  expect(screen.getByLabelText('form.description')).toHaveProperty('value', 'Draft description')
})

it('refreshes the list after a write result returns and keeps the search filter', async () => {
  let listCalls = 0
  const fetch = vi.fn(async (input: string) => {
    if (input.includes('/list')) {
      listCalls += 1
      return Response.json({
        cwd: '/workspace', userRoot: '/home/user/.lepal/skills', complete: true,
        workspaces: [{ id: 'ws', title: 'Workspace', path: '/workspace', projectRoot: '/workspace' }],
        groups: [{ key: 'unclassified', title: 'unclassified', skills: [{
          name: 'alpha-skill', description: 'Alpha', source: 'project-dsh',
          category: 'unclassified', categorySource: 'unclassified',
          path: '/workspace/.dsh/skills/alpha-skill/SKILL.md',
          modelInvocable: true, userInvocable: true, writable: true,
        }] }],
      })
    }
    if (input.includes('/create/review/start')) return Response.json({
      id: 'create-review', status: 'completed', completed: 1, total: 1,
      candidates: [{
        name: 'new-skill', description: 'A new skill', files: ['SKILL.md'],
        verdict: 'allow', summary: 'No findings.', findings: [], residualRisk: '',
        category: 'data', categorySource: 'llm',
      }],
    })
    if (input.includes('/import/review/commit')) return Response.json({
      ok: true, imported: 1, skipped: 0, outcomes: [{ name: 'new-skill', status: 'imported' }],
    })
    return Response.json({ ok: true })
  })
  vi.stubGlobal('fetch', fetch)
  render(<SkillExplorerPanel t={t} />)
  await screen.findByText('alpha-skill')
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'alpha' } })
  const before = listCalls
  fireEvent.click(screen.getByRole('button', { name: 'action.create' }))
  fireEvent.click(screen.getByRole('button', { name: 'form.fillManually' }))
  fireEvent.change(screen.getByLabelText('form.name'), { target: { value: 'new-skill' } })
  fireEvent.change(screen.getByLabelText('form.description'), { target: { value: 'A new skill' } })
  fireEvent.change(screen.getByLabelText('form.content'), { target: { value: '# New skill\n' } })
  fireEvent.click(screen.getByRole('button', { name: 'form.next' }))
  fireEvent.click(screen.getByRole('button', { name: 'form.next' }))
  await screen.findByLabelText('form.reviewCategory new-skill')
  fireEvent.click(screen.getByRole('button', { name: 'action.create' }))
  await screen.findByRole('heading', { name: 'result.title' })
  fireEvent.click(screen.getByRole('button', { name: 'result.backToList' }))
  await waitFor(() => { expect(listCalls).toBeGreaterThan(before) })
  expect(screen.getByRole('searchbox')).toHaveProperty('value', 'alpha')
  expect(screen.getByText('result.created.enabled')).toBeTruthy()
  await waitFor(() => { expect(screen.getByRole('button', { name: 'action.create' })).toBeTruthy() })
})

it('keeps the write result visible when the automatic refresh fails', async () => {
  let listCalls = 0
  const fetch = vi.fn(async (input: string) => {
    if (input.includes('/list')) {
      listCalls += 1
      if (listCalls > 1) return Response.json({ error: 'list unavailable' }, { status: 400 })
      return Response.json({
        cwd: '/workspace', userRoot: '/home/user/.lepal/skills', complete: true,
        workspaces: [{ id: 'ws', title: 'Workspace', path: '/workspace', projectRoot: '/workspace' }],
        groups: [],
      })
    }
    if (input.includes('/create/review/start')) return Response.json({
      id: 'create-review', status: 'completed', completed: 1, total: 1,
      candidates: [{
        name: 'new-skill', description: 'A new skill', files: ['SKILL.md'],
        verdict: 'allow', summary: 'No findings.', findings: [], residualRisk: '',
        category: 'data', categorySource: 'llm',
      }],
    })
    if (input.includes('/import/review/commit')) return Response.json({
      ok: true, imported: 1, skipped: 0, outcomes: [{ name: 'new-skill', status: 'imported' }],
    })
    return Response.json({ ok: true })
  })
  vi.stubGlobal('fetch', fetch)
  render(<SkillExplorerPanel t={t} />)
  await screen.findByText('list.empty')
  fireEvent.click(screen.getByRole('button', { name: 'action.create' }))
  fireEvent.click(screen.getByRole('button', { name: 'form.fillManually' }))
  fireEvent.change(screen.getByLabelText('form.name'), { target: { value: 'new-skill' } })
  fireEvent.change(screen.getByLabelText('form.description'), { target: { value: 'A new skill' } })
  fireEvent.change(screen.getByLabelText('form.content'), { target: { value: '# New skill\n' } })
  fireEvent.click(screen.getByRole('button', { name: 'form.next' }))
  fireEvent.click(screen.getByRole('button', { name: 'form.next' }))
  await screen.findByLabelText('form.reviewCategory new-skill')
  fireEvent.click(screen.getByRole('button', { name: 'action.create' }))
  await screen.findByRole('heading', { name: 'result.title' })
  fireEvent.click(screen.getByRole('button', { name: 'result.backToList' }))
  await screen.findByText('result.refreshFailed')
  expect(screen.getByText('result.created.enabled')).toBeTruthy()
  expect(screen.getByText('list unavailable')).toBeTruthy()
})

it('returns from a write result to the previous step and starts a fresh review', async () => {
  let reviewStarts = 0
  let commits = 0
  const fetch = vi.fn(async (input: string) => {
    if (input.includes('/list')) return Response.json({
      cwd: '/workspace', userRoot: '/home/user/.lepal/skills', complete: true,
      workspaces: [{ id: 'ws', title: 'Workspace', path: '/workspace', projectRoot: '/workspace' }],
      groups: [],
    })
    if (input.includes('/create/review/start')) {
      reviewStarts += 1
      return Response.json({
        id: `create-review-${reviewStarts}`, status: 'completed', completed: 1, total: 1,
        candidates: [{
          name: 'new-skill', description: 'A new skill', files: ['SKILL.md'],
          verdict: 'allow', summary: 'No findings.', findings: [], residualRisk: '',
          category: 'data', categorySource: 'llm',
        }],
      })
    }
    if (input.includes('/import/review/commit')) {
      commits += 1
      return Response.json({
        ok: true, imported: 1, skipped: 0, outcomes: [{ name: 'new-skill', status: 'imported' }],
      })
    }
    return Response.json({ ok: true })
  })
  vi.stubGlobal('fetch', fetch)
  render(<SkillExplorerPanel t={t} />)
  await screen.findByText('list.empty')
  fireEvent.click(screen.getByRole('button', { name: 'action.create' }))
  fireEvent.click(screen.getByRole('button', { name: 'form.fillManually' }))
  fireEvent.change(screen.getByLabelText('form.name'), { target: { value: 'new-skill' } })
  fireEvent.change(screen.getByLabelText('form.description'), { target: { value: 'A new skill' } })
  fireEvent.change(screen.getByLabelText('form.content'), { target: { value: '# New skill\n' } })
  fireEvent.click(screen.getByRole('button', { name: 'form.next' }))
  fireEvent.click(screen.getByRole('button', { name: 'form.next' }))
  await screen.findByLabelText('form.reviewCategory new-skill')
  fireEvent.click(screen.getByRole('button', { name: 'action.create' }))
  await screen.findByRole('heading', { name: 'result.title' })
  fireEvent.click(screen.getByRole('button', { name: 'form.previous' }))
  expect(screen.queryByRole('heading', { name: 'result.title' })).toBeNull()
  expect(screen.getByRole('heading', { name: 'form.step.confirm' })).toBeTruthy()
  expect(reviewStarts).toBe(1)
  expect(commits).toBe(1)
  fireEvent.click(screen.getByRole('button', { name: 'form.next' }))
  await screen.findByLabelText('form.reviewCategory new-skill')
  expect(reviewStarts).toBe(2)
  expect(commits).toBe(1)
})

it('opens the ClawPartner page and imports the selected skill', async () => {
  const fetch = vi.fn(async (input: string) => {
    if (input.includes('/clawpartner/list')) return Response.json({
      root: '/home/user/.pal/workspaces/default/skills',
      skills: [{ name: 'partner-skill', description: 'Partner', source: 'clawpartner', path: '/partner/SKILL.md', category: 'unclassified', categorySource: 'unclassified', modelInvocable: true, userInvocable: true, writable: false }],
    })
    if (input.includes('/clawpartner/review/start')) return Response.json({
      id: 'claw-review', status: 'completed', completed: 1, total: 1, candidates: [{
        name: 'partner-skill', description: 'Partner', files: ['SKILL.md'],
        verdict: 'allow', summary: 'No findings.', findings: [], residualRisk: '',
        category: 'other', categorySource: 'other',
      }],
    })
    if (input.includes('/import/review/commit')) return Response.json({
      imported: 1, skipped: 0, outcomes: [{ name: 'partner-skill', status: 'imported' }],
    })
    return Response.json({ cwd: '/workspace', userRoot: '/home/user/.lepal/skills', complete: true, workspaces: [], groups: [] })
  })
  vi.stubGlobal('fetch', fetch)
  render(<SkillExplorerPanel t={t} />)
  expect(fetch).not.toHaveBeenCalledWith('api/lepal-skill-explorer/clawpartner/list', expect.anything())
  fireEvent.click(screen.getByRole('button', { name: 'action.importClawPartner' }))
  await screen.findByText('partner-skill')
  fireEvent.click(screen.getByRole('button', { name: 'form.next' }))
  fireEvent.click(screen.getByRole('button', { name: 'form.next' }))
  await screen.findByText('form.reviewApproved')
  fireEvent.click(screen.getByRole('button', { name: 'form.import' }))
  await screen.findByText('result.imported.counts')
  expect(fetch).toHaveBeenCalledWith('api/lepal-skill-explorer/clawpartner/review/start', expect.objectContaining({ method: 'POST' }))
  expect(fetch).toHaveBeenCalledWith('api/lepal-skill-explorer/import/review/commit', expect.objectContaining({ method: 'POST' }))
})

it('keeps an unreviewed skill disabled until the card review passes', async () => {
  let approved = false
  const fetch = vi.fn(async (input: string) => {
    if (input.includes('/review-skill')) {
      approved = true
      return Response.json({ ok: true, approved: true, review: {} })
    }
    return Response.json({
      cwd: '/workspace', userRoot: '/home/user/.lepal/skills', complete: true,
      workspaces: [{ id: 'ws', title: 'Workspace', path: '/workspace', projectRoot: '/workspace' }],
      groups: [{ key: 'unclassified', title: 'unclassified', skills: [{
        name: 'gated-skill', description: 'Gated', source: 'project-dsh',
        category: 'unclassified', categorySource: 'unclassified',
        path: '/workspace/.dsh/skills/gated-skill/SKILL.md',
        modelInvocable: false, userInvocable: true, writable: true,
        review: {
          status: approved ? 'approved' : 'skipped',
          reviewedAt: '2026-12-14T00:00:00.000Z',
          ...(approved ? { verdict: 'allow' } : {}),
        },
      }] }],
    })
  })
  vi.stubGlobal('fetch', fetch)
  render(<SkillExplorerPanel t={t} />)
  await screen.findByText('review.status.skipped')
  expect(screen.getByRole('switch')).toHaveProperty('disabled', true)
  fireEvent.click(screen.getByRole('button', { name: 'review.action' }))
  await screen.findByText('review.status.approved')
  await waitFor(() => { expect(screen.getByRole('switch')).toHaveProperty('disabled', false) })
  expect(fetch).toHaveBeenCalledWith('api/lepal-skill-explorer/review-skill', expect.objectContaining({ method: 'POST' }))
})
