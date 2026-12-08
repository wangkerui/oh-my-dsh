import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { readWelcomeCompleted, welcomeStatePath, writeWelcomeCompleted } from '../src/welcome-state.ts'

const roots: string[] = []

afterEach(async () => {
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })))
})

async function directory(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'lepal-welcome-state-'))
  roots.push(root)
  return root
}

describe('welcome completion state', () => {
  it('treats a missing state file as incomplete', async () => {
    const root = await directory()
    expect(await readWelcomeCompleted(welcomeStatePath(root))).toBe(false)
  })

  it('round-trips one completed record', async () => {
    const root = await directory()
    const path = welcomeStatePath(root)
    await writeWelcomeCompleted(path)
    expect(await readWelcomeCompleted(path)).toBe(true)
    expect(JSON.parse(await readFile(path, 'utf8'))).toEqual({ version: 1, completed: true })
  })

  it.each([
    '{}',
    '{"version":2,"completed":true}',
    '{"version":1,"completed":false}',
    'not json',
  ])('treats malformed or incomplete state as not completed: %s', async (contents) => {
    const root = await directory()
    const path = welcomeStatePath(root)
    await writeFile(path, contents)
    expect(await readWelcomeCompleted(path)).toBe(false)
  })

  it('propagates a filesystem failure other than absence or denied access', async () => {
    const root = await directory()
    await expect(readWelcomeCompleted(root)).rejects.toMatchObject({ code: 'EISDIR' })
  })
})
