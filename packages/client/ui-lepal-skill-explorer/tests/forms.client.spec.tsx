// @vitest-environment jsdom
/** Create and import tabs are wired to the mutation routes. */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { ReviewActivityLine, ReviewCandidate } from '../src/client/forms.tsx'
import { SkillExplorerPanel } from '../src/client/panel.tsx'

const t = (key: string): string => key

afterEach(() => { cleanup(); vi.unstubAllGlobals() })

it('opens the guided create form and submits a new skill', async () => {
  const fetch = vi.fn(async (input: string, _init?: RequestInit) => {
    if (input.includes('/list')) return Response.json({ cwd: '/workspace', userRoot: '/home/user/.lepal/skills', workspaces: [{ id: 'ws', title: 'Workspace', path: '/workspace', projectRoot: '/workspace' }], complete: true, groups: [] })
    if (input.includes('/create/review/start')) return Response.json({
      id: 'create-review', status: 'completed', completed: 1, total: 1,
      candidates: [{
        name: 'new-skill', description: 'A new skill', files: ['SKILL.md'],
        verdict: 'allow', summary: 'No findings.', findings: [], residualRisk: '',
        category: 'data', categorySource: 'llm',
      }],
    })
    return Response.json({ ok: true, imported: 1, skipped: 0, outcomes: [{ name: 'new-skill', status: 'imported' }] })
  })
  vi.stubGlobal('fetch', fetch)
  render(<SkillExplorerPanel t={t} />)
  fireEvent.click(await screen.findByRole('button', { name: 'action.create' }))
  fireEvent.click(screen.getByRole('button', { name: 'form.fillManually' }))
  fireEvent.change(screen.getByLabelText('form.name'), { target: { value: 'new-skill' } })
  fireEvent.change(screen.getByLabelText('form.description'), { target: { value: 'A new skill' } })
  fireEvent.change(screen.getByLabelText('form.content'), { target: { value: '# New skill\n' } })
  fireEvent.click(screen.getByRole('button', { name: 'form.next' }))
  fireEvent.click(screen.getByRole('button', { name: 'form.next' }))
  fireEvent.change(await screen.findByLabelText('form.reviewCategory new-skill'), { target: { value: 'automation' } })
  fireEvent.click(screen.getByRole('button', { name: 'action.create' }))
  await waitFor(() => {
    expect(fetch).toHaveBeenCalledWith('api/lepal-skill-explorer/import/review/commit', expect.objectContaining({ method: 'POST' }))
  })
  const init = fetch.mock.calls.find(([input]) => input === 'api/lepal-skill-explorer/import/review/commit')?.[1]
  const body = init?.body
  if (typeof body !== 'string') throw new Error('expected JSON request body')
  expect(JSON.parse(body)).toMatchObject({ id: 'create-review', categories: { 'new-skill': 'automation' } })
})

it('shows zip as the default import mode', async () => {
  vi.stubGlobal('fetch', vi.fn(async (input: string) => input.includes('/list')
    ? Response.json({ cwd: '/workspace', userRoot: '/home/user/.lepal/skills', workspaces: [{ id: 'ws', title: 'Workspace', path: '/workspace', projectRoot: '/workspace' }], complete: true, groups: [] })
    : Response.json({ ok: true, imported: 1, skipped: 0, outcomes: [] })))
  render(<SkillExplorerPanel t={t} />)
  fireEvent.click(await screen.findByRole('button', { name: 'action.importLocal' }))
  expect(screen.getByRole('tab', { name: 'form.mode.zip' }).getAttribute('aria-selected')).toBe('true')
  expect(screen.getByLabelText('form.chooseZip')).toBeTruthy()
})

it('reviews an edited skill and confirms its category before saving', async () => {
  let commitBody: unknown
  const fetch = vi.fn(async (input: string, init?: RequestInit) => {
    if (input.includes('/list')) return Response.json({
      cwd: '/workspace', userRoot: '/home/user/.lepal/skills', complete: true,
      workspaces: [{ id: 'ws', title: 'Workspace', path: '/workspace', projectRoot: '/workspace' }],
      groups: [{ key: 'data', title: 'data', skills: [{
        name: 'editable-skill', description: 'Before', source: 'project-dsh',
        path: '/workspace/.dsh/skills/editable-skill/SKILL.md', category: 'data', categorySource: 'llm',
        modelInvocable: true, userInvocable: true, writable: true,
      }] }],
    })
    if (input.includes('/read')) return Response.json({
      name: 'editable-skill', description: 'Before', path: '/workspace/.dsh/skills/editable-skill/SKILL.md',
      content: '# Before\n', modelInvocable: true, userInvocable: true, writable: true,
    })
    if (input.includes('/update/review/start')) return Response.json({
      id: 'edit-review', status: 'completed', completed: 1, total: 1,
      candidates: [{
        name: 'editable-skill', description: 'After', files: ['SKILL.md', 'scripts/helper.py'],
        verdict: 'allow', summary: 'No findings.', findings: [], residualRisk: '',
        category: 'automation', categorySource: 'llm',
      }],
    })
    if (input.includes('/update/review/commit')) {
      commitBody = JSON.parse(typeof init?.body === 'string' ? init.body : '{}')
      return Response.json({ ok: true, path: '/workspace/.dsh/skills/editable-skill/SKILL.md', approved: true })
    }
    return Response.json({ ok: true })
  })
  vi.stubGlobal('fetch', fetch)
  render(<SkillExplorerPanel t={t} />)
  fireEvent.click(await screen.findByRole('button', { name: 'action.edit' }))
  fireEvent.change(await screen.findByLabelText('form.description'), { target: { value: 'After' } })
  fireEvent.click(screen.getByRole('button', { name: 'form.next' }))
  fireEvent.change(screen.getByLabelText('form.content'), { target: { value: '# After\n' } })
  fireEvent.click(screen.getByRole('button', { name: 'form.next' }))
  await screen.findByLabelText('form.reviewCategory editable-skill')
  fireEvent.click(screen.getByRole('button', { name: 'form.save' }))
  await waitFor(() => { expect(fetch).toHaveBeenCalledWith('api/lepal-skill-explorer/update/review/commit', expect.objectContaining({ method: 'POST' })) })
  await screen.findByText('result.saved.enabled')
  expect(commitBody).toMatchObject({
    id: 'edit-review', name: 'editable-skill', path: '/workspace/.dsh/skills/editable-skill/SKILL.md',
    categories: { 'editable-skill': 'automation' },
  })
})

it('generates and refines a skill-creator draft before creating it', async () => {
  const starts: unknown[] = []
  let createStartBody: unknown
  let createCommitBody: unknown
  let generation = 0
  const fetch = vi.fn(async (input: string, init?: RequestInit) => {
    if (input.includes('/list')) return Response.json({
      cwd: '/workspace', userRoot: '/home/user/.lepal/skills', workspaces: [{ id: 'ws', title: 'Workspace', path: '/workspace', projectRoot: '/workspace' }],
      complete: true, groups: [],
    })
    if (input.includes('/create/generate/start')) {
      generation += 1
      starts.push(JSON.parse(typeof init?.body === 'string' ? init.body : '{}'))
      return Response.json({
        id: `gen-${generation}`, status: 'completed', stage: 'completed',
        draft: generation === 1
          ? {
            name: 'generated-skill', description: 'Generated skill', whenToUse: 'For generated work',
            content: '# Generated\n', category: 'data', categorySource: 'llm',
          }
          : {
            name: 'refined-skill', description: 'Refined skill', content: '# Refined\n',
            category: 'automation', categorySource: 'llm',
          },
      })
    }
    if (input.includes('/create/review/start')) {
      createStartBody = JSON.parse(typeof init?.body === 'string' ? init.body : '{}')
      return Response.json({
        id: 'create-refined-review', status: 'completed', completed: 1, total: 1,
        candidates: [{
          name: 'refined-skill', description: 'Refined skill', files: ['SKILL.md'],
          verdict: 'allow', summary: 'No findings.', findings: [], residualRisk: '',
          category: 'automation', categorySource: 'llm',
        }],
      })
    }
    if (input.includes('/import/review/commit')) {
      createCommitBody = JSON.parse(typeof init?.body === 'string' ? init.body : '{}')
      return Response.json({ ok: true, imported: 1, skipped: 0, outcomes: [{ name: 'refined-skill', status: 'imported' }] })
    }
    return Response.json({ ok: true })
  })
  vi.stubGlobal('fetch', fetch)
  render(<SkillExplorerPanel t={t} />)
  fireEvent.click(await screen.findByRole('button', { name: 'action.create' }))
  fireEvent.change(screen.getByLabelText('form.createPrompt'), { target: { value: 'Summarize interviews' } })
  fireEvent.click(screen.getByRole('button', { name: 'form.useSkillCreator' }))
  await waitFor(() => { expect(screen.getByLabelText('form.name')).toHaveProperty('value', 'generated-skill') })
  fireEvent.change(screen.getByLabelText('form.refineInstruction'), { target: { value: 'Add a priority table' } })
  fireEvent.click(screen.getByRole('button', { name: 'form.refine' }))
  await waitFor(() => { expect(screen.getByLabelText('form.name')).toHaveProperty('value', 'refined-skill') })
  fireEvent.click(screen.getByRole('button', { name: 'form.next' }))
  fireEvent.click(screen.getByRole('button', { name: 'form.next' }))
  await screen.findByLabelText('form.reviewCategory refined-skill')
  fireEvent.click(screen.getByRole('button', { name: 'action.create' }))
  await waitFor(() => { expect(fetch).toHaveBeenCalledWith('api/lepal-skill-explorer/import/review/commit', expect.objectContaining({ method: 'POST' })) })
  expect(starts[0]).toEqual({ prompt: 'Summarize interviews' })
  expect(starts[1]).toMatchObject({
    draft: { name: 'generated-skill', description: 'Generated skill', category: 'data' },
    instruction: 'Add a priority table',
  })
  expect(createStartBody).toMatchObject({ name: 'refined-skill', description: 'Refined skill', content: '# Refined\n' })
  expect(createCommitBody).toMatchObject({ id: 'create-refined-review', categories: { 'refined-skill': 'automation' } })
})

it('restores zip file selection after switching from directory mode', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({
    cwd: '/workspace', userRoot: '/home/user/.lepal/skills', complete: true, groups: [],
    workspaces: [{ id: 'ws', title: 'Workspace', path: '/workspace', projectRoot: '/workspace' }],
  })))
  render(<SkillExplorerPanel t={t} />)
  fireEvent.click(await screen.findByRole('button', { name: 'action.importLocal' }))
  fireEvent.click(screen.getByRole('tab', { name: 'form.mode.directory' }))
  expect(screen.getByLabelText('form.chooseDirectory').hasAttribute('webkitdirectory')).toBe(true)
  fireEvent.click(screen.getByRole('tab', { name: 'form.mode.zip' }))
  const picker = screen.getByLabelText('form.chooseZip')
  expect(picker.hasAttribute('webkitdirectory')).toBe(false)
  expect(picker.hasAttribute('directory')).toBe(false)
  expect(picker.getAttribute('accept')).toBe('.zip,application/zip')
})

it('shows the shared result confirmation after importing', async () => {
  const fetch = vi.fn(async (input: string) => input.includes('/list')
    ? Response.json({
      cwd: '/workspace', userRoot: '/home/user/.lepal/skills', complete: true, groups: [],
      workspaces: [{ id: 'ws', title: 'Workspace', path: '/workspace', projectRoot: '/workspace' }],
    })
    : input.includes('/review/start')
      ? Response.json({
        id: 'review-1', status: 'completed', completed: 1, total: 1, candidates: [{
          name: 'imported-skill', description: 'Imported skill', files: ['SKILL.md'],
          verdict: 'allow', summary: 'No material findings.', findings: [], residualRisk: '',
          category: 'data', categorySource: 'llm',
        }],
      })
      : Response.json({ ok: true, imported: 1, skipped: 0, outcomes: [{ name: 'imported-skill', status: 'imported' }] }))
  vi.stubGlobal('fetch', fetch)
  render(<SkillExplorerPanel t={t} />)
  fireEvent.click(await screen.findByRole('button', { name: 'action.importLocal' }))
  fireEvent.change(screen.getByLabelText('form.chooseZip'), {
    target: { files: [new File(['zip'], 'imported-skill.zip', { type: 'application/zip' })] },
  })
  await waitFor(() => { expect(screen.getByRole('button', { name: 'form.next' })).toHaveProperty('disabled', false) })
  fireEvent.click(screen.getByRole('button', { name: 'form.next' }))
  fireEvent.click(screen.getByRole('button', { name: 'form.next' }))
  await screen.findByText('imported-skill')
  fireEvent.click(screen.getByRole('button', { name: 'form.import' }))
  await screen.findByText('result.imported.counts')
  expect(screen.getByText('result.outcome.enabled')).toBeTruthy()
  expect(screen.getByRole('heading', { name: 'result.title' })).toBeTruthy()
  expect(fetch).toHaveBeenCalledWith('api/lepal-skill-explorer/import/review/commit', expect.objectContaining({ method: 'POST' }))
})

it('shows registered Workspace paths and the project skill directory', async () => {
  vi.stubGlobal('fetch', vi.fn(async (input: string) => input.includes('/list')
    ? Response.json({
      cwd: '/workspace-a', userRoot: '/home/user/.lepal/skills', complete: true, groups: [],
      workspaces: [
        { id: 'a', title: 'Alpha', path: '/workspace-a', projectRoot: '/repo/a' },
        { id: 'b', title: 'Beta', path: '/workspace-b', projectRoot: '/repo/b' },
      ],
    })
    : Response.json({ ok: true })))
  render(<SkillExplorerPanel t={t} />)
  fireEvent.click(await screen.findByRole('button', { name: 'action.create' }))
  fireEvent.click(screen.getByRole('button', { name: 'form.fillManually' }))
  fireEvent.change(screen.getByLabelText('form.name'), { target: { value: 'new-skill' } })
  fireEvent.change(screen.getByLabelText('form.description'), { target: { value: 'A new skill' } })
  fireEvent.click(screen.getByRole('button', { name: 'form.next' }))
  fireEvent.click(screen.getByRole('radio', { name: 'form.root.project' }))
  expect(screen.getByLabelText('form.workspace')).toBeTruthy()
  expect(screen.getByRole('option', { name: 'Alpha — /workspace-a' })).toBeTruthy()
  expect(screen.getByRole('option', { name: 'Beta — /workspace-b' })).toBeTruthy()
  expect(screen.getAllByText('/repo/a/.dsh/skills').length).toBeGreaterThan(0)
})

it('polls a running review and renders its findings', async () => {
  const candidate = {
    name: 'polled-skill', description: 'Polled skill', files: ['SKILL.md'],
    verdict: 'allow-with-warnings', summary: 'One advisory finding.',
    findings: [{
      severity: 'info', evidence: 'SKILL.md:4', finding: 'Finding detail',
      impact: 'Low impact', fix: 'Clarify the instruction', source: 'ai', rule: 'aiReview',
    }],
    residualRisk: 'Static review only.', category: 'data', categorySource: 'llm',
  }
  let polls = 0
  const fetch = vi.fn(async (input: string) => {
    if (input.includes('/list')) return Response.json({
      cwd: '/workspace', userRoot: '/home/user/.lepal/skills', complete: true, groups: [],
      workspaces: [{ id: 'ws', title: 'Workspace', path: '/workspace', projectRoot: '/workspace' }],
    })
    if (input.includes('/review/start')) return Response.json({
      id: 'review-poll', status: 'running', completed: 0, total: 1, candidates: [],
      filesCompleted: 0, filesTotal: 2,
      activity: { file: 'scripts/run.py', kind: 'local' },
    })
    if (input.includes('/review/status')) {
      polls += 1
      if (polls === 1) return Response.json({
        id: 'review-poll', status: 'running', completed: 0, total: 1, candidates: [],
        filesCompleted: 0, filesTotal: 2,
        activity: { file: 'scripts/run.py', kind: 'local' },
      })
    }
    return Response.json({
      id: 'review-poll', status: 'completed', completed: 1, total: 1, candidates: [candidate],
    })
  })
  vi.stubGlobal('fetch', fetch)
  render(<SkillExplorerPanel t={t} />)
  fireEvent.click(await screen.findByRole('button', { name: 'action.importLocal' }))
  fireEvent.change(screen.getByLabelText('form.chooseZip'), {
    target: { files: [new File(['zip'], 'polled.zip', { type: 'application/zip' })] },
  })
  await waitFor(() => { expect(screen.getByRole('button', { name: 'form.next' })).toHaveProperty('disabled', false) })
  fireEvent.click(screen.getByRole('button', { name: 'form.next' }))
  fireEvent.click(screen.getByRole('button', { name: 'form.next' }))
  await screen.findByText('scripts/run.py')
  expect(screen.getByText('review.activity.local')).toBeTruthy()
  expect(screen.getByText('form.reviewProgress')).toBeTruthy()
  expect(screen.getByText('form.reviewFileProgress')).toBeTruthy()
  await screen.findByText('polled-skill', {}, { timeout: 3_000 })
  expect(screen.getByText('Finding detail')).toBeTruthy()
  expect(screen.getByText('Low impact')).toBeTruthy()
  expect(screen.getByText('Static review only.')).toBeTruthy()
  expect(screen.getByText('review.source.ai')).toBeTruthy()
  expect(screen.getByText('review.rule.aiReview')).toBeTruthy()
})

it('allows importing a blocked review but marks the result unapproved', async () => {
  const fetch = vi.fn(async (input: string) => {
    if (input.includes('/list')) return Response.json({
      cwd: '/workspace', userRoot: '/home/user/.lepal/skills', complete: true, groups: [],
      workspaces: [{ id: 'ws', title: 'Workspace', path: '/workspace', projectRoot: '/workspace' }],
    })
    if (input.includes('/review/commit')) return Response.json({
      ok: true, imported: 1, skipped: 0, outcomes: [{ name: 'blocked-skill', status: 'imported' }],
    })
    return Response.json({
      id: 'review-block', status: 'completed', completed: 1, total: 1, candidates: [{
        name: 'blocked-skill', description: 'Blocked skill', files: ['SKILL.md'],
        verdict: 'block', summary: 'Credential exfiltration found.', findings: [], residualRisk: '',
        category: 'other', categorySource: 'other',
      }],
    })
  })
  vi.stubGlobal('fetch', fetch)
  render(<SkillExplorerPanel t={t} />)
  fireEvent.click(await screen.findByRole('button', { name: 'action.importLocal' }))
  fireEvent.change(screen.getByLabelText('form.chooseZip'), {
    target: { files: [new File(['zip'], 'blocked.zip', { type: 'application/zip' })] },
  })
  await waitFor(() => { expect(screen.getByRole('button', { name: 'form.next' })).toHaveProperty('disabled', false) })
  fireEvent.click(screen.getByRole('button', { name: 'form.next' }))
  fireEvent.click(screen.getByRole('button', { name: 'form.next' }))
  await screen.findByText('blocked-skill')
  expect(screen.getByRole('alert').textContent).toContain('form.reviewCannotEnable')
  const importButton = screen.getByRole('button', { name: 'form.importUnapproved' })
  expect(importButton).toHaveProperty('disabled', false)
  fireEvent.click(importButton)
  await screen.findByText('result.imported.counts')
  expect(screen.getByText('result.outcome.disabled')).toBeTruthy()
})

it('imports through the explicit review skip and shows the unapproved notice', async () => {
  const fetch = vi.fn(async (input: string) => {
    if (input.includes('/list')) return Response.json({
      cwd: '/workspace', userRoot: '/home/user/.lepal/skills', complete: true, groups: [],
      workspaces: [{ id: 'ws', title: 'Workspace', path: '/workspace', projectRoot: '/workspace' }],
    })
    if (input.includes('/review/start') || input.includes('/review/status')) return Response.json({
      id: 'review-skip', status: 'running', completed: 0, total: 1, candidates: [],
    })
    if (input.includes('/review/cancel')) return Response.json({ ok: true })
    if (input.includes('/review/skip')) return Response.json({
      ok: true, imported: 1, skipped: 0, outcomes: [{ name: 'skipped-skill', status: 'imported' }],
    })
    return Response.json({ ok: true })
  })
  vi.stubGlobal('fetch', fetch)
  render(<SkillExplorerPanel t={t} />)
  fireEvent.click(await screen.findByRole('button', { name: 'action.importLocal' }))
  fireEvent.change(screen.getByLabelText('form.chooseZip'), {
    target: { files: [new File(['zip'], 'skipped.zip', { type: 'application/zip' })] },
  })
  await waitFor(() => { expect(screen.getByRole('button', { name: 'form.next' })).toHaveProperty('disabled', false) })
  fireEvent.click(screen.getByRole('button', { name: 'form.next' }))
  fireEvent.click(screen.getByRole('button', { name: 'form.next' }))
  fireEvent.click(await screen.findByRole('button', { name: 'form.reviewSkip' }))
  fireEvent.click(screen.getByRole('button', { name: 'form.reviewSkipConfirm' }))
  await screen.findByText('result.imported.counts')
  expect(screen.getByText('result.outcome.disabled')).toBeTruthy()
  expect(fetch).toHaveBeenCalledWith('api/lepal-skill-explorer/import/review/skip', expect.objectContaining({ method: 'POST' }))
})

it('shows a review failure through the shared result notice and retries it', async () => {
  let starts = 0
  const fetch = vi.fn(async (input: string) => {
    if (input.includes('/list')) return Response.json({
      cwd: '/workspace', userRoot: '/home/user/.lepal/skills', complete: true, groups: [],
      workspaces: [{ id: 'ws', title: 'Workspace', path: '/workspace', projectRoot: '/workspace' }],
    })
    if (input.includes('/review/start')) {
      starts += 1
      if (starts === 1) return Response.json({ error: 'reviewer unavailable' }, { status: 400 })
      return Response.json({
        id: 'review-retry', status: 'completed', completed: 1, total: 1,
        candidates: [{
          name: 'retried-skill', description: 'Retried skill', files: ['SKILL.md'],
          verdict: 'allow', summary: 'No findings.', findings: [], residualRisk: '',
          category: 'data', categorySource: 'llm',
        }],
      })
    }
    return Response.json({ ok: true })
  })
  vi.stubGlobal('fetch', fetch)
  render(<SkillExplorerPanel t={t} />)
  fireEvent.click(await screen.findByRole('button', { name: 'action.importLocal' }))
  fireEvent.change(screen.getByLabelText('form.chooseZip'), {
    target: { files: [new File(['zip'], 'retried.zip', { type: 'application/zip' })] },
  })
  await waitFor(() => { expect(screen.getByRole('button', { name: 'form.next' })).toHaveProperty('disabled', false) })
  fireEvent.click(screen.getByRole('button', { name: 'form.next' }))
  fireEvent.click(screen.getByRole('button', { name: 'form.next' }))
  await screen.findByText('reviewer unavailable')
  expect(screen.getByRole('alert').textContent).toContain('review.status.error')
  fireEvent.click(screen.getByRole('button', { name: 'form.reviewRetry' }))
  await screen.findByText('form.reviewApproved')
  expect(starts).toBe(2)
})

it('limits the reviewed file list shown for a large bundle', () => {
  const files = Array.from({ length: 205 }, (_, index) => `file-${index}.txt`)
  render(<ReviewCandidate t={t} candidate={{
    name: 'large-skill', description: 'Large bundle', files, verdict: 'allow',
    summary: 'No findings.', residualRisk: '', category: 'data', categorySource: 'llm',
    findings: [{
      severity: 'medium', evidence: 'SKILL.md', finding: 'Local issue',
      impact: 'Local impact', fix: 'Local fix', source: 'local', rule: 'dynamicExecution',
    }, {
      severity: 'low', evidence: 'scripts/run.py', finding: 'AI issue',
      impact: 'AI impact', fix: 'AI fix', source: 'ai', rule: 'aiReview',
    }],
  }} categories={['data']} selected="data" disabled={false} onCategory={vi.fn()} />)
  expect(screen.getAllByText(/^file-\d+\.txt$/u)).toHaveLength(200)
  expect(screen.getByText('form.reviewFilesTruncated')).toBeTruthy()
  expect(screen.getByText('review.source.local')).toBeTruthy()
  expect(screen.getByText('review.source.ai')).toBeTruthy()
  expect(screen.getByText('review.rule.dynamicExecution')).toBeTruthy()
  expect(screen.getByText('review.rule.aiReview')).toBeTruthy()
})

it('shows the current AI review file and check type', () => {
  const { rerender } = render(<ReviewActivityLine t={t} activity={{
    file: 'SKILL.md', kind: 'ai',
  }} />)
  expect(screen.getByText('SKILL.md')).toBeTruthy()
  expect(screen.getByText('review.activity.ai')).toBeTruthy()
  rerender(<ReviewActivityLine t={t} activity={undefined} />)
  expect(screen.queryByText('SKILL.md')).toBeNull()
})
