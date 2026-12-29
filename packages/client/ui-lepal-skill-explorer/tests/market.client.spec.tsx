// @vitest-environment jsdom
/** Marketplace UI gates on login, subscribes, installs through import review, and shares approved skills. */
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { SkillExplorerPanel } from '../src/client/panel.tsx'

const t = (key: string): string => key

const publisher = { sub: 'user-1', username: 'lin.xiao', displayName: 'Lin Xiao' }

function marketSkill(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    name: 'weekly-report',
    title: 'Weekly report',
    description: 'Build a weekly report',
    createdAt: '2026-12-27T08:00:00.000Z',
    updatedAt: '2026-12-27T08:01:00.000Z',
    createdBy: publisher,
    latestVersion: '1.1.0',
    latestChangelog: 'Added a template',
    latestPublisher: publisher,
    versionCount: 2,
    fileCount: 2,
    archiveSize: 456,
    subscriberCount: 1,
    downloadCount: 2,
    subscribed: false,
    ...overrides,
  }
}

function detail(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    ...marketSkill(overrides),
    versions: [{
      version: '1.1.0',
      changelog: 'Added a template',
      createdAt: '2026-12-27T08:01:00.000Z',
      createdBy: publisher,
      size: 456,
      sha256: 'a'.repeat(64),
      fileCount: 2,
      downloadCount: 2,
    }],
  }
}

function signedInState(): Record<string, unknown> {
  return {
    ok: true,
    signedIn: true,
    issuer: 'http://portal.example.test',
    user: { id: 'user-1', username: 'lin.xiao', displayName: 'Lin Xiao' },
  }
}

function localList(skills: readonly Record<string, unknown>[] = []): Record<string, unknown> {
  return {
    cwd: '/workspace',
    userRoot: '/home/user/.lepal/skills',
    complete: true,
    workspaces: [{ id: 'ws', title: 'Workspace', path: '/workspace', projectRoot: '/workspace' }],
    groups: [{ key: 'unclassified', title: 'unclassified', skills }],
  }
}

function localSkill(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    name: 'project-helper',
    description: 'Project helper',
    source: 'project-dsh',
    path: '/workspace/.dsh/skills/project-helper/SKILL.md',
    category: 'unclassified',
    categorySource: 'unclassified',
    modelInvocable: true,
    userInvocable: true,
    writable: true,
    ...overrides,
  }
}

afterEach(() => { cleanup(); vi.unstubAllGlobals() })

it('requires login before loading the marketplace', async () => {
  const fetch = vi.fn(async (input: string) => {
    if (input === '/lepal-auth/api/state') {
      return Response.json({ ok: true, signedIn: false, issuer: 'http://portal.example.test' })
    }
    if (input.includes('/lepal-skill-explorer/list')) return Response.json(localList())
    throw new Error(`unexpected ${input}`)
  })
  vi.stubGlobal('fetch', fetch)
  render(<SkillExplorerPanel t={t} />)
  await screen.findByText('list.empty')
  fireEvent.click(screen.getByRole('button', { name: 'action.market' }))
  await screen.findByText('market.signIn.title')
  expect(screen.getByText('market.signIn.description')).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'market.signIn.button' })).toBeNull()
  await screen.findByRole('button', { name: 'market.signIn.retry' })
  expect(fetch.mock.calls.some(([input]) => input.includes('/market/catalog'))).toBe(false)
})

it('lists marketplace skills, toggles a subscription, and installs through the shared import review', async () => {
  const calls: Array<{ input: string; init?: RequestInit | undefined }> = []
  const fetch = vi.fn(async (input: string, init?: RequestInit) => {
    calls.push({ input, init })
    if (input === '/lepal-auth/api/state') return Response.json(signedInState())
    if (input.includes('/market/catalog')) {
      return Response.json({
        items: [marketSkill()],
        stats: { skillCount: 1, totalVersions: 2, totalSubscriptions: 1, totalDownloads: 2, mySubscriptions: 0 },
        generatedAt: '2026-12-27T08:02:00.000Z',
      })
    }
    if (input.includes('/market/detail')) return Response.json(detail())
    if (input.includes('/market/subscribe')) {
      return Response.json({ ok: true, subscribed: true, subscriberCount: 2, downloadCount: 2 })
    }
    if (input.includes('/market/download')) {
      return new Response(new Uint8Array([80, 75, 3, 4]), {
        status: 200,
        headers: { 'content-type': 'application/zip' },
      })
    }
    if (input.includes('/import/review/start')) {
      return Response.json({
        id: 'install-review', status: 'completed', completed: 1, total: 1,
        candidates: [{
          name: 'weekly-report', description: 'Build a weekly report', files: ['SKILL.md'],
          verdict: 'allow', summary: 'No findings.', findings: [], residualRisk: '',
          category: 'data', categorySource: 'llm',
        }],
      })
    }
    if (input.includes('/import/review/commit')) {
      return Response.json({ ok: true, imported: 1, skipped: 0, outcomes: [{ name: 'weekly-report', status: 'imported' }] })
    }
    if (input.includes('/lepal-skill-explorer/list')) return Response.json(localList())
    throw new Error(`unexpected ${input}`)
  })
  vi.stubGlobal('fetch', fetch)
  render(<SkillExplorerPanel t={t} />)
  await screen.findByText('list.empty')
  fireEvent.click(screen.getByRole('button', { name: 'action.market' }))
  await waitFor(() => { expect(screen.getAllByText('Weekly report').length).toBeGreaterThan(0) })
  const card = screen.getAllByText('Weekly report').map(element => element.closest('article')).find(element => element !== null)
  if (card === null) throw new Error('market card missing')
  if (card === undefined) throw new Error('market card missing')
  expect(screen.queryByText('Lin Xiao')).toBeNull()

  fireEvent.click(within(card).getByRole('button', { name: 'market.subscribe' }))
  await waitFor(() => {
    expect(calls.some(call => call.input.includes('/market/subscribe'))).toBe(true)
  })
  const subscribeCall = calls.find(call => call.input.includes('/market/subscribe'))
  const subscribeBody = subscribeCall?.init?.body
  if (typeof subscribeBody !== 'string') throw new Error('expected subscribe JSON body')
  expect(JSON.parse(subscribeBody)).toEqual({ name: 'weekly-report', subscribed: true })
  await waitFor(() => { expect(within(card).getByRole('button', { name: 'market.unsubscribe' })).toBeTruthy() })

  fireEvent.click(screen.getByRole('button', { name: 'market.backToList' }))
  await screen.findByRole('button', { name: 'action.create' })
  fireEvent.click(screen.getByRole('button', { name: 'action.market' }))
  await waitFor(() => { expect(screen.getAllByText('Weekly report').length).toBeGreaterThan(0) })
  const reopenedCard = screen.getAllByText('Weekly report').map(element => element.closest('article')).find(element => element !== null)
  if (reopenedCard === null || reopenedCard === undefined) throw new Error('market card missing after return')

  fireEvent.click(within(reopenedCard).getByRole('button', { name: 'market.install' }))
  await screen.findByText('market.installTitle')
  await waitFor(() => { expect(screen.getByText('weekly-report@1.1.0')).toBeTruthy() })
  fireEvent.click(screen.getByRole('button', { name: 'form.next' }))
  await screen.findByLabelText('form.reviewCategory weekly-report')
  expect(calls.some(call => call.input.includes('/market/download'))).toBe(true)
  expect(calls.some(call => call.input.includes('/import/review/start'))).toBe(true)
  fireEvent.click(screen.getByRole('button', { name: 'market.install.install' }))
  await screen.findByRole('heading', { name: 'result.title' })
  expect(calls.some(call => call.input.includes('/import/review/commit'))).toBe(true)
  fireEvent.click(screen.getByRole('button', { name: 'result.backToList' }))
  await waitFor(() => { expect(screen.getByRole('button', { name: 'action.create' })).toBeTruthy() })
})

it('offers sharing only for reviewed approved locals and publishes through the share route', async () => {
  let shareBody: Record<string, unknown> | undefined
  const fetch = vi.fn(async (input: string, init?: RequestInit) => {
    if (input === '/lepal-auth/api/state') return Response.json(signedInState())
    if (input.includes('/market/share')) {
      if (typeof init?.body !== 'string') throw new Error('expected share JSON body')
      shareBody = JSON.parse(init.body) as Record<string, unknown>
      return Response.json({ ok: true, created: true, skill: detail({ name: 'project-helper', title: 'Project helper' }) })
    }
    if (input.includes('/lepal-skill-explorer/list')) {
      return Response.json(localList([
        localSkill({
          review: { status: 'approved', verdict: 'allow', reviewedAt: '2026-12-27T08:00:00.000Z' },
        }),
        localSkill({
          name: 'pending-skill',
          description: 'Pending review',
          path: '/workspace/.dsh/skills/pending-skill/SKILL.md',
          review: { status: 'pending', reviewedAt: '2026-12-27T08:00:00.000Z' },
        }),
      ]))
    }
    throw new Error(`unexpected ${input}`)
  })
  vi.stubGlobal('fetch', fetch)
  render(<SkillExplorerPanel t={t} />)
  const ready = (await screen.findByText('project-helper')).closest('article')
  const pending = screen.getByText('pending-skill').closest('article')
  if (ready === null || pending === null) throw new Error('skill cards missing')
  const pendingShare = within(pending).getByRole('button', { name: 'action.share' }) as HTMLButtonElement
  expect(pendingShare.disabled).toBe(true)
  const readyShare = within(ready).getByRole('button', { name: 'action.share' }) as HTMLButtonElement
  expect(readyShare.disabled).toBe(false)

  fireEvent.click(readyShare)
  await screen.findByText('market.share.title')
  fireEvent.change(screen.getByLabelText('market.share.version'), { target: { value: '1.2.0' } })
  fireEvent.change(screen.getByLabelText('market.share.displayTitle'), { target: { value: 'Project helper' } })
  fireEvent.change(screen.getByLabelText('market.share.changelog'), { target: { value: 'Improved guidance' } })
  fireEvent.click(screen.getByRole('button', { name: 'market.share.submit' }))
  await screen.findByText('market.share.success')
  expect(shareBody).toMatchObject({
    name: 'project-helper',
    path: '/workspace/.dsh/skills/project-helper/SKILL.md',
    version: '1.2.0',
    title: 'Project helper',
    changelog: 'Improved guidance',
  })
})
