/** Runtime cordis.patch.yml service-address overrides for LePal compositions. */
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { interpolate, type EntryOptions } from '@deepseek-ai/cordis-plugin-loader'
import { composeEntries, loadOverlayPatches } from '@deepseek-ai/dsh-app-boot'
import { createLaunchEnvironmentSnapshot, type LaunchEnvironmentSnapshot } from '@deepseek-ai/dsh-launch-environment'
import LePalServicesProvider, { type Config as LePalServicesConfig } from '@deepseek-ai/dsh-lepal-services'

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

function evaluate(
  rows: EntryOptions[],
  id: string,
  env: NodeJS.ProcessEnv,
  launchEnvironment?: LaunchEnvironmentSnapshot,
): unknown {
  const config = rows.find(row => row.id === 'lepal-services')?.config as LePalServicesConfig | undefined
  const services = LePalServicesProvider.resolve(config, env)
  const row = rows.find(candidate => candidate.id === id)
  expect(row).toBeDefined()
  return interpolate({
    get: (name: string) => {
      if (name === 'lepalServices') return services
      if (name === 'launchEnvironment') return launchEnvironment
      return undefined
    },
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

    const env: Record<string, string> = {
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

  it('resolves WeKnora settings through the launch environment snapshot', () => {
    const rows = composedRows([])
    const env: Record<string, string> = {
      WEKNORA_BASE_URL: 'https://kb.example.com',
      WEKNORA_API_KEY: 'sk-weknora',
      WEKNORA_TENANT_ID: 'tenant-1',
      WEKNORA_KNOWLEDGE_BASE_IDS: 'kb-1, kb-2',
      WEKNORA_AGENT_ID: 'agent-1',
    }
    const launchEnvironment = createLaunchEnvironmentSnapshot([{ source: 'process', values: env }])
    expect(evaluate(rows, 'weknora', env, launchEnvironment)).toEqual({
      baseUrl: 'https://kb.example.com',
      apiKey: 'sk-weknora',
      tenantId: 'tenant-1',
      knowledgeBaseIds: ['kb-1', 'kb-2'],
      agentId: 'agent-1',
    })
    expect(evaluate(rows, 'weknora', env, createLaunchEnvironmentSnapshot([{ source: 'process', values: {} }])))
      .toEqual({
        baseUrl: 'http://localhost:8080/api/v1',
        apiKey: undefined,
        tenantId: undefined,
        knowledgeBaseIds: [],
        agentId: undefined,
      })
  })
})
