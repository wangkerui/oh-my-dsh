import OTel from '@deepseek-ai/dsh-otel'
/** LePal's disabled upstream analytics default and its explicit collector configuration paths. */
import { createServer } from 'node:http'
import { once } from 'node:events'
import { fileURLToPath } from 'node:url'
import { Context } from '@deepseek-ai/cordis'
import Loader, { interpolate } from '@deepseek-ai/cordis-plugin-loader'
import { loadOverlayPatches } from '@deepseek-ai/dsh-app-boot'
import * as Telemetry from '@deepseek-ai/dsh-host-product-telemetry-otel'
import Analytics from '@deepseek-ai/dsh-client-product-analytics'
import { afterEach, expect, it, onTestFinished, vi } from 'vitest'

afterEach(() => { vi.unstubAllEnvs() })

interface PatchRow {
  id: string
  name?: string
  disabled?: boolean
  config?: Record<string, unknown>
  insert?: PatchRow[]
}

function patchRows(): PatchRow[] {
  return loadOverlayPatches('analytics', fileURLToPath(new URL('../cordis.patch.yml', import.meta.url))) as PatchRow[]
}

it('ships upstream product and session analytics disabled for LePal', () => {
  const patches = patchRows()
  const rows = patches.flatMap(patch => patch.insert ?? [])
    .filter(row => row.id === 'desktop-product-telemetry' || row.id === 'product-analytics')
  expect(rows).toHaveLength(2)
  for (const row of rows) expect(row.disabled).toBe(true)
  expect(rows.find(row => row.id === 'desktop-product-telemetry')?.config).toMatchObject({
    serviceName: 'lepal-desktop',
  })
  expect(rows.find(row => row.id === 'product-analytics')?.config).toMatchObject({ enabled: false })
  expect(patches.find(row => row.id === 'session-telemetry-otel')?.config).toMatchObject({
    accountUserIdCredentialKey: 'lepal-auth/account',
    shutdownTimeoutMillis: 5_000,
    maxRequestBytes: 4_000_000,
    exporter: { compression: 'gzip', timeoutMillis: 5_000 },
    processor: {
      scheduledDelayMillis: 1_000,
      maxQueueSize: 2_048,
      maxExportBatchSize: 2_048,
      exportTimeoutMillis: 5_000,
    },
  })
})

it.each([
  { url: undefined, token: undefined, packagedUrl: undefined, packagedToken: undefined, mode: 'DISABLED', exporterUrl: '', authorization: undefined },
  { url: '   ', token: undefined, packagedUrl: undefined, packagedToken: undefined, mode: 'DISABLED', exporterUrl: '', authorization: undefined },
  { url: '   ', token: undefined, packagedUrl: '   ', packagedToken: '   ', mode: 'DISABLED', exporterUrl: '', authorization: undefined },
  {
    url: 'http://127.0.0.1:4318/v1/logs',
    token: undefined,
    packagedUrl: undefined,
    packagedToken: undefined,
    mode: 'FEEDBACK_ONLY',
    exporterUrl: 'http://127.0.0.1:4318/v1/logs',
    authorization: undefined,
  },
  {
    url: 'https://feedback.example.com/v1/logs',
    token: 'feedback-secret',
    packagedUrl: undefined,
    packagedToken: undefined,
    mode: 'FEEDBACK_ONLY',
    exporterUrl: 'https://feedback.example.com/v1/logs',
    authorization: 'Bearer feedback-secret',
  },
  {
    url: undefined,
    token: undefined,
    packagedUrl: 'https://portal.example.com/v1/logs',
    packagedToken: 'portal-token',
    mode: 'FEEDBACK_ONLY',
    exporterUrl: 'https://portal.example.com/v1/logs',
    authorization: 'Bearer portal-token',
  },
  {
    url: 'https://feedback.example.com/v1/logs',
    token: 'feedback-secret',
    packagedUrl: 'https://portal.example.com/v1/logs',
    packagedToken: 'portal-token',
    mode: 'FEEDBACK_ONLY',
    exporterUrl: 'https://feedback.example.com/v1/logs',
    authorization: 'Bearer feedback-secret',
  },
])('configures LePal feedback uploads from explicit or packaged collectors ($mode, token=$token)', async ({
  url, token, packagedUrl, packagedToken, mode, exporterUrl, authorization,
}) => {
  vi.stubEnv('LEPAL_FEEDBACK_SERVER_URL', url)
  vi.stubEnv('LEPAL_FEEDBACK_SERVER_TOKEN', token)
  vi.stubEnv('LEPAL_PACKAGED_FEEDBACK_SERVER_URL', packagedUrl)
  vi.stubEnv('LEPAL_PACKAGED_FEEDBACK_SERVER_TOKEN', packagedToken)
  const row = patchRows().find(patch => patch.id === 'session-telemetry-otel')
  expect(row?.name).toBeUndefined()
  let captured: Record<string, unknown> | undefined
  function CaptureConfig(_ctx: unknown, config: Record<string, unknown>): void { captured = config }
  const ctx = new Context()
  onTestFinished(() => ctx.fiber.dispose())
  ctx.baseUrl = 'file:///'
  await ctx.plugin(Loader).await()
  ctx.loader.builtins.feedbackTelemetry = CaptureConfig as never
  await ctx.loader.root.update([{
    id: 'session-telemetry-otel',
    name: 'cordis:feedbackTelemetry',
    config: row?.config,
  }])
  await ctx.loader.await()
  expect(captured).toMatchObject({
    mode,
    exporter: {
      url: exporterUrl,
      compression: 'gzip',
      ...authorization === undefined ? { headers: {} } : { headers: { authorization } },
    },
    processor: { scheduledDelayMillis: 1_000 },
  })
})

it.each([
  { explicit: undefined, packaged: undefined, issuer: 'http://127.0.0.1:4400' },
  { explicit: undefined, packaged: 'https://portal.example.com', issuer: 'https://portal.example.com' },
  { explicit: '   ', packaged: 'https://portal.example.com', issuer: 'https://portal.example.com' },
  { explicit: 'https://auth.example.com', packaged: 'https://portal.example.com', issuer: 'https://auth.example.com' },
])('resolves the LePal account issuer from explicit or packaged configuration ($issuer)', ({ explicit, packaged, issuer }) => {
  vi.stubEnv('LEPAL_AUTH_SERVER_URL', explicit)
  vi.stubEnv('LEPAL_PACKAGED_AUTH_SERVER_URL', packaged)
  const row = patchRows().flatMap(patch => patch.insert ?? []).find(candidate => candidate.id === 'ui-lepal-auth')
  expect(row?.config).toBeDefined()
  const config = interpolate({}, row?.config) as { issuer?: string }
  expect(config.issuer).toBe(issuer)
})

it('collects selected events and bounds shutdown when a deployment enables analytics', async () => {
  const received = Promise.withResolvers<undefined>()
  const server = createServer((req) => { req.resume(); req.once('end', () => { received.resolve(undefined) }) })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  onTestFinished(async () => { const closed = once(server, 'close'); server.close(); server.closeAllConnections(); await closed })
  const address = server.address()
  if (address === null || typeof address === 'string') throw new Error('missing collector address')
  vi.stubEnv('DSH_CLIENT_VERSION', 'test-version')
  vi.stubEnv('DSH_PRODUCT_ANALYTICS_OTLP_URL', `http://127.0.0.1:${address.port}/logs`)
  const ctx = new Context()
  onTestFinished(() => ctx.fiber.dispose())
  ctx.provide('profileContext', {
    name: 'desktop', dir: '/profile', patchPath: '/profile/cordis.patch.yml', installAnchor: '/profile/package.json',
    cwd: '/workspace', home: '/home', startedBundles: [], overlayPaths: [], telemetryDisabledEnv: undefined,
  })
  const identity = vi.fn().mockResolvedValue(undefined)
  ctx.provide('deepseekAccount', { getDeviceIdentity: identity } as never)
  await ctx.plugin(OTel)
  ctx.baseUrl = 'file:///'
  await ctx.plugin(Loader).await()
  ctx.loader.builtins.telemetry = Telemetry
  ctx.loader.builtins.analytics = Analytics
  const rows = patchRows().flatMap(patch => patch.insert ?? [])
    .filter(row => row.id === 'desktop-product-telemetry' || row.id === 'product-analytics')
  // This test enables what LePal ships disabled; the default is pinned above.
  const entries = rows.map(row => ({
    ...row,
    disabled: false,
    name: row.id === 'desktop-product-telemetry' ? 'cordis:telemetry' : 'cordis:analytics',
    ...row.id === 'product-analytics' ? { config: { ...row.config, enabled: true } } : {},
  }))
  await ctx.loader.root.update(entries)
  await ctx.loader.await()
  const entry = ctx.loader.resolve('desktop-product-telemetry')
  expect(entry.disabled).toBe(false)
  expect(rows[0]!.config).toMatchObject({
    scheduledDelayMillis: 30000, timeoutMillis: 15000, exportTimeoutMillis: 20000, shutdownTimeoutMillis: 2000,
  })
  const analytics = ctx.productAnalytics
  const analyticsFiber = ctx.loader.resolve('product-analytics').fiber
  const telemetryFiber = entry.fiber
  const lifetime = new AbortController()
  onTestFinished(() => { lifetime.abort() })
  const policy = analytics.watchPolicy(lifetime.signal)[Symbol.asyncIterator]()
  expect(await policy.next()).toEqual({ value: true, done: false })
  for (const enabled of [false, true]) {
    const changed = policy.next()
    await ctx.loader.root.update(entries.map(row => row.id === 'product-analytics'
      ? { ...row, config: { ...row.config as Record<string, unknown>, enabled } } : row))
    await ctx.loader.await()
    expect(await changed).toEqual({ value: enabled, done: false })
    expect(ctx.loader.resolve('product-analytics').fiber === analyticsFiber).toBe(true)
    expect(entry.fiber === telemetryFiber).toBe(true)
    if (!enabled) {
      await analytics.report({ eventName: 'desktop_app_launch', timestamp: 1, attributes: {} })
      expect(identity).not.toHaveBeenCalled()
    }
  }
  const emit = vi.spyOn(ctx.productTelemetry, 'emit')
  await analytics.report({ eventName: 'desktop_app_launch', timestamp: 1, attributes: {} })
  expect(emit).toHaveBeenCalledOnce()
  const attributes = emit.mock.calls[0]?.[0].attributes
  expect(attributes?.app_version).toBe('test-version')
  expect(typeof attributes?.os_name).toBe('string')
  expect(typeof attributes?.memory_total_bytes).toBe('number')
  lifetime.abort()
  await policy.return?.()
  ctx.productTelemetry.emit({ eventName: 'desktop_upgrade_install_restart_click', body: 'upgrade', timestamp: Date.now() })
  const disposal = entry.fiber!.dispose()
  await received.promise
  await disposal
})
