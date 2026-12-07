// @vitest-environment jsdom
/** ClawPartner candidates load on demand and retain destination-specific import feedback. */
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { ClawPartnerImportTab } from '../src/client/ClawPartnerImportTab.tsx'
import { en, type SkillExplorerKey } from '../src/client/locales.ts'

const t = (key: SkillExplorerKey): string => en[key]
const workspace = { id: 'ws', title: 'Workspace', path: '/workspace', projectRoot: '/workspace' }
const candidate = {
  name: 'alpha-skill', description: 'Alpha', whenToUse: 'For alpha tasks', source: 'clawpartner',
  path: '/home/user/.pal/workspaces/default/skills/alpha/SKILL.md', rank: 0,
  modelInvocable: true, userInvocable: true, writable: false,
}
const source = { root: '/home/user/.pal/workspaces/default/skills', skills: [candidate] }

function renderTab(active = true, onWorkspace = vi.fn()) {
  return render(<ClawPartnerImportTab t={t} active={active} cwd={workspace.path} workspaces={[workspace]}
    userRoot="/home/user/.lepal/skills" onWorkspace={onWorkspace} />)
}

function requestBody(init: RequestInit | undefined): unknown {
  if (typeof init?.body !== 'string') throw new Error('expected a JSON request body')
  const body: unknown = JSON.parse(init.body)
  return body
}

afterEach(() => { cleanup(); vi.unstubAllGlobals() })

it('loads only while active and disables duplicate submissions through all import outcomes', async () => {
  let release!: (response: Response) => void
  const first = new Promise<Response>((resolve) => { release = resolve })
  const reports = [
    first,
    Promise.resolve(Response.json({ imported: 0, skipped: 1, outcomes: [{ name: candidate.name, status: 'skipped', reason: 'exists' }] })),
    Promise.resolve(Response.json({ imported: 0, skipped: 1, outcomes: [{ name: candidate.name, status: 'skipped', reason: 'invalid-frontmatter' }] })),
  ]
  let imports = 0
  const fetch = vi.fn((input: string, _init?: RequestInit) => input.includes('/clawpartner/list')
    ? Promise.resolve(Response.json(source))
    : reports[imports++]!)
  vi.stubGlobal('fetch', fetch)

  const view = renderTab(false)
  expect(fetch).not.toHaveBeenCalled()
  view.rerender(<ClawPartnerImportTab t={t} active cwd={workspace.path} workspaces={[workspace]}
    userRoot="/home/user/.lepal/skills" onWorkspace={() => {}} />)
  await screen.findByText('alpha-skill')
  expect(screen.getByText(/Only skills installed in ClawPartnerDesktop appear here/)).toBeTruthy()
  expect(screen.getByText(/For alpha tasks/)).toBeTruthy()

  const importButton = () => screen.getByRole('button', { name: 'Import alpha-skill' })
  fireEvent.click(importButton())
  expect(importButton()).toHaveProperty('disabled', true)
  expect(screen.getByLabelText('Location')).toHaveProperty('disabled', true)
  await act(async () => { release(Response.json({ imported: 1, skipped: 0, outcomes: [{ name: candidate.name, status: 'imported' }] })); await first })
  await screen.findByText('Imported')
  expect(fetch).toHaveBeenCalledWith('api/lepal-skill-explorer/clawpartner/import', expect.objectContaining({ method: 'POST' }))
  expect(requestBody(fetch.mock.calls[1]?.[1])).toMatchObject({
    root: 'user', name: candidate.name, path: candidate.path, cwd: workspace.path,
  })

  fireEvent.click(importButton())
  await screen.findByText('Already exists; skipped')
  fireEvent.click(importButton())
  await screen.findByText('Skipped')
  expect(imports).toBe(3)
})

it('keeps a load failure visible and retries into the empty state', async () => {
  let lists = 0
  vi.stubGlobal('fetch', vi.fn(() => {
    lists += 1
    return Promise.resolve(lists === 1
      ? Response.json({ error: 'source unavailable' }, { status: 400 })
      : Response.json({ root: source.root, skills: [] }))
  }))
  renderTab()
  await screen.findByRole('alert')
  expect(screen.getByRole('alert').textContent).toBe('source unavailable')
  fireEvent.click(screen.getByRole('button', { name: 'Refresh' }))
  await screen.findByText(`No importable skills found in ${source.root}.`)
})

it('reports import failures and selects a project destination', async () => {
  const onWorkspace = vi.fn()
  vi.stubGlobal('fetch', vi.fn((input: string) => Promise.resolve(input.includes('/clawpartner/list')
    ? Response.json(source)
    : Response.json({ error: 'target unavailable' }, { status: 400 }))))
  renderTab(true, onWorkspace)
  await screen.findByText('alpha-skill')
  fireEvent.change(screen.getByLabelText('Location'), { target: { value: 'project' } })
  fireEvent.change(screen.getByLabelText('Workspace'), { target: { value: workspace.path } })
  expect(onWorkspace).toHaveBeenCalledWith(workspace.path)
  fireEvent.click(screen.getByRole('button', { name: 'Import alpha-skill' }))
  await waitFor(() => { expect(screen.getByRole('alert').textContent).toBe('target unavailable') })
  expect(requestBody(vi.mocked(fetch).mock.calls[1]?.[1])).toMatchObject({ root: 'project' })
})

it('imports a selected subset and preserves each result when a later batch item fails', async () => {
  const beta = {
    name: 'beta-skill', description: 'Beta', source: 'clawpartner',
    path: '/home/user/.pal/workspaces/default/skills/beta/SKILL.md', rank: 0,
    modelInvocable: true, userInvocable: true, writable: false,
  }
  let release!: (response: Response) => void
  const first = new Promise<Response>((resolve) => { release = resolve })
  const names: string[] = []
  const fetch = vi.fn(async (input: string, init?: RequestInit) => {
    if (input.includes('/clawpartner/list')) return Response.json({ ...source, skills: [candidate, beta] })
    const body = requestBody(init) as { name: string }
    names.push(body.name)
    if (names.length === 1) return first
    if (body.name === candidate.name) {
      return Response.json({ imported: 0, skipped: 1, outcomes: [{ name: candidate.name, status: 'skipped', reason: 'exists' }] })
    }
    return Response.json({ error: 'beta failed' }, { status: 400 })
  })
  vi.stubGlobal('fetch', fetch)
  renderTab()
  await screen.findByText('alpha-skill')
  await screen.findByText('beta-skill')
  expect(screen.getByLabelText('Select alpha-skill')).toHaveProperty('checked', true)
  expect(screen.getByLabelText('Select beta-skill')).toHaveProperty('checked', true)

  fireEvent.click(screen.getByRole('button', { name: 'Clear selection' }))
  expect(screen.getByRole('button', { name: 'Import selected (0)' })).toHaveProperty('disabled', true)
  fireEvent.click(screen.getByRole('button', { name: 'Select all' }))
  fireEvent.click(screen.getByLabelText('Select beta-skill'))
  expect(screen.getByText('1 selected')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Import selected (1)' }))
  expect(screen.getByRole('button', { name: 'Importing…' })).toHaveProperty('disabled', true)
  expect(screen.getByLabelText('Select alpha-skill')).toHaveProperty('disabled', true)
  await act(async () => {
    release(Response.json({ imported: 1, skipped: 0, outcomes: [{ name: candidate.name, status: 'imported' }] }))
    await first
  })
  await screen.findByText('Imported')
  expect(names).toEqual([candidate.name])

  fireEvent.click(screen.getByRole('button', { name: 'Select all' }))
  fireEvent.click(screen.getByRole('button', { name: 'Import selected (2)' }))
  await screen.findByText('Failed imports: 1. Review the row errors and retry.')
  await screen.findByText('Already exists; skipped')
  await screen.findByText('beta failed')
  expect(names).toEqual([candidate.name, candidate.name, beta.name])
})
