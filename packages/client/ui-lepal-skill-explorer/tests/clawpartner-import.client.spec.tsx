// @vitest-environment jsdom
/** ClawPartner candidates load on demand and retain destination-specific import feedback. */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { ClawPartnerImportTab } from '../src/client/ClawPartnerImportTab.tsx'
import { en, type SkillExplorerKey } from '../src/client/locales.ts'

const t = (key: SkillExplorerKey): string => en[key]
const workspace = { id: 'ws', title: 'Workspace', path: '/workspace', projectRoot: '/workspace' }
const candidate = {
  name: 'alpha-skill', description: 'Alpha', whenToUse: 'For alpha tasks', source: 'clawpartner',
  path: '/home/user/.pal/workspaces/default/skills/alpha/SKILL.md', rank: 0,
  category: 'unclassified', categorySource: 'unclassified',
  modelInvocable: true, userInvocable: true, writable: false,
}
const source = { root: '/home/user/.pal/workspaces/default/skills', skills: [candidate] }
const reviewed = {
  name: candidate.name,
  description: candidate.description,
  files: ['SKILL.md'],
  verdict: 'allow',
  summary: 'No material findings.',
  findings: [],
  residualRisk: '',
  category: 'data',
  categorySource: 'llm',
}

function renderTab(active = true, onWorkspace = vi.fn(), onSaved = vi.fn()) {
  return render(<ClawPartnerImportTab t={t} active={active} cwd={workspace.path} workspaces={[workspace]}
    userRoot="/home/user/.lepal/skills" onWorkspace={onWorkspace} onSaved={onSaved} onCancel={() => {}} />)
}

function requestBody(init: RequestInit | undefined): unknown {
  if (typeof init?.body !== 'string') throw new Error('expected a JSON request body')
  const body: unknown = JSON.parse(init.body)
  return body
}

afterEach(() => { cleanup(); vi.unstubAllGlobals() })

it('loads only while active, reviews the selected batch, and imports the reviewed source', async () => {
  let release!: (response: Response) => void
  const first = new Promise<Response>((resolve) => { release = resolve })
  const fetch = vi.fn((input: string, _init?: RequestInit) => {
    if (input.includes('/clawpartner/list')) return Promise.resolve(Response.json(source))
    if (input.includes('/clawpartner/review/start')) return Promise.resolve(Response.json({
      id: 'claw-review', status: 'completed', completed: 1, total: 1, candidates: [reviewed],
    }))
    if (input.includes('/import/review/commit')) return first
    return Promise.resolve(Response.json({ ok: true }))
  })
  vi.stubGlobal('fetch', fetch)

  const view = renderTab(false)
  expect(fetch).not.toHaveBeenCalled()
  view.rerender(<ClawPartnerImportTab t={t} active cwd={workspace.path} workspaces={[workspace]}
    userRoot="/home/user/.lepal/skills" onWorkspace={() => {}} onSaved={() => {}} onCancel={() => {}} />)
  await screen.findByText('alpha-skill')
  expect(screen.getByText(/Only skills installed in ClawPartnerDesktop appear here/)).toBeTruthy()

  fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
  fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
  await screen.findByText('AI review passed. The skill will be enabled after import.')
  expect(screen.getByLabelText('Purpose category alpha-skill')).toHaveProperty('value', 'data')
  fireEvent.click(screen.getByRole('button', { name: 'Import' }))
  expect(screen.getByRole('button', { name: 'Importing…' })).toHaveProperty('disabled', true)
  await act(async () => { release(Response.json({ imported: 1, skipped: 0, outcomes: [{ name: candidate.name, status: 'imported' }] })); await first })
  await screen.findByText('1 imported, 0 skipped')
  expect(screen.getByText('Enabled')).toBeTruthy()
  expect(requestBody(fetch.mock.calls[1]?.[1])).toMatchObject({
    selections: [{ name: candidate.name, path: candidate.path }],
  })
  expect(requestBody(fetch.mock.calls[2]?.[1])).toMatchObject({
    id: 'claw-review', root: 'user', cwd: workspace.path, categories: { [candidate.name]: 'data' },
  })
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
  await screen.findByText('source unavailable')
  expect(screen.getByRole('alert').textContent).toContain('source unavailable')
  fireEvent.click(screen.getByRole('button', { name: 'Refresh' }))
  await screen.findByText(`No importable skills found in ${source.root}.`)
})

it('previews a candidate without changing its selection', async () => {
  const fetch = vi.fn(async (input: string) => input.includes('/clawpartner/read')
    ? Response.json({
      name: candidate.name, description: candidate.description, whenToUse: candidate.whenToUse,
      path: candidate.path, content: '# Alpha\n\nPreview body', files: [
        { path: 'SKILL.md', size: 128 },
        { path: 'references/guide.md', size: 2048 },
      ], truncated: false,
    })
    : Response.json(source))
  vi.stubGlobal('fetch', fetch)
  renderTab()
  await screen.findByText('alpha-skill')
  expect(screen.getByLabelText('Select alpha-skill')).toHaveProperty('checked', true)
  fireEvent.click(screen.getByRole('button', { name: 'Preview alpha-skill' }))
  await screen.findByText(/Preview body/)
  expect(screen.getByText('references/guide.md')).toBeTruthy()
  expect(screen.getByLabelText('Select alpha-skill')).toHaveProperty('checked', true)
  expect(fetch).toHaveBeenCalledWith(expect.stringContaining('/clawpartner/read?name=alpha-skill'), expect.anything())
})

it('keeps a preview failure in place and retries it', async () => {
  let reads = 0
  vi.stubGlobal('fetch', vi.fn(async (input: string) => {
    if (!input.includes('/clawpartner/read')) return Response.json(source)
    reads += 1
    return reads === 1
      ? Response.json({ error: 'preview unavailable' }, { status: 400 })
      : Response.json({
        name: candidate.name, description: candidate.description, path: candidate.path,
        content: '# Alpha', files: [{ path: 'SKILL.md', size: 64 }], truncated: true,
      })
  }))
  renderTab()
  await screen.findByRole('button', { name: 'Preview alpha-skill' })
  fireEvent.click(screen.getByRole('button', { name: 'Preview alpha-skill' }))
  await screen.findByText('preview unavailable')
  fireEvent.click(screen.getByRole('button', { name: 'Retry preview' }))
  await screen.findByText('Only the first 200 files are shown.')
  expect(reads).toBe(2)
})

it('reports import failures and selects a project destination before review', async () => {
  const onWorkspace = vi.fn()
  vi.stubGlobal('fetch', vi.fn((input: string) => {
    if (input.includes('/clawpartner/list')) return Promise.resolve(Response.json(source))
    if (input.includes('/clawpartner/review/start')) return Promise.resolve(Response.json({
      id: 'claw-review', status: 'completed', completed: 1, total: 1, candidates: [reviewed],
    }))
    return Promise.resolve(Response.json({ error: 'target unavailable' }, { status: 400 }))
  }))
  renderTab(true, onWorkspace)
  await screen.findByText('alpha-skill')
  fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
  fireEvent.click(screen.getByRole('radio', { name: 'Workspace skill library' }))
  fireEvent.change(screen.getByLabelText('Workspace'), { target: { value: workspace.path } })
  expect(onWorkspace).toHaveBeenCalledWith(workspace.path)
  fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
  await screen.findByText('AI review passed. The skill will be enabled after import.')
  fireEvent.click(screen.getByRole('button', { name: 'Import' }))
  await screen.findByText('target unavailable')
  expect(requestBody(vi.mocked(fetch).mock.calls[2]?.[1])).toMatchObject({ root: 'project' })
})

it('reviews and imports only the selected subset', async () => {
  const beta = {
    name: 'beta-skill', description: 'Beta', source: 'clawpartner',
    category: 'unclassified', categorySource: 'unclassified',
    path: '/home/user/.pal/workspaces/default/skills/beta/SKILL.md', rank: 0,
    modelInvocable: true, userInvocable: true, writable: false,
  }
  const starts: unknown[] = []
  const fetch = vi.fn(async (input: string, init?: RequestInit) => {
    if (input.includes('/clawpartner/list')) return Response.json({ ...source, skills: [candidate, beta] })
    if (input.includes('/clawpartner/review/start')) {
      starts.push(requestBody(init))
      return Response.json({
        id: 'claw-review', status: 'completed', completed: 1, total: 1, candidates: [reviewed],
      })
    }
    if (input.includes('/import/review/commit')) {
      return Response.json({ imported: 1, skipped: 0, outcomes: [{ name: candidate.name, status: 'imported' }] })
    }
    return Response.json({ ok: true })
  })
  vi.stubGlobal('fetch', fetch)
  renderTab()
  await screen.findByText('alpha-skill')
  await screen.findByText('beta-skill')
  expect(screen.getByLabelText('Select alpha-skill')).toHaveProperty('checked', true)
  expect(screen.getByLabelText('Select beta-skill')).toHaveProperty('checked', true)

  fireEvent.click(screen.getByRole('button', { name: 'Clear selection' }))
  expect(screen.getByRole('button', { name: 'Continue' })).toHaveProperty('disabled', true)
  fireEvent.click(screen.getByRole('button', { name: 'Select all' }))
  fireEvent.click(screen.getByLabelText('Select beta-skill'))
  expect(screen.getByText('1 selected')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
  fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
  await screen.findByText('AI review passed. The skill will be enabled after import.')
  fireEvent.click(screen.getByRole('button', { name: 'Import' }))
  await screen.findByText('1 imported, 0 skipped')
  expect(starts).toEqual([{ selections: [{ name: candidate.name, path: candidate.path }] }])
})

it('imports a manually skipped ClawPartner batch as unapproved', async () => {
  const fetch = vi.fn(async (input: string, _init?: RequestInit) => {
    if (input.includes('/clawpartner/list')) return Response.json(source)
    if (input.includes('/clawpartner/review/start') || input.includes('/import/review/status')) {
      return Response.json({ id: 'claw-skip', status: 'running', completed: 0, total: 1, candidates: [] })
    }
    if (input.includes('/import/review/cancel')) return Response.json({ ok: true })
    if (input.includes('/clawpartner/skip')) return Response.json({
      imported: 1, skipped: 0, outcomes: [{ name: candidate.name, status: 'imported' }],
    })
    return Response.json({ ok: true })
  })
  vi.stubGlobal('fetch', fetch)
  renderTab()
  await screen.findByText('alpha-skill')
  fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
  fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Skip review and import' }))
  fireEvent.click(screen.getByRole('button', { name: 'Confirm import without review' }))
  await screen.findByText('1 imported, 0 skipped')
  expect(screen.getByText('Kept disabled')).toBeTruthy()
  expect(screen.getByText(en['result.gate.disabled'], { exact: false })).toBeTruthy()
  expect(fetch).toHaveBeenCalledWith('api/lepal-skill-explorer/clawpartner/skip', expect.objectContaining({ method: 'POST' }))
})
