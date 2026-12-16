// @vitest-environment jsdom
/** Shared result feedback renders review, write, and refresh outcomes consistently. */
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import {
  ResultNotice,
  writeResultFromEdit,
  writeResultFromImport,
  writeResultView,
  type WriteResult,
} from '../src/client/feedback.tsx'
import { en, type SkillExplorerKey } from '../src/client/locales.ts'

const t = (key: SkillExplorerKey): string => en[key]

function candidate(name: string, verdict: 'allow' | 'allow-with-warnings' | 'block'): {
  name: string
  description: string
  files: string[]
  verdict: 'allow' | 'allow-with-warnings' | 'block'
  summary: string
  findings: []
  residualRisk: string
  category: string
  categorySource: 'llm'
} {
  return {
    name,
    description: `${name} description`,
    files: ['SKILL.md'],
    verdict,
    summary: 'Review summary.',
    findings: [],
    residualRisk: '',
    category: 'data',
    categorySource: 'llm',
  }
}

afterEach(() => { cleanup() })

it('renders items, an action, and a dismiss control with alert semantics', () => {
  const dismiss = vi.fn()
  const retry = vi.fn()
  render(<ResultNotice tone="warning" title="Title" description="Description"
    items={[{ id: 'alpha', label: 'alpha-skill', detail: 'Enabled' }]}
    action={<button type="button" onClick={retry}>Retry</button>}
    onDismiss={dismiss} dismissLabel="Dismiss result" />)
  expect(screen.getByRole('alert').textContent).toContain('Description')
  expect(screen.getByText('alpha-skill')).toBeTruthy()
  expect(screen.getByText('Enabled')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
  expect(retry).toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Dismiss result' }))
  expect(dismiss).toHaveBeenCalled()
})

it('uses status semantics for successful results without optional parts', () => {
  render(<ResultNotice tone="success" title="Saved" />)
  expect(screen.getByRole('status').textContent).toBe('Saved')
})

it('derives enable states from import outcomes and retained reviews', () => {
  const review = {
    id: 'review', status: 'completed' as const, completed: 2, total: 2,
    candidates: [candidate('allowed-skill', 'allow-with-warnings'), candidate('blocked-skill', 'block')],
  }
  const result = writeResultFromImport('import', {
    imported: 2,
    skipped: 2,
    outcomes: [
      { name: 'allowed-skill', status: 'imported' },
      { name: 'blocked-skill', status: 'imported' },
      { name: 'new-skill', status: 'imported' },
      { name: 'existing-skill', status: 'skipped', reason: 'exists' },
    ],
  }, review)
  expect(result).toEqual({
    action: 'import',
    warnings: true,
    outcomes: [
      { name: 'allowed-skill', state: 'enabled' },
      { name: 'blocked-skill', state: 'disabled' },
      { name: 'new-skill', state: 'disabled' },
      { name: 'existing-skill', state: 'skipped', reason: 'exists' },
    ],
  })
  const skipped = writeResultFromImport('create', {
    imported: 1, skipped: 1, outcomes: [
      { name: 'created-skill', status: 'imported' },
      { name: 'nameless-skill', status: 'skipped' },
    ],
  }, undefined)
  expect(skipped).toEqual({
    action: 'create',
    warnings: false,
    outcomes: [
      { name: 'created-skill', state: 'disabled' },
      { name: 'nameless-skill', state: 'skipped' },
    ],
  })
})

it('derives edited-skill warnings and enable state', () => {
  const review = {
    id: 'edit', status: 'completed' as const, completed: 1, total: 1,
    candidates: [candidate('edited-skill', 'allow-with-warnings')],
  }
  expect(writeResultFromEdit('edited-skill', true, review)).toEqual({
    action: 'edit',
    warnings: true,
    outcomes: [{ name: 'edited-skill', state: 'enabled' }],
  })
  expect(writeResultFromEdit('edited-skill', false, review)).toEqual({
    action: 'edit',
    warnings: false,
    outcomes: [{ name: 'edited-skill', state: 'disabled' }],
  })
  expect(writeResultFromEdit('edited-skill', true, undefined).warnings).toBe(false)
})

it('localizes every import result and skip reason', () => {
  const view = writeResultView(t, {
    action: 'import',
    warnings: true,
    outcomes: [
      { name: 'enabled-skill', state: 'enabled' },
      { name: 'disabled-skill', state: 'disabled' },
      { name: 'existing-skill', state: 'skipped', reason: 'exists' },
      { name: 'bad-name-skill', state: 'skipped', reason: 'invalid-name' },
      { name: 'bad-frontmatter-skill', state: 'skipped', reason: 'invalid-frontmatter' },
      { name: 'other-skill', state: 'skipped', reason: 'custom-reason' },
    ],
  })
  expect(view.tone).toBe('warning')
  expect(view.title).toBe('2 imported, 4 skipped')
  expect(view.description).toContain('1 enabled, 1 kept disabled')
  expect(view.description).toContain(en['result.gate.disabled'])
  expect(view.description).toContain(en['result.gate.withWarnings'])
  expect(view.items.map(item => item.detail)).toEqual([
    'Enabled',
    'Kept disabled',
    'Skipped · Already exists',
    'Skipped · Invalid name',
    'Skipped · Invalid frontmatter',
    'Skipped · custom-reason',
  ])
})

it('reports an import with no written skills and a clean enabled import', () => {
  const empty = writeResultView(t, {
    action: 'import',
    warnings: false,
    outcomes: [{ name: 'existing-skill', state: 'skipped', reason: 'exists' }],
  })
  expect(empty).toMatchObject({
    tone: 'warning',
    title: '0 imported, 1 skipped',
    description: en['result.noneImported'],
  })
  const clean = writeResultView(t, {
    action: 'import',
    warnings: false,
    outcomes: [{ name: 'enabled-skill', state: 'enabled' }],
  })
  expect(clean).toMatchObject({ tone: 'success', title: '1 imported, 0 skipped' })
  expect(clean.description).toBe('1 enabled, 0 kept disabled')
})

it('reports every create and edit enable outcome', () => {
  expect(writeResultView(t, {
    action: 'create', warnings: false, outcomes: [{ name: 'new-skill', state: 'enabled' }],
  })).toMatchObject({ tone: 'success', title: en['result.created.enabled'] })
  expect(writeResultView(t, {
    action: 'create', warnings: true, outcomes: [{ name: 'new-skill', state: 'enabled' }],
  })).toMatchObject({ tone: 'warning', title: en['result.created.enabled'], description: en['result.gate.withWarnings'] })
  expect(writeResultView(t, {
    action: 'create', warnings: false, outcomes: [{ name: 'new-skill', state: 'disabled' }],
  })).toMatchObject({ tone: 'warning', title: en['result.created.disabled'], description: en['result.gate.disabled'] })
  expect(writeResultView(t, {
    action: 'create', warnings: false, outcomes: [{ name: 'new-skill', state: 'skipped' }],
  })).toMatchObject({ tone: 'warning', title: en['result.created.skipped'], description: en['result.skippedHint'] })
  const skippedEdit: WriteResult = {
    action: 'edit', warnings: false, outcomes: [{ name: 'edited-skill', state: 'skipped' }],
  }
  expect(writeResultView(t, skippedEdit)).toMatchObject({ title: en['result.saved.skipped'] })
  expect(writeResultView(t, {
    action: 'edit', warnings: false, outcomes: [{ name: 'edited-skill', state: 'enabled' }],
  })).toMatchObject({ tone: 'success', title: en['result.saved.enabled'] })
  expect(writeResultView(t, {
    action: 'edit', warnings: false, outcomes: [{ name: 'edited-skill', state: 'disabled' }],
  })).toMatchObject({ title: en['result.saved.disabled'] })
})
