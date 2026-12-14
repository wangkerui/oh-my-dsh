/** The assembled Skill Explorer imports ClawPartner candidates through a deterministic external-source fixture. */
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium, type Browser } from 'playwright'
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

it('lists and imports ClawPartner skills in the assembled panel at desktop and narrow widths', async () => {
  if (scaffold === undefined || browser === undefined) throw new Error('browser scaffold did not initialize')
  const page = await newEnglishPage(browser)
  const tripwire = watchConsole(page)
  onTestFailed(() => saveFailureShot(page, 'lepal-clawpartner-import'))
  const imported = new Set<string>()
  const requests: { root: string; name: string; path: string; cwd: string }[] = []
  await page.route('**/api/lepal-skill-explorer/clawpartner/list', async (route) => {
    await route.fulfill({ json: { root: SOURCE_ROOT, skills: candidates } })
  })
  await page.route('**/api/lepal-skill-explorer/clawpartner/import', async (route) => {
    const body = JSON.parse(route.request().postData() ?? '{}') as { root: string; name: string; path: string; cwd: string }
    requests.push(body)
    if (body.name === 'beta-skill') {
      await route.fulfill({ status: 400, json: { error: 'target unavailable' } })
      return
    }
    const key = `${body.root}/${body.name}`
    const exists = imported.has(key)
    if (!exists) imported.add(key)
    await route.fulfill({ json: {
      imported: exists ? 0 : 1,
      skipped: exists ? 1 : 0,
      outcomes: [{ name: body.name, status: exists ? 'skipped' : 'imported', ...(exists ? { reason: 'exists' } : {}) }],
    } })
  })

  await page.goto(scaffold.authenticatedUrl)
  await connectFreshWorkspace(page, scaffold.workspaceCwd)
  await page.getByRole('button', { name: 'Skills', exact: true }).click()
  const panel = page.locator('[data-dsh-plugin="lepal-skill-explorer"]')
  await panel.getByRole('tab', { name: 'Import ClawPartner skills', exact: true }).click()
  await panel.getByText('alpha-skill', { exact: true }).waitFor()
  await compareOrRefreshGolden(EXPECTED, await captureStableAria(page, '[data-dsh-plugin="lepal-skill-explorer"]', scaffold.workspaceCwd), webSnapshotMode())

  await panel.getByRole('button', { name: 'Import alpha-skill', exact: true }).click()
  await panel.getByText('Imported', { exact: true }).waitFor()
  await panel.getByRole('combobox', { name: 'Location', exact: true }).selectOption('project')
  await panel.getByRole('combobox', { name: 'Workspace', exact: true }).waitFor()
  await panel.getByRole('button', { name: 'Import alpha-skill', exact: true }).click()
  await panel.getByText('Imported', { exact: true }).waitFor()
  await panel.getByRole('button', { name: 'Import alpha-skill', exact: true }).click()
  await panel.getByText('Already exists; skipped', { exact: true }).waitFor()
  await panel.getByRole('button', { name: 'Import selected (2)', exact: true }).click()
  await panel.getByText('Failed imports: 1. Review the row errors and retry.', { exact: true }).waitFor()
  await panel.getByRole('alert').filter({ hasText: 'target unavailable' }).waitFor()
  const workspaceCwd = join(scaffold.workspaceCwd, 'workspace')
  expect(requests).toEqual([
    { root: 'user', name: 'alpha-skill', path: candidates[0]!.path, cwd: workspaceCwd },
    { root: 'project', name: 'alpha-skill', path: candidates[0]!.path, cwd: workspaceCwd },
    { root: 'project', name: 'alpha-skill', path: candidates[0]!.path, cwd: workspaceCwd },
    { root: 'project', name: 'alpha-skill', path: candidates[0]!.path, cwd: workspaceCwd },
    { root: 'project', name: 'beta-skill', path: candidates[1]!.path, cwd: workspaceCwd },
  ])

  const created = await scaffold.hostFetch('/api/lepal-skill-explorer/create', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ root: 'project', cwd: workspaceCwd, name: 'editable-skill', description: 'Editable skill', content: '# Editable\n' }),
  })
  expect(created.status).toBe(200)
  await panel.getByRole('tab', { name: 'Skills', exact: true }).click()
  await panel.getByRole('button', { name: 'Refresh', exact: true }).click()
  const editableRow = panel.locator('[data-dsh-part="skill-row"]').filter({ hasText: 'editable-skill' })
  await editableRow.waitFor()
  for (const name of ['Export', 'Edit', 'Delete']) {
    const button = editableRow.getByRole('button', { name, exact: true })
    await button.waitFor()
    expect(await button.evaluate(element => Number.parseFloat(getComputedStyle(element).borderTopWidth))).toBeGreaterThan(0)
  }
  await panel.getByRole('tab', { name: 'Import ClawPartner skills', exact: true }).click()
  await panel.getByText('Already exists; skipped', { exact: true }).waitFor()
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 900 })
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme })
      await expect.poll(() => page.evaluate(() => document.body.hasAttribute('data-ds-dark-theme'))).toBe(colorScheme === 'dark')
      await expect.poll(() => panel.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true)
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
      await panel.getByRole('button', { name: 'Import alpha-skill', exact: true }).scrollIntoViewIfNeeded()
      if (webSnapshotMode() === 'refresh') {
        const directory = fileURLToPath(new URL('../../../.artifacts/screenshots/lepal-clawpartner', import.meta.url))
        await mkdir(directory, { recursive: true })
        await page.screenshot({ path: join(directory, `${width}-${colorScheme}.png`), animations: 'disabled' })
      }
    }
  }
  await panel.getByRole('tab', { name: 'Skills', exact: true }).click()
  await editableRow.waitFor()
  for (const [width, colorScheme] of [[1440, 'light'], [390, 'dark']] as const) {
    await page.setViewportSize({ width, height: 900 })
    await page.emulateMedia({ colorScheme })
    await expect.poll(() => page.evaluate(() => document.body.hasAttribute('data-ds-dark-theme'))).toBe(colorScheme === 'dark')
    await expect.poll(() => panel.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true)
    if (webSnapshotMode() === 'refresh') {
      const directory = fileURLToPath(new URL('../../../.artifacts/screenshots/lepal-clawpartner', import.meta.url))
      await mkdir(directory, { recursive: true })
      await page.screenshot({ path: join(directory, `skills-actions-${width}-${colorScheme}.png`), animations: 'disabled' })
    }
  }
  expect(tripwire.pageErrors).toEqual([])
  await page.close()
})
