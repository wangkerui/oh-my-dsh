import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, onTestFinished } from 'vitest'
import {
  LEPAL_DEFAULT_UPDATE_RELEASE_ID,
  resolveLePalPortalOrigin,
  resolveLePalPortalPackagingEnvironment,
  resolveLePalPortalServices,
} from '../scripts/lepal-portal.mjs'
import { createElectronBuilderConfig } from '../scripts/electron-builder-config.mjs'
import {
  loadDesktopPackageEnvironment,
  validateDesktopPackageEnvironment,
} from '../scripts/desktop-package-environment.mjs'

const PORTAL = 'https://portal.example.com'
const WINDOWS = { platform: 'win32', arch: 'x64' } as const

describe('LePal portal origin rules', () => {
  it('derives every client URL from one normalized portal origin', () => {
    expect(resolveLePalPortalOrigin(`${PORTAL}/`)).toBe(PORTAL)
    expect(resolveLePalPortalServices(`${PORTAL}/`)).toEqual({
      origin: PORTAL,
      authIssuer: PORTAL,
      feedbackUrl: `${PORTAL}/v1/logs`,
      pluginIndexUrls: [`${PORTAL}/private/index.json`, `${PORTAL}/public/index.json`],
    })
  })

  it.each([
    'portal.example.com',
    'ftp://portal.example.com',
    'https://portal.example.com/prefix',
    'https://user:secret@portal.example.com',
    'https://portal.example.com/?query=1',
    'https://portal.example.com/#fragment',
    'https://deepseek.com',
    'https://updates.deepseek.com',
  ])('rejects an invalid or upstream origin %s', (value) => {
    expect(() => resolveLePalPortalOrigin(value)).toThrow()
  })
})

describe('LePal portal packaging settings', () => {
  it('fills update, policy, and feedback defaults from the portal origin', () => {
    const resolved = resolveLePalPortalPackagingEnvironment({
      DSH_DESKTOP_APP_ID: 'com.lepal.harness',
      LEPAL_PORTAL_URL: ` ${PORTAL}/ `,
      LEPAL_FEEDBACK_SERVER_TOKEN: ' ingest-token ',
      DOWNLOAD_TEST_ORIGIN: '',
      DSH_DESKTOP_MANDATORY_UPDATE_CONFIG: '  ',
    })
    expect(resolved).toEqual({
      DSH_DESKTOP_APP_ID: 'com.lepal.harness',
      LEPAL_PORTAL_URL: PORTAL,
      LEPAL_FEEDBACK_SERVER_TOKEN: 'ingest-token',
      DOWNLOAD_TEST_ORIGIN: PORTAL,
      DOWNLOAD_TEST_RELEASE_ID: LEPAL_DEFAULT_UPDATE_RELEASE_ID,
      DSH_DESKTOP_MANDATORY_UPDATE_TEST_ORIGIN: PORTAL,
      DSH_DESKTOP_MANDATORY_UPDATE_CONFIG: JSON.stringify({ allowedAuthOrigins: [PORTAL] }),
    })
  })

  it('keeps explicit per-service overrides and omits a missing token', () => {
    const config = JSON.stringify({ intervalMs: 5000, allowedAuthOrigins: ['https://login.example.com'] })
    const resolved = resolveLePalPortalPackagingEnvironment({
      LEPAL_PORTAL_URL: PORTAL,
      DOWNLOAD_TEST_ORIGIN: 'https://updates.example.com',
      DOWNLOAD_TEST_RELEASE_ID: 'a'.repeat(32),
      DSH_DESKTOP_MANDATORY_UPDATE_TEST_ORIGIN: 'https://policy.example.com',
      DSH_DESKTOP_MANDATORY_UPDATE_CONFIG: config,
    })
    expect(resolved).toMatchObject({
      DOWNLOAD_TEST_ORIGIN: 'https://updates.example.com',
      DOWNLOAD_TEST_RELEASE_ID: 'a'.repeat(32),
      DSH_DESKTOP_MANDATORY_UPDATE_TEST_ORIGIN: 'https://policy.example.com',
      DSH_DESKTOP_MANDATORY_UPDATE_CONFIG: config,
    })
    expect(resolved).not.toHaveProperty('LEPAL_FEEDBACK_SERVER_TOKEN')
  })

  it('leaves environments without a portal origin untouched', () => {
    const source = { DSH_DESKTOP_APP_ID: 'com.lepal.harness', LEPAL_PORTAL_URL: '   ' }
    const resolved = resolveLePalPortalPackagingEnvironment(source)
    expect(resolved).toEqual(source)
    expect(resolved).not.toBe(source)
  })

  it('rejects control characters in an embedded feedback token', () => {
    expect(() => resolveLePalPortalPackagingEnvironment({
      LEPAL_PORTAL_URL: PORTAL,
      LEPAL_FEEDBACK_SERVER_TOKEN: 'token\ninjected',
    })).toThrow('LEPAL_FEEDBACK_SERVER_TOKEN')
  })

  it('loads the portal origin and token only from the target dotenv', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'desktop-lepal-portal-'))
    onTestFinished(async () => { await rm(directory, { recursive: true, force: true }) })
    await writeFile(join(directory, '.env.windows'), [
      'DSH_DESKTOP_APP_ID=com.lepal.harness',
      'DSH_DESKTOP_UPDATES_DISABLED=1',
      `LEPAL_PORTAL_URL=${PORTAL}`,
      'LEPAL_FEEDBACK_SERVER_TOKEN="ingest-token"',
      '',
    ].join('\n'))
    const parent = {
      LEPAL_PORTAL_URL: 'https://stale.example.com',
      LEPAL_FEEDBACK_SERVER_TOKEN: 'stale-token',
      DOWNLOAD_TEST_ORIGIN: 'https://stale.example.com',
    }
    const loaded = loadDesktopPackageEnvironment('win32', parent, directory, { unsigned: true })
    expect(loaded).toMatchObject({
      DSH_DESKTOP_APP_ID: 'com.lepal.harness',
      LEPAL_PORTAL_URL: PORTAL,
      LEPAL_FEEDBACK_SERVER_TOKEN: 'ingest-token',
      DOWNLOAD_TEST_ORIGIN: PORTAL,
      DOWNLOAD_TEST_RELEASE_ID: LEPAL_DEFAULT_UPDATE_RELEASE_ID,
      DSH_DESKTOP_MANDATORY_UPDATE_TEST_ORIGIN: PORTAL,
      DSH_DESKTOP_MANDATORY_UPDATE_CONFIG: JSON.stringify({ allowedAuthOrigins: [PORTAL] }),
    })
    expect(parent).toEqual({
      LEPAL_PORTAL_URL: 'https://stale.example.com',
      LEPAL_FEEDBACK_SERVER_TOKEN: 'stale-token',
      DOWNLOAD_TEST_ORIGIN: 'https://stale.example.com',
    })
    expect(() => { validateDesktopPackageEnvironment(loaded, WINDOWS, { unsigned: true }) }).not.toThrow()
  })

  it('accepts a LePal release configured only with the portal origin', () => {
    expect(() => {
      validateDesktopPackageEnvironment({
        DSH_DESKTOP_APP_ID: 'com.lepal.harness',
        LEPAL_PORTAL_URL: 'http://127.0.0.1:8080',
      }, WINDOWS, { unsigned: true })
    }).not.toThrow()
  })
})

describe('LePal portal packaged metadata', () => {
  it('embeds portal-derived services and the test updater feed in unsigned Windows metadata', () => {
    const portal = 'http://127.0.0.1:8080'
    const config = createElectronBuilderConfig({
      DSH_DESKTOP_APP_ID: 'com.lepal.harness',
      DSH_DESKTOP_UNSIGNED: '1',
      DSH_DESKTOP_AUTO_UPDATE_ENV: 'test',
      LEPAL_PORTAL_URL: `${portal}/`,
      LEPAL_FEEDBACK_SERVER_TOKEN: 'ingest-token',
    }, 'win32', 'x64')
    expect(config.publish).toEqual([{
      provider: 'generic',
      url: `${portal}/dsh-desk/${LEPAL_DEFAULT_UPDATE_RELEASE_ID}/feeds/win-x64/`,
      channel: 'stable',
    }])
    expect(config.extraMetadata).toMatchObject({
      dshDesktopUpdateChannel: 'stable',
      dshMandatoryUpdatePolicy: {
        origin: portal,
        allowedPageOrigins: [portal],
        allowedAuthOrigins: [portal],
        authentication: 'feishu-test',
        allowInsecureHttp: true,
      },
      dshLePalPortal: {
        origin: portal,
        authIssuer: portal,
        feedbackUrl: `${portal}/v1/logs`,
        pluginIndexUrls: [`${portal}/private/index.json`, `${portal}/public/index.json`],
        feedbackToken: 'ingest-token',
      },
    })
  }, 30_000)

  it('keeps the portal client defaults when updates are disabled', () => {
    const config = createElectronBuilderConfig({
      DSH_DESKTOP_APP_ID: 'com.lepal.harness',
      DSH_DESKTOP_UNSIGNED: '1',
      DSH_DESKTOP_UPDATES_DISABLED: '1',
      LEPAL_PORTAL_URL: PORTAL,
    }, 'win32', 'x64')
    expect(config.publish).toBeNull()
    expect(config.extraMetadata).toMatchObject({
      dshDesktopUpdatesDisabled: true,
      dshLePalPortal: {
        origin: PORTAL,
        authIssuer: PORTAL,
        feedbackUrl: `${PORTAL}/v1/logs`,
        pluginIndexUrls: [`${PORTAL}/private/index.json`, `${PORTAL}/public/index.json`],
      },
    })
    expect(config.extraMetadata).not.toHaveProperty('dshMandatoryUpdatePolicy')
  })
})
