/** The assembled Skill Explorer imports ClawPartner candidates through a deterministic external-source fixture. */
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium, type Browser, type Locator } from 'playwright'
import { afterAll, beforeAll, expect, it, onTestFailed } from 'vitest'
import { captureStableAria, compareOrRefreshGolden, launchWebScaffold, watchConsole, webSnapshotMode, type WebScaffold } from './scaffold.ts'
import { connectFreshWorkspace, newEnglishPage, saveFailureShot } from './support.ts'

const EXPECTED = fileURLToPath(new URL('./expected/lepal-skill-explorer/clawpartner.expected.md', import.meta.url))
const SOURCE_ROOT = '/home/test/.pal/workspaces/default/skills'
const candidates = [{
  name: 'alpha-skill', description: 'Alpha workflow with a description long enough to wrap in a constrained panel',
  whenToUse: 'For alpha tasks', source: 'clawpartner', path: `${SOURCE_ROOT}/alpha/SKILL.md`,
  modelInvocable: true, userInvocable: true, writable: false,
}, {
  name: 'beta-skill', description: 'Beta workflow', source: 'clawpartner', path: `${SOURCE_ROOT}/beta/SKILL.md`,
  modelInvocable: true, userInvocable: true, writable: false,
}]

let scaffold: WebScaffold | undefined
let browser: Browser | undefined

beforeAll(async () => {
  scaffold = await launchWebScaffold()
  browser = await chromium.launch()
}, 120_000)

afterAll(async () => {
  await browser?.close()
  await scaffold?.close()
})

/** Verify equal step columns and matching outer space at both ends. */
async function expectBalancedSteps(steps: Locator): Promise<void> {
  const result = await steps.evaluate((element) => {
    const items = [...element.querySelectorAll(':scope > li')]
    const first = items[0]?.querySelector('button > span')?.getBoundingClientRect()
    const last = items.at(-1)?.querySelector('button > span')?.getBoundingClientRect()
    const bounds = element.getBoundingClientRect()
    if (first === undefined || last === undefined) throw new Error('step markers missing')
    return {
      columns: items.map(item => item.getBoundingClientRect().width),
      left: first.left + first.width / 2 - bounds.left,
      right: bounds.right - (last.left + last.width / 2),
    }
  })
  expect(Math.max(...result.columns) - Math.min(...result.columns)).toBeLessThanOrEqual(1)
  expect(Math.abs(result.left - result.right)).toBeLessThanOrEqual(1)
}

it('lists and imports ClawPartner skills in the assembled panel at desktop and narrow widths', async () => {
  if (scaffold === undefined || browser === undefined) throw new Error('browser scaffold did not initialize')
  const page = await newEnglishPage(browser)
  const tripwire = watchConsole(page)
  onTestFailed(() => saveFailureShot(page, 'lepal-clawpartner-import'))
  let clawStart: unknown
  let clawCommit: unknown
  let createReviewBody: unknown
  let createCommitBody: unknown
  let updateReviewBody: unknown
  let updateCommitBody: unknown
  let reviewedCategories: Record<string, string> = {}
  let importReviewPhase: 'local' | 'ai-skill' | 'ai-reference' | 'done' = 'local'
  const completedImportReview = {
    id: 'review-e2e', status: 'completed', completed: 1, total: 1, filesCompleted: 2, filesTotal: 2, candidates: [{
      name: 'reviewed-skill',
      description: 'A reviewed import',
      files: ['SKILL.md', 'references/guide.md'],
      verdict: 'allow-with-warnings',
      summary: 'One informational finding.',
      findings: [{
        severity: 'info',
        evidence: 'SKILL.md:4',
        finding: 'Example finding',
        impact: 'No material impact.',
        fix: 'Clarify the instruction.',
        source: 'ai',
        rule: 'aiReview',
      }, {
        severity: 'medium',
        evidence: 'references/guide.md',
        finding: 'Local rule example',
        impact: 'Example local impact.',
        fix: 'Example local fix.',
        source: 'local',
        rule: 'secretMaterial',
      }],
      residualRisk: 'Static review only.',
      category: 'data',
      categorySource: 'llm',
    }],
  }
  await page.route('**/api/lepal-skill-explorer/clawpartner/read**', async (route) => {
    const url = new URL(route.request().url())
    const candidate = candidates.find(skill => skill.name === url.searchParams.get('name'))
    await route.fulfill({ json: candidate === undefined
      ? { error: 'ClawPartner skill is no longer current' }
      : {
        name: candidate.name,
        description: candidate.description,
        whenToUse: candidate.whenToUse,
        path: candidate.path,
        content: `# ${candidate.name}\n\nPreview instructions for ${candidate.name}.`,
        files: [
          { path: 'SKILL.md', size: 120 },
          { path: 'references/guide.md', size: 2048 },
        ],
        truncated: false,
      } })
  })
  await page.route('**/api/lepal-skill-explorer/clawpartner/list', async (route) => {
    await route.fulfill({ json: { root: SOURCE_ROOT, skills: candidates } })
  })
  await page.route('**/api/lepal-skill-explorer/clawpartner/review/start', async (route) => {
    clawStart = JSON.parse(route.request().postData() ?? '{}')
    await route.fulfill({ json: {
      id: 'claw-review', status: 'completed', completed: 2, total: 2, candidates: [
        {
          name: 'alpha-skill', description: candidates[0]!.description, files: ['SKILL.md'],
          verdict: 'allow', summary: 'No material findings.', findings: [], residualRisk: '',
          category: 'data', categorySource: 'llm',
        },
        {
          name: 'beta-skill', description: candidates[1]!.description, files: ['SKILL.md'],
          verdict: 'allow-with-warnings', summary: 'One informational finding.', findings: [{
            severity: 'info', evidence: 'SKILL.md:2', finding: 'Advisory finding',
            impact: 'No material impact.', fix: 'Clarify the instruction.',
          }], residualRisk: 'Static review only.', category: 'other', categorySource: 'other',
        },
      ],
    } })
  })
  await page.route('**/api/lepal-skill-explorer/create/generate/start', async (route) => {
    await route.fulfill({ json: {
      id: 'create-e2e', status: 'completed', stage: 'completed',
      draft: {
        name: 'responsive-skill',
        description: 'Responsive wizard check',
        content: '# Responsive skill\n\n## Workflow\n\n1. Confirm the responsive layout.\n',
        category: 'other',
        categorySource: 'other',
      },
    } })
  })
  await page.route('**/api/lepal-skill-explorer/create/review/start', async (route) => {
    createReviewBody = JSON.parse(route.request().postData() ?? '{}')
    await route.fulfill({ json: {
      id: 'create-review-e2e', status: 'completed', completed: 1, total: 1,
      candidates: [{
        name: 'responsive-skill', description: 'Responsive wizard check', files: ['SKILL.md'],
        verdict: 'allow', summary: 'No material findings.', findings: [], residualRisk: '',
        category: 'other', categorySource: 'other',
      }],
    } })
  })
  await page.route('**/api/lepal-skill-explorer/update/review/start', async (route) => {
    updateReviewBody = JSON.parse(route.request().postData() ?? '{}')
    await route.fulfill({ json: {
      id: 'update-review-e2e', status: 'completed', completed: 1, total: 1,
      candidates: [{
        name: 'editable-skill', description: 'Editable skill', files: ['SKILL.md'],
        verdict: 'allow', summary: 'No material findings.', findings: [], residualRisk: '',
        category: 'data', categorySource: 'llm',
      }],
    } })
  })
  await page.route('**/api/lepal-skill-explorer/update/review/commit', async (route) => {
    const body = JSON.parse(route.request().postData() ?? '{}') as { path?: string }
    updateCommitBody = body
    await route.fulfill({ json: { ok: true, path: body.path ?? '', approved: true } })
  })
  await page.route('**/api/lepal-skill-explorer/import/review/start', async (route) => {
    await route.fulfill({ json: {
      id: 'review-e2e', status: 'running', completed: 0, total: 1, candidates: [],
      filesCompleted: 0, filesTotal: 2,
      activity: { file: 'templates/icon.svg', kind: 'local' },
    } })
  })
  await page.route('**/api/lepal-skill-explorer/import/review/status**', async (route) => {
    if (importReviewPhase === 'done') {
      await route.fulfill({ json: completedImportReview })
      return
    }
    let activity: { file: string; kind: 'local' | 'ai' }
    if (importReviewPhase === 'local') activity = { file: 'templates/icon.svg', kind: 'local' }
    else if (importReviewPhase === 'ai-skill') activity = { file: 'SKILL.md', kind: 'ai' }
    else activity = { file: 'references/guide.md', kind: 'ai' }
    const filesCompleted = importReviewPhase === 'ai-reference' ? 1 : 0
    await route.fulfill({ json: {
      id: 'review-e2e', status: 'running', completed: 0, total: 1, candidates: [],
      filesCompleted, filesTotal: 2,
      activity,
    } })
  })
  await page.route('**/api/lepal-skill-explorer/import/review/commit', async (route) => {
    const body = JSON.parse(route.request().postData() ?? '{}') as {
      id: string
      root: string
      cwd: string
      categories?: Record<string, string>
    }
    if (body.id === 'claw-review') {
      clawCommit = body
      await route.fulfill({ json: {
        ok: true, imported: 2, skipped: 0,
        outcomes: [{ name: 'alpha-skill', status: 'imported' }, { name: 'beta-skill', status: 'imported' }],
      } })
      return
    }
    if (body.id === 'create-review-e2e') {
      createCommitBody = body
      await route.fulfill({ json: {
        ok: true, imported: 1, skipped: 0, outcomes: [{ name: 'responsive-skill', status: 'imported' }],
      } })
      return
    }
    reviewedCategories = body.categories ?? {}
    await route.fulfill({ json: {
      ok: true, imported: 1, skipped: 0, outcomes: [{ name: 'reviewed-skill', status: 'imported' }],
    } })
  })

  await page.goto(scaffold.authenticatedUrl)
  await connectFreshWorkspace(page, scaffold.workspaceCwd)
  await page.getByRole('button', { name: 'Skills', exact: true }).click()
  const panel = page.locator('[data-dsh-plugin="lepal-skill-explorer"]')
  await panel.getByRole('button', { name: 'ClawPartner import', exact: true }).click()
  await panel.getByRole('button', { name: 'Preview alpha-skill', exact: true }).waitFor()
  await panel.getByRole('button', { name: 'Preview alpha-skill', exact: true }).click()
  await panel.getByText('Preview instructions for alpha-skill.').waitFor()
  expect(await panel.getByLabel('Select alpha-skill').isChecked()).toBe(true)
  await compareOrRefreshGolden(EXPECTED, await captureStableAria(page, '[data-dsh-plugin="lepal-skill-explorer"]', scaffold.workspaceCwd), webSnapshotMode())

  await panel.getByRole('button', { name: 'Continue', exact: true }).click()
  await panel.getByRole('radio', { name: 'Workspace skill library', exact: true }).click()
  await panel.getByRole('combobox', { name: 'Workspace', exact: true }).waitFor()
  if (webSnapshotMode() === 'refresh') {
    const directory = fileURLToPath(new URL('../../../.artifacts/screenshots/lepal-clawpartner', import.meta.url))
    for (const [width, colorScheme] of [[1440, 'light'], [390, 'dark']] as const) {
      await page.setViewportSize({ width, height: 900 })
      await page.emulateMedia({ colorScheme })
      await expect.poll(() => page.evaluate(() => document.body.hasAttribute('data-ds-dark-theme'))).toBe(colorScheme === 'dark')
      await page.screenshot({ path: join(directory, `clawpartner-destination-${width}-${colorScheme}.png`), animations: 'disabled' })
    }
  }
  await panel.getByRole('button', { name: 'Continue', exact: true }).click()
  await panel.getByText('AI review passed. The skill will be enabled after import.', { exact: true }).waitFor()
  await panel.getByLabel('Purpose category beta-skill', { exact: true }).selectOption('automation')
  for (const [width, colorScheme] of [[1440, 'light'], [390, 'dark']] as const) {
    await page.setViewportSize({ width, height: 900 })
    await page.emulateMedia({ colorScheme })
    await expect.poll(() => page.evaluate(() => document.body.hasAttribute('data-ds-dark-theme'))).toBe(colorScheme === 'dark')
    await expect.poll(() => panel.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true)
    if (webSnapshotMode() === 'refresh') {
      const directory = fileURLToPath(new URL('../../../.artifacts/screenshots/lepal-clawpartner', import.meta.url))
      await page.screenshot({ path: join(directory, `clawpartner-review-${width}-${colorScheme}.png`), animations: 'disabled' })
    }
  }
  await panel.getByRole('button', { name: 'Import', exact: true }).click()
  await panel.getByText('2 imported, 0 skipped', { exact: true }).waitFor()
  await panel.getByRole('button', { name: 'Back', exact: true }).waitFor()
  for (const [width, colorScheme] of [[1440, 'light'], [390, 'dark']] as const) {
    await page.setViewportSize({ width, height: 900 })
    await page.emulateMedia({ colorScheme })
    await expect.poll(() => page.evaluate(() => document.body.hasAttribute('data-ds-dark-theme'))).toBe(colorScheme === 'dark')
    await expect.poll(() => panel.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true)
    if (webSnapshotMode() === 'refresh') {
      const directory = fileURLToPath(new URL('../../../.artifacts/screenshots/lepal-clawpartner', import.meta.url))
      await page.screenshot({ path: join(directory, `import-result-${width}-${colorScheme}.png`), animations: 'disabled' })
    }
  }
  await panel.getByRole('button', { name: 'Back to skill list', exact: true }).click()
  await panel.getByRole('button', { name: 'Dismiss result', exact: true }).waitFor()
  if (webSnapshotMode() === 'refresh') {
    const directory = fileURLToPath(new URL('../../../.artifacts/screenshots/lepal-clawpartner', import.meta.url))
    await page.screenshot({ path: join(directory, 'import-notice-390-dark.png'), animations: 'disabled' })
  }
  const workspaceCwd = join(scaffold.workspaceCwd, 'workspace')
  expect(clawStart).toMatchObject({
    selections: [
      { name: 'alpha-skill', path: candidates[0]!.path },
      { name: 'beta-skill', path: candidates[1]!.path },
    ],
  })
  expect(clawCommit).toMatchObject({
    id: 'claw-review',
    root: 'project',
    cwd: workspaceCwd,
    categories: { 'alpha-skill': 'data', 'beta-skill': 'automation' },
  })

  const created = await scaffold.hostFetch('/api/lepal-skill-explorer/create', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ root: 'project', cwd: workspaceCwd, name: 'editable-skill', description: 'Editable skill', content: '# Editable\n' }),
  })
  if (created.status !== 200) throw new Error(`create failed: ${created.status} ${await created.text()}`)
  expect(created.status).toBe(200)
  const createdBody = await created.json() as { path: string }
  const reviewsDirectory = join(scaffold.workspaceCwd, '.dsh-home', 'skill-explorer')
  await mkdir(reviewsDirectory, { recursive: true })
  await writeFile(join(reviewsDirectory, 'reviews.json'), JSON.stringify({
    version: 1,
    reviews: {
      [createdBody.path]: {
        status: 'skipped',
        digest: '0'.repeat(64),
        reviewedAt: '2026-12-14T00:00:00.000Z',
        message: 'review skipped during import',
      },
    },
  }))
  await panel.getByRole('button', { name: 'Refresh', exact: true }).click()
  const editableRow = panel.locator('[data-dsh-part="skill-row"]').filter({ hasText: 'editable-skill' })
  await editableRow.waitFor()
  for (const name of ['Edit']) {
    const button = editableRow.getByRole('button', { name, exact: true })
    await button.waitFor()
    expect(await button.isEnabled()).toBe(true)
  }
  await editableRow.getByRole('button', { name: 'More actions', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Export', exact: true }).waitFor()
  await page.getByRole('menuitem', { name: 'Category', exact: true }).waitFor()
  await page.getByRole('menuitem', { name: 'Delete', exact: true }).waitFor()
  if (webSnapshotMode() === 'refresh') {
    const directory = fileURLToPath(new URL('../../../.artifacts/screenshots/lepal-clawpartner', import.meta.url))
    await page.screenshot({ path: join(directory, 'card-more-390-dark.png'), animations: 'disabled' })
  }
  await page.keyboard.press('Escape')
  await editableRow.getByRole('button', { name: 'Edit', exact: true }).click()
  const editForm = panel.locator('form:visible')
  const editDescription = editForm.locator('textarea').first()
  await editDescription.waitFor()
  expect(await editDescription.inputValue()).toBe('Editable skill')
  await expectBalancedSteps(editForm.locator('ol[aria-label="Edit skill steps"]'))
  await editForm.getByRole('button', { name: 'Continue', exact: true }).click()
  await editForm.locator('textarea').first().waitFor()
  await editForm.getByRole('button', { name: 'Continue', exact: true }).click()
  await editForm.getByLabel('Purpose category editable-skill', { exact: true }).waitFor()
  if (webSnapshotMode() === 'refresh') {
    const directory = fileURLToPath(new URL('../../../.artifacts/screenshots/lepal-clawpartner', import.meta.url))
    await page.screenshot({ path: join(directory, 'edit-review-390-dark.png'), animations: 'disabled' })
  }
  await editForm.getByRole('button', { name: 'Save', exact: true }).click()
  await expect.poll(() => updateReviewBody).toMatchObject({ name: 'editable-skill', description: 'Editable skill' })
  await expect.poll(() => updateCommitBody).toMatchObject({ id: 'update-review-e2e', name: 'editable-skill' })
  await panel.getByText('Skill saved and enabled', { exact: true }).waitFor()
  await panel.getByRole('button', { name: 'Back to skill list', exact: true }).click()
  await editableRow.waitFor()
  await editableRow.getByText('Editable skill', { exact: true }).waitFor()
  expect(await editableRow.getByText(createdBody.path, { exact: true }).count()).toBe(0)
  await editableRow.getByRole('button', { name: 'Details', exact: true }).hover()
  await page.getByText(createdBody.path, { exact: true }).waitFor()
  if (webSnapshotMode() === 'refresh') {
    const directory = fileURLToPath(new URL('../../../.artifacts/screenshots/lepal-clawpartner', import.meta.url))
    await page.screenshot({ path: join(directory, 'skill-details-hover-390-dark.png'), animations: 'disabled' })
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.emulateMedia({ colorScheme: 'light' })
    await expect.poll(() => page.evaluate(() => document.body.hasAttribute('data-ds-dark-theme'))).toBe(false)
    await editableRow.getByRole('button', { name: 'Details', exact: true }).hover()
    await page.screenshot({ path: join(directory, 'skill-details-hover-1440-light.png'), animations: 'disabled' })
  }
  await editableRow.getByRole('button', { name: 'Details', exact: true }).click()
  await editableRow.getByText('Review skipped', { exact: true }).waitFor()
  expect(await editableRow.getByRole('switch').isDisabled()).toBe(true)
  if (webSnapshotMode() === 'refresh') {
    await page.setViewportSize({ width: 390, height: 900 })
    await page.emulateMedia({ colorScheme: 'dark' })
    await expect.poll(() => page.evaluate(() => document.body.hasAttribute('data-ds-dark-theme'))).toBe(true)
    await editableRow.scrollIntoViewIfNeeded()
    const directory = fileURLToPath(new URL('../../../.artifacts/screenshots/lepal-clawpartner', import.meta.url))
    await page.screenshot({ path: join(directory, 'gated-card-390-dark.png'), animations: 'disabled' })
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.emulateMedia({ colorScheme: 'light' })
    await expect.poll(() => page.evaluate(() => document.body.hasAttribute('data-ds-dark-theme'))).toBe(false)
    await editableRow.scrollIntoViewIfNeeded()
  }
  await editableRow.getByText(createdBody.path, { exact: true }).waitFor()
  if (webSnapshotMode() === 'refresh') {
    const directory = fileURLToPath(new URL('../../../.artifacts/screenshots/lepal-clawpartner', import.meta.url))
    await page.screenshot({ path: join(directory, 'category-editor-1440-light.png'), animations: 'disabled' })
  }
  await editableRow.getByRole('button', { name: 'More actions', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Category', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Data analysis', exact: true }).click()
  await expect.poll(() => panel.locator('[data-category="data"]').getAttribute('data-count')).toBe('1')
  expect(await panel.locator('button[data-category]').evaluateAll(buttons => buttons.map(button => button.getAttribute('data-category'))))
    .toEqual(['all', 'data'])
  await editableRow.getByRole('button', { name: 'Details', exact: true }).click()
  await editableRow.getByText(createdBody.path, { exact: true }).waitFor()
  expect(await editableRow.getByText('Data analysis', { exact: true }).count()).toBe(0)
  await editableRow.getByRole('button', { name: 'Hide details', exact: true }).click()
  await panel.locator('[data-dsh-part="skill-list"]').evaluate((element) => { element.scrollTop = 0 })
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 900 })
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme })
      await expect.poll(() => page.evaluate(() => document.body.hasAttribute('data-ds-dark-theme'))).toBe(colorScheme === 'dark')
      await expect.poll(() => panel.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true)
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
      if (webSnapshotMode() === 'refresh') {
        const directory = fileURLToPath(new URL('../../../.artifacts/screenshots/lepal-clawpartner', import.meta.url))
        await mkdir(directory, { recursive: true })
        await page.screenshot({ path: join(directory, `skills-${width}-${colorScheme}.png`), animations: 'disabled' })
      }
    }
  }
  await panel.getByRole('button', { name: 'ClawPartner import', exact: true }).click()
  await panel.getByRole('button', { name: 'Preview alpha-skill', exact: true }).waitFor()
  for (const [width, colorScheme] of [[1440, 'light'], [390, 'dark']] as const) {
    await page.setViewportSize({ width, height: 900 })
    await page.emulateMedia({ colorScheme })
    await expect.poll(() => page.evaluate(() => document.body.hasAttribute('data-ds-dark-theme'))).toBe(colorScheme === 'dark')
    await expect.poll(() => panel.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true)
    if (webSnapshotMode() === 'refresh') {
      const directory = fileURLToPath(new URL('../../../.artifacts/screenshots/lepal-clawpartner', import.meta.url))
      await mkdir(directory, { recursive: true })
      await page.screenshot({ path: join(directory, `clawpartner-${width}-${colorScheme}.png`), animations: 'disabled' })
    }
  }
  await panel.getByRole('button', { name: 'Back to skills', exact: true }).click()
  await panel.getByRole('button', { name: 'Create skill', exact: true }).click()
  await panel.getByLabel('What should this skill accomplish?', { exact: true })
    .fill('Draft a responsive skill for this workflow.')
  await panel.getByRole('button', { name: 'Use skill-creator', exact: true }).click()
  await expect.poll(() => panel.getByLabel('Name', { exact: true }).inputValue()).toBe('responsive-skill')
  await expect.poll(() => panel.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true)
  if (webSnapshotMode() === 'refresh') {
    const directory = fileURLToPath(new URL('../../../.artifacts/screenshots/lepal-clawpartner', import.meta.url))
    await page.screenshot({ path: join(directory, 'create-390-dark.png'), animations: 'disabled' })
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.emulateMedia({ colorScheme: 'light' })
    await expect.poll(() => page.evaluate(() => document.body.hasAttribute('data-ds-dark-theme'))).toBe(false)
    await page.screenshot({ path: join(directory, 'create-1440-light.png'), animations: 'disabled' })
    await page.setViewportSize({ width: 390, height: 900 })
    await page.emulateMedia({ colorScheme: 'dark' })
    await expect.poll(() => page.evaluate(() => document.body.hasAttribute('data-ds-dark-theme'))).toBe(true)
  }
  await panel.getByRole('button', { name: 'Continue', exact: true }).click()
  await panel.getByRole('button', { name: 'Continue', exact: true }).click()
  await panel.getByLabel('Purpose category responsive-skill', { exact: true }).waitFor()
  await expectBalancedSteps(panel.locator('form:visible').locator('ol[aria-label="Create skill steps"]'))
  if (webSnapshotMode() === 'refresh') {
    const directory = fileURLToPath(new URL('../../../.artifacts/screenshots/lepal-clawpartner', import.meta.url))
    await page.screenshot({ path: join(directory, 'create-review-390-dark.png'), animations: 'disabled' })
  }
  await panel.getByRole('button', { name: 'Create skill', exact: true }).click()
  await expect.poll(() => createReviewBody).toMatchObject({ name: 'responsive-skill', category: 'other' })
  await expect.poll(() => createCommitBody).toMatchObject({ id: 'create-review-e2e', categories: { 'responsive-skill': 'other' } })
  await panel.getByText('Skill created and enabled', { exact: true }).waitFor()
  await panel.getByRole('button', { name: 'Back to skill list', exact: true }).click()
  await panel.getByRole('button', { name: 'Import local skills', exact: true }).click()
  await expect.poll(() => panel.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true)
  if (webSnapshotMode() === 'refresh') {
    const directory = fileURLToPath(new URL('../../../.artifacts/screenshots/lepal-clawpartner', import.meta.url))
    await page.screenshot({ path: join(directory, 'import-390-dark.png'), animations: 'disabled' })
  }
  await panel.getByLabel('Choose a zip', { exact: true }).setInputFiles({
    name: 'reviewed.zip',
    mimeType: 'application/zip',
    buffer: Buffer.from('zip'),
  })
  await panel.getByRole('button', { name: 'Continue', exact: true }).click()
  await panel.getByRole('button', { name: 'Continue', exact: true }).click()
  const reviewActivity = panel.locator('[data-dsh-part="review-activity"]')
  await reviewActivity.filter({ hasText: 'templates/icon.svg' }).waitFor()
  await panel.getByText('0 of 2 files reviewed', { exact: true }).waitFor()
  if (webSnapshotMode() === 'refresh') {
    const directory = fileURLToPath(new URL('../../../.artifacts/screenshots/lepal-clawpartner', import.meta.url))
    await page.screenshot({ path: join(directory, 'import-progress-local-390-dark.png'), animations: 'disabled' })
  }
  importReviewPhase = 'ai-skill'
  await reviewActivity.filter({ hasText: 'SKILL.md' }).waitFor()
  await panel.getByText('0 of 2 files reviewed', { exact: true }).waitFor()
  if (webSnapshotMode() === 'refresh') {
    const directory = fileURLToPath(new URL('../../../.artifacts/screenshots/lepal-clawpartner', import.meta.url))
    await page.screenshot({ path: join(directory, 'import-progress-ai-390-dark.png'), animations: 'disabled' })
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.emulateMedia({ colorScheme: 'light' })
    await expect.poll(() => page.evaluate(() => document.body.hasAttribute('data-ds-dark-theme'))).toBe(false)
    await page.screenshot({ path: join(directory, 'import-progress-ai-1440-light.png'), animations: 'disabled' })
    await page.setViewportSize({ width: 390, height: 900 })
    await page.emulateMedia({ colorScheme: 'dark' })
    await expect.poll(() => page.evaluate(() => document.body.hasAttribute('data-ds-dark-theme'))).toBe(true)
  }
  importReviewPhase = 'ai-reference'
  await reviewActivity.filter({ hasText: 'references/guide.md' }).waitFor()
  await panel.getByText('1 of 2 files reviewed', { exact: true }).waitFor()
  if (webSnapshotMode() === 'refresh') {
    const directory = fileURLToPath(new URL('../../../.artifacts/screenshots/lepal-clawpartner', import.meta.url))
    await page.screenshot({ path: join(directory, 'import-progress-ai-reference-390-dark.png'), animations: 'disabled' })
  }
  importReviewPhase = 'done'
  await panel.getByText('reviewed-skill', { exact: true }).waitFor()
  expect(await panel.getByLabel('Purpose category reviewed-skill', { exact: true }).inputValue()).toBe('data')
  expect(await panel.getByText('Example finding', { exact: true }).isVisible()).toBe(true)
  expect(await panel.getByText('Local rule example', { exact: true }).isVisible()).toBe(true)
  expect(await panel.getByText('AI semantic review', { exact: true }).isVisible()).toBe(true)
  expect(await panel.getByText('Secret material', { exact: true }).isVisible()).toBe(true)
  for (const [width, colorScheme] of [[1440, 'light'], [390, 'dark']] as const) {
    await page.setViewportSize({ width, height: 900 })
    await page.emulateMedia({ colorScheme })
    await expect.poll(() => page.evaluate(() => document.body.hasAttribute('data-ds-dark-theme'))).toBe(colorScheme === 'dark')
    await expect.poll(() => panel.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true)
    if (webSnapshotMode() === 'refresh') {
      const directory = fileURLToPath(new URL('../../../.artifacts/screenshots/lepal-clawpartner', import.meta.url))
      await page.screenshot({ path: join(directory, `import-review-${width}-${colorScheme}.png`), animations: 'disabled' })
    }
  }
  await panel.getByText('Local rule example', { exact: true }).scrollIntoViewIfNeeded()
  if (webSnapshotMode() === 'refresh') {
    const directory = fileURLToPath(new URL('../../../.artifacts/screenshots/lepal-clawpartner', import.meta.url))
    await page.screenshot({ path: join(directory, 'import-review-findings-390-dark.png'), animations: 'disabled' })
  }
  await panel.getByLabel('Purpose category reviewed-skill', { exact: true }).selectOption('automation')
  await panel.getByRole('button', { name: 'Import', exact: true }).click()
  await panel.getByText('1 imported, 0 skipped', { exact: true }).waitFor()
  expect(await panel.getByText('Enabled', { exact: true }).isVisible()).toBe(true)
  await panel.getByRole('button', { name: 'Back to skill list', exact: true }).click()
  await panel.getByRole('button', { name: 'Dismiss result', exact: true }).waitFor()
  expect(reviewedCategories).toEqual({ 'reviewed-skill': 'automation' })
  expect(tripwire.pageErrors).toEqual([])
  await page.close()
})
