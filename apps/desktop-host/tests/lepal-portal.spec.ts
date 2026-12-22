import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, onTestFinished } from 'vitest'
import {
  installPackagedLePalPortalEnvironment,
  parsePackagedLePalPortal,
  readPackagedLePalPortal,
} from '../src/lepal-portal.ts'

const PORTAL = 'https://portal.example.com'
const PORTAL_DEFAULTS = {
  origin: PORTAL,
  authIssuer: PORTAL,
  feedbackUrl: `${PORTAL}/v1/logs`,
  pluginIndexUrls: [`${PORTAL}/private/index.json`, `${PORTAL}/public/index.json`],
}

async function packagedRuntime(manifest: unknown): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'desktop-host-portal-'))
  onTestFinished(async () => { await rm(root, { recursive: true, force: true }) })
  const archive = join(root, 'app.asar')
  const runtime = join(archive, 'dsh')
  await mkdir(runtime, { recursive: true })
  await writeFile(join(archive, 'package.json'), JSON.stringify(manifest))
  return runtime
}

describe('packaged LePal portal defaults', () => {
  it('reads validated service defaults from the packaged application manifest', async () => {
    const runtime = await packagedRuntime({ dshLePalPortal: { ...PORTAL_DEFAULTS, feedbackToken: 'ingest-token' } })
    expect(readPackagedLePalPortal(runtime)).toEqual({ ...PORTAL_DEFAULTS, feedbackToken: 'ingest-token' })
  })

  it('returns nothing for unpackaged runtimes and manifests without LePal defaults', async () => {
    expect(readPackagedLePalPortal(join(tmpdir(), 'unpackaged', 'dsh'))).toBeUndefined()
    const runtime = await packagedRuntime({ name: 'LePal' })
    expect(readPackagedLePalPortal(runtime)).toBeUndefined()
  })

  it.each([
    { dshLePalPortal: { ...PORTAL_DEFAULTS, origin: 'not-a-url' } },
    { dshLePalPortal: { ...PORTAL_DEFAULTS, pluginIndexUrls: [] } },
    { dshLePalPortal: { ...PORTAL_DEFAULTS, pluginIndexUrls: 'https://portal.example.com/private/index.json' } },
    { dshLePalPortal: { ...PORTAL_DEFAULTS, feedbackToken: '' } },
  ])('rejects invalid packaged portal metadata', (manifest) => {
    expect(() => parsePackagedLePalPortal(manifest.dshLePalPortal)).toThrow('dshLePalPortal')
  })

  it('installs internal fallback variables without replacing existing values', async () => {
    const runtime = await packagedRuntime({ dshLePalPortal: { ...PORTAL_DEFAULTS, feedbackToken: 'ingest-token' } })
    const environment: NodeJS.ProcessEnv = {
      LEPAL_PACKAGED_AUTH_SERVER_URL: 'https://existing.example.com',
    }
    installPackagedLePalPortalEnvironment(runtime, environment)
    expect(environment).toEqual({
      LEPAL_PACKAGED_AUTH_SERVER_URL: 'https://existing.example.com',
      LEPAL_PACKAGED_FEEDBACK_SERVER_URL: `${PORTAL}/v1/logs`,
      LEPAL_PACKAGED_FEEDBACK_SERVER_TOKEN: 'ingest-token',
      LEPAL_PACKAGED_PLUGIN_INDEX_URLS: JSON.stringify(PORTAL_DEFAULTS.pluginIndexUrls),
    })
  })

  it('leaves unpackaged environments unchanged', () => {
    const environment: NodeJS.ProcessEnv = { PATH: 'fixture' }
    installPackagedLePalPortalEnvironment(join(tmpdir(), 'unpackaged', 'dsh'), environment)
    expect(environment).toEqual({ PATH: 'fixture' })
  })
})
