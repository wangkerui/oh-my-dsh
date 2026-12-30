import { Context } from '@deepseek-ai/cordis'
import { describe, expect, it, onTestFinished } from 'vitest'
import LePalServicesProvider from '../src/index.ts'

const PORTAL = 'https://portal.example.com'

describe('LePal runtime service defaults', () => {
  it('publishes the resolved addresses as the lepalServices service', async () => {
    const ctx = new Context()
    onTestFinished(() => ctx.fiber.dispose())
    await ctx.plugin(LePalServicesProvider, {
      authServerUrl: 'https://runtime-auth.example.com',
      pluginIndexUrls: ['https://runtime-index.example.com/index.json'],
    })
    expect(ctx.lepalServices).toMatchObject({
      authServerUrl: 'https://runtime-auth.example.com',
      pluginIndexUrls: ['https://runtime-index.example.com/index.json'],
    })
  })

  it('uses local-development defaults without configuration', () => {
    expect(LePalServicesProvider.resolve({}, {})).toEqual({
      authServerUrl: 'http://127.0.0.1:8080',
      feedbackServerUrl: undefined,
      feedbackServerToken: undefined,
      pluginIndexUrls: [],
    })
  })

  it('derives auth, feedback, and both indexes from LEPAL_PORTAL_URL', () => {
    expect(LePalServicesProvider.resolve({}, { LEPAL_PORTAL_URL: `${PORTAL}/` })).toEqual({
      authServerUrl: PORTAL,
      feedbackServerUrl: `${PORTAL}/v1/logs`,
      feedbackServerToken: undefined,
      pluginIndexUrls: [`${PORTAL}/private/index.json`, `${PORTAL}/public/index.json`],
    })
  })

  it('ignores removed per-service environment variables in favor of packaged and portal defaults', () => {
    const env = {
      LEPAL_AUTH_SERVER_URL: 'https://auth.example.com',
      LEPAL_FEEDBACK_SERVER_URL: 'https://env-feedback.example.com/v1/logs',
      LEPAL_FEEDBACK_SERVER_TOKEN: 'env-token',
      LEPAL_PLUGIN_INDEX_URLS: '["https://env-index.example.com/index.json"]',
    }
    expect(LePalServicesProvider.resolve({}, env)).toEqual({
      authServerUrl: 'http://127.0.0.1:8080',
      feedbackServerUrl: undefined,
      feedbackServerToken: undefined,
      pluginIndexUrls: [],
    })
    expect(LePalServicesProvider.resolve({}, {
      ...env,
      LEPAL_PORTAL_URL: PORTAL,
      LEPAL_PACKAGED_AUTH_SERVER_URL: 'https://packaged-auth.example.com',
      LEPAL_PACKAGED_FEEDBACK_SERVER_URL: 'https://packaged.example.com/v1/logs',
      LEPAL_PACKAGED_FEEDBACK_SERVER_TOKEN: 'packaged-token',
      LEPAL_PACKAGED_PLUGIN_INDEX_URLS: '["https://packaged-index.example.com/index.json"]',
    })).toEqual({
      authServerUrl: 'https://packaged-auth.example.com',
      feedbackServerUrl: 'https://packaged.example.com/v1/logs',
      feedbackServerToken: 'packaged-token',
      pluginIndexUrls: ['https://packaged-index.example.com/index.json'],
    })
  })

  it('uses packaged defaults until the feedback URL is overridden', () => {
    const packaged = {
      LEPAL_PACKAGED_AUTH_SERVER_URL: 'https://packaged-auth.example.com',
      LEPAL_PACKAGED_FEEDBACK_SERVER_URL: 'https://packaged.example.com/v1/logs',
      LEPAL_PACKAGED_FEEDBACK_SERVER_TOKEN: 'packaged-token',
      LEPAL_PACKAGED_PLUGIN_INDEX_URLS: '["https://packaged-index.example.com/index.json"]',
      LEPAL_PORTAL_URL: PORTAL,
    }
    expect(LePalServicesProvider.resolve({}, packaged)).toEqual({
      authServerUrl: 'https://packaged-auth.example.com',
      feedbackServerUrl: 'https://packaged.example.com/v1/logs',
      feedbackServerToken: 'packaged-token',
      pluginIndexUrls: ['https://packaged-index.example.com/index.json'],
    })
    expect(LePalServicesProvider.resolve({ feedbackServerUrl: 'https://feedback.example.com/v1/logs' }, packaged)).toEqual({
      authServerUrl: 'https://packaged-auth.example.com',
      feedbackServerUrl: 'https://feedback.example.com/v1/logs',
      feedbackServerToken: undefined,
      pluginIndexUrls: ['https://packaged-index.example.com/index.json'],
    })
  })

  it('lets cordis.patch.yml fields override packaged and portal-derived values', () => {
    expect(LePalServicesProvider.resolve({
      authServerUrl: ' https://runtime-auth.example.com ',
      feedbackServerUrl: 'https://runtime-feedback.example.com/v1/logs',
      feedbackServerToken: ' runtime-token ',
      pluginIndexUrls: ['https://runtime-index.example.com/index.json'],
    }, {
      LEPAL_PORTAL_URL: PORTAL,
      LEPAL_PACKAGED_AUTH_SERVER_URL: 'https://packaged-auth.example.com',
      LEPAL_PACKAGED_FEEDBACK_SERVER_URL: 'https://packaged.example.com/v1/logs',
      LEPAL_PACKAGED_FEEDBACK_SERVER_TOKEN: 'packaged-token',
      LEPAL_PACKAGED_PLUGIN_INDEX_URLS: '["https://packaged-index.example.com/index.json"]',
    })).toEqual({
      authServerUrl: 'https://runtime-auth.example.com',
      feedbackServerUrl: 'https://runtime-feedback.example.com/v1/logs',
      feedbackServerToken: 'runtime-token',
      pluginIndexUrls: ['https://runtime-index.example.com/index.json'],
    })
  })

  it('keeps omitted runtime fields on their fallback and allows an explicit empty index list', () => {
    expect(LePalServicesProvider.resolve({ pluginIndexUrls: [] }, {
      LEPAL_PORTAL_URL: PORTAL,
      LEPAL_PACKAGED_AUTH_SERVER_URL: 'https://packaged-auth.example.com',
    })).toEqual({
      authServerUrl: 'https://packaged-auth.example.com',
      feedbackServerUrl: `${PORTAL}/v1/logs`,
      feedbackServerToken: undefined,
      pluginIndexUrls: [],
    })
  })

  it('rejects a malformed plugin index JSON override', () => {
    expect(() => LePalServicesProvider.resolve({}, { LEPAL_PACKAGED_PLUGIN_INDEX_URLS: '{"indexes":[]}' }))
      .toThrow('lepal-services: plugin index URLs must be a JSON array of strings')
    expect(() => LePalServicesProvider.resolve({}, { LEPAL_PACKAGED_PLUGIN_INDEX_URLS: '[1]' }))
      .toThrow('lepal-services: plugin index URLs must be a JSON array of strings')
  })
})
