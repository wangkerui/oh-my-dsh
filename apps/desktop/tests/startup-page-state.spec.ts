import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { readStartupPageSeen, startupPageStatePath, writeStartupPageSeen } from '../src/startup-page-state.ts'

const roots: string[] = []

afterEach(async () => {
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })))
})

async function directory(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'lepal-startup-page-'))
  roots.push(root)
  return root
}

describe('one-time startup page completion', () => {
  it('treats a missing state file as incomplete', async () => {
    const root = await directory()
    expect(await readStartupPageSeen(startupPageStatePath(root))).toBe(false)
  })

  it('round-trips one completed record in the earlier welcome.json format', async () => {
    const root = await directory()
    const path = startupPageStatePath(root)
    await writeStartupPageSeen(path)
    expect(await readStartupPageSeen(path)).toBe(true)
    expect(JSON.parse(await readFile(path, 'utf8'))).toEqual({ version: 1, completed: true })
    expect(path.endsWith('welcome.json')).toBe(true)
  })

  it.each(['{}', '{"version":2,"completed":true}', '{"version":1,"completed":false}', 'not json'])(
    'treats malformed or incomplete state as not completed: %s',
    async (contents) => {
      const root = await directory()
      const path = startupPageStatePath(root)
      await writeFile(path, contents)
      expect(await readStartupPageSeen(path)).toBe(false)
    },
  )

  it('propagates a filesystem failure other than absence or denied access', async () => {
    const root = await directory()
    await expect(readStartupPageSeen(root)).rejects.toMatchObject({ code: 'EISDIR' })
  })
})
