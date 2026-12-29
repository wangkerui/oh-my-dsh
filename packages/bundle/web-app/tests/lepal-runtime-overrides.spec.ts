/** Runtime cordis.patch.yml service-address overrides for LePal compositions. */
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { interpolate, type EntryOptions } from '@deepseek-ai/cordis-plugin-loader'
import { composeEntries, loadOverlayPatches } from '@deepseek-ai/dsh-app-boot'
import { resolveLePalServices, type Config as LePalServicesConfig } from '@deepseek-ai/dsh-lepal-services'

afterEach(() => { vi.unstubAllEnvs() })

function composedRows(userPatch: object[]): EntryOptions[] {
  const base = loadOverlayPatches('runtime-overrides', fileURLToPath(new URL('../../base/cordis.patch.yml', import.meta.url)))
  const webApp = loadOverlayPatches('runtime-overrides', fileURLToPath(new URL('../cordis.patch.yml', import.meta.url)))
  const market = loadOverlayPatches(
    'runtime-overrides',
    fileURLToPath(new URL('../../../experimental/plugin-market-bundle/cordis.patch.yml', import.meta.url)),
  )
  return composeEntries([base, webApp, market, userPatch])
}

function evaluate(rows: EntryOptions[], id: string, env: NodeJS.ProcessEnv): unknown {
  const config = rows.find(row => row.id === 'lepal-services')?.config as LePalServicesConfig | undefined
  const services = resolveLePalServices(config, env)
  const row = rows.find(candidate => candidate.id === id)
  expect(row).toBeDefined()
  return interpolate({
    get: (name: string) => name === 'lepalServices' ? services : undefined,
  }, row?.config)
}

describe('LePal runtime service overrides through cordis.patch.yml', () => {
  it('replaces built-in auth, feedback, token, and plugin-index addresses from the lepal-services row', () => {
    const runtime = {
      authServerUrl: 'https://runtime-auth.example.com',
      feedbackServerUrl: 'https://runtime-feedback.example.com/v1/logs',
      feedbackServerToken: 'runtime-token',
      pluginIndexUrls: ['https://runtime-index.example.com/index.json'],
      updateServerUrl: 'https://runtime-updates.example.com',
    }
    const rows = composedRows([{ id: 'lepal-services', config: runtime }])
    expect(rows.find(row => row.id === 'lepal-services')).toMatchObject({
      name: '@deepseek-ai/dsh-lepal-services',
      config: runtime,
    })
    expect(rows.find(row => row.id === 'ui-lepal-auth')?.inject).toContain('lepalServices')
    expect(rows.find(row => row.id === 'session-telemetry-otel')?.inject).toContain('lepalServices')

    const env: NodeJS.ProcessEnv = {
      LEPAL_PACKAGED_AUTH_SERVER_URL: 'https://packaged-auth.example.com',
      LEPAL_PACKAGED_FEEDBACK_SERVER_URL: 'https://packaged.example.com/v1/logs',
      LEPAL_PACKAGED_FEEDBACK_SERVER_TOKEN: 'packaged-token',
      LEPAL_PACKAGED_PLUGIN_INDEX_URLS: '["https://packaged-index.example.com/index.json"]',
      LEPAL_PORTAL_URL: 'https://portal.example.com',
    }
    expect(evaluate(rows, 'ui-lepal-auth', env)).toEqual({ issuer: runtime.authServerUrl })
    expect(evaluate(rows, 'session-telemetry-otel', env)).toMatchObject({
      mode: 'FEEDBACK_ONLY',
      exporter: {
        url: runtime.feedbackServerUrl,
        headers: { authorization: `Bearer ${runtime.feedbackServerToken}` },
      },
    })
    expect(evaluate(rows, 'plugin-market', env)).toEqual({ indexes: runtime.pluginIndexUrls })
  })

  it('keeps omitted fields on packaged defaults and does not send the packaged token to an overridden collector', () => {
    const runtime = { feedbackServerUrl: 'https://other-feedback.example.com/v1/logs' }
    const rows = composedRows([{ id: 'lepal-services', config: runtime }])
    const env: NodeJS.ProcessEnv = {
      LEPAL_PACKAGED_AUTH_SERVER_URL: 'https://packaged-auth.example.com',
      LEPAL_PACKAGED_FEEDBACK_SERVER_URL: 'https://packaged.example.com/v1/logs',
      LEPAL_PACKAGED_FEEDBACK_SERVER_TOKEN: 'packaged-token',
      LEPAL_PACKAGED_PLUGIN_INDEX_URLS: '["https://packaged-index.example.com/index.json"]',
    }
    expect(evaluate(rows, 'ui-lepal-auth', env)).toEqual({ issuer: 'https://packaged-auth.example.com' })
    expect(evaluate(rows, 'session-telemetry-otel', env)).toMatchObject({
      mode: 'FEEDBACK_ONLY',
      exporter: {
        url: runtime.feedbackServerUrl,
        headers: {},
      },
    })
    expect(evaluate(rows, 'plugin-market', env)).toEqual({
      indexes: ['https://packaged-index.example.com/index.json'],
    })
  })
})
