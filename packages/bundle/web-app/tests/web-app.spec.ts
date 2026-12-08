/** Web runtime dist ownership, advertised addresses, exposure warnings, and shell context. */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, isAbsolute, join, resolve } from 'node:path'
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import Loader from '@deepseek-ai/cordis-plugin-loader'
import * as AppBoot from '@deepseek-ai/dsh-app-boot'
import { createLaunchEnvironmentSnapshot, DSH_LAUNCH_ENVIRONMENT_KEY } from '@deepseek-ai/dsh-launch-environment'
import { bindUrlHost, type WebServer } from '@deepseek-ai/dsh-host-webserver'
import { apply, Config, internals } from '../src/index.ts'

let dist: string | undefined
const originalResolve = internals.resolveDistIndex

afterEach(() => {
  vi.restoreAllMocks()
  internals.resolveDistIndex = originalResolve
  if (dist !== undefined) {
    if (!isAbsolute(dist) || dirname(dist) !== resolve(tmpdir()) || !basename(dist).startsWith('dsh-web-app-')) {
      throw new Error(`refusing unexpected fixture cleanup path: ${dist}`)
    }
    rmSync(dist, { recursive: true, force: true })
  }
  dist = undefined
})

/** Supply a distribution owned by this test without invoking a frontend build. */
function stageDist(): void {
  dist = mkdtempSync(join(tmpdir(), 'dsh-web-app-'))
  mkdirSync(join(dist, 'dist'))
  const index = join(dist, 'dist', 'index.html')
  writeFileSync(index, '<head></head><body>shell</body>')
  internals.resolveDistIndex = () => index
}

/** Web carrier without a network listener; address formatting follows production. */
function fakeHttpServer(host = '127.0.0.1', protocol: 'http:' | 'https:' = 'http:'): WebServer {
  const server: Pick<WebServer, 'host' | 'port' | 'protocol' | 'getOrigin' | 'registerFallback' | 'renderIndex'> = {
    host, port: 4567, protocol,
    getOrigin() { return `${protocol}//${bindUrlHost(host) ?? ''}:${String(this.port)}` },
    registerFallback: () => () => {},
    renderIndex: (html: string) => html,
  }
  return server as WebServer
}

function context(host = '127.0.0.1', protocol: 'http:' | 'https:' = 'http:'): Context {
  stageDist()
  const ctx = new Context()
  onTestFinished(() => ctx.fiber.dispose())
  ctx.provide('webServer', fakeHttpServer(host, protocol))
  return ctx
}

function provideConnection(ctx: Context): void {
  const authenticatedUrl = (baseUrl: string): string => {
    const url = new URL(baseUrl)
    url.searchParams.set('token', 'test-token')
    return url.href
  }
  ctx.provide('connection', { authenticatedUrl, authorizeIndex: () => true, requestRejection: () => undefined, rpc: {} } as never)
  ctx.on('webserver/entry-url', (baseUrl, entries) => {
    entries.push({ label: 'dsh web', url: authenticatedUrl(baseUrl), open: true })
  })
}

function provideLoader(ctx: Context, settle: () => Promise<void> = async () => {}): void {
  ctx.provide('loader', { await: settle, entries: () => [] } as never)
}

describe('web-app runtime glue', () => {
  it.each([
    '127.0.0.1',
    '::ffff:127.0.0.1',
    '::ffff:7f00:1',
  ])('publishes the URL and surface context for %s before handing it to the browser', async (bind) => {
    stageDist()
    const ctx = new Context()
    onTestFinished(() => ctx.fiber.dispose())
    // Editor markers and a project .env SSH value do not establish a remote launch.
    ctx.provide(DSH_LAUNCH_ENVIRONMENT_KEY, createLaunchEnvironmentSnapshot([
      { source: 'process', values: { VSCODE_IPC_HOOK_CLI: '/tmp/local-vscode-ipc' } },
      { source: 'project-env', path: '/work/.env', values: { SSH_CONNECTION: 'stale-project-value' } },
    ]))
    ctx.provide('webServer', fakeHttpServer(bind))
    provideConnection(ctx)
    const contributions: BashContribution[] = []
    ctx.provide('shellEnv', {
      register: (contribution: BashContribution) => {
        contributions.push(contribution)
        return () => {}
      },
    } as never)
    provideLoader(ctx)
    const lifecycle: string[] = []
    const log = vi.spyOn(console, 'log').mockImplementation((message) => { lifecycle.push(String(message)) })
    const openBrowser = vi.fn(async (url: string) => { lifecycle.push(`open:${url}`) })
    internals.openBrowser = openBrowser
    apply(ctx, new Config({ openBrowser: true, printUrl: true, surfaceContext: true }))
    await vi.waitFor(() => { expect(openBrowser).toHaveBeenCalled() })

    expect(log).toHaveBeenCalledWith('lepal web: http://127.0.0.1:4567/?token=test-token')
    expect(log).toHaveBeenCalledWith('lepal web: opening the default browser; pass --no-open to disable')
    expect(openBrowser).toHaveBeenCalledWith('http://127.0.0.1:4567/?token=test-token', expect.any(AbortSignal))
    expect(lifecycle).toEqual([
      'lepal web: http://127.0.0.1:4567/?token=test-token',
      'lepal web: opening the default browser; pass --no-open to disable',
      'open:http://127.0.0.1:4567/?token=test-token',
    ])
    const webRuntime = contributions.find(contribution => contribution.name === 'web-runtime')
    expect(webRuntime?.resolve()).toEqual({ DSH_WEB_URL: 'http://127.0.0.1:4567' })
    expect(ctx.webApp.getAdvertisedUrl()).toBe('http://127.0.0.1:4567')
  })

  it('advertises and opens the configured public root behind a prefix-stripping proxy', async () => {
    stageDist()
    const ctx = new Context()
    onTestFinished(() => ctx.fiber.dispose())
    ctx.provide('webServer', fakeHttpServer())
    provideConnection(ctx)
    const contributions: BashContribution[] = []
    ctx.provide('shellEnv', {
      register: (contribution: BashContribution) => {
        contributions.push(contribution)
        return () => {}
      },
    } as never)
    provideLoader(ctx)
    const lifecycle: string[] = []
    vi.spyOn(console, 'log').mockImplementation((message) => { lifecycle.push(String(message)) })
    const openBrowser = vi.fn(async (url: string) => { lifecycle.push(`open:${url}`) })
    internals.openBrowser = openBrowser
    apply(ctx, new Config({
      openBrowser: true,
      printUrl: true,
      surfaceContext: true,
      publicUrl: 'https://proxy.example:8443/web',
    }))
    await vi.waitFor(() => { expect(openBrowser).toHaveBeenCalled() })

    expect(lifecycle).toEqual([
      'lepal web: https://proxy.example:8443/web/?token=test-token',
      'lepal web: opening the default browser; pass --no-open to disable',
      'open:https://proxy.example:8443/web/?token=test-token',
    ])
    const urlContribution = contributions.find(contribution => contribution.name === 'web-runtime')
    expect(urlContribution?.resolve()).toEqual({ DSH_WEB_URL: 'https://proxy.example:8443/web/' })
    // The service advertises the row's effective publicUrl, whether it came from --public-url or a profile override.
    expect(ctx.webApp.getAdvertisedUrl()).toBe('https://proxy.example:8443/web/')
  })

  it('publishes no readiness side effect when printing and browser opening are disabled', async () => {
    stageDist()
    const ctx = new Context()
    ctx.provide('webServer', fakeHttpServer())
    provideConnection(ctx)
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    const openBrowser = vi.fn(async () => {})
    internals.openBrowser = openBrowser
    apply(ctx, new Config({ openBrowser: false, printUrl: false, surfaceContext: true }))
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(log).not.toHaveBeenCalled()
    expect(openBrowser).not.toHaveBeenCalled()
    await ctx.fiber.dispose()
  })

  it('skips the surface context when disabled (the one-shot layer): no bash variables', async () => {
    stageDist()
    const ctx = new Context()
    ctx.provide('webServer', fakeHttpServer())
    provideConnection(ctx)
    const contributions: BashContribution[] = []
    ctx.provide('shellEnv', {
      register: (contribution: BashContribution) => {
        contributions.push(contribution)
        return () => {}
      },
    } as never)
    apply(ctx, new Config({ openBrowser: false, printUrl: false, surfaceContext: false }))
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(contributions).toEqual([])
    await ctx.fiber.dispose()
  })

  it.each([
    { bind: '127.0.0.1', printed: '127.0.0.1' },
    { bind: '::1', printed: '[::1]' },
    { bind: '0:0:0:0:0:ffff:7f08:a', printed: '127.8.0.10' },
    { bind: '::ffff:127.0.0.1%lo', printed: '127.0.0.1' },
    { bind: '::0.0.0.1', printed: '[::1]' },
    { bind: '::0.0.0.1%lo', printed: '[::1]' },
  ])('prints the $bind loopback address without warning or opening a browser', async ({ bind, printed }) => {
    stageDist()
    const ctx = new Context()
    onTestFinished(() => ctx.fiber.dispose())
    ctx.provide('webServer', fakeHttpServer(bind))
    provideConnection(ctx)
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const openBrowser = vi.fn(async () => {})
    internals.openBrowser = openBrowser
    apply(ctx, new Config({ openBrowser: false, printUrl: true, surfaceContext: true }))
    await vi.waitFor(() => { expect(log).toHaveBeenCalledWith(`lepal web: http://${printed}:4567/?token=test-token`) })
    expect(warn).not.toHaveBeenCalled()
    expect(openBrowser).not.toHaveBeenCalled()
  })

  it.each([
    { bind: '10.1.2.3', printed: '10.1.2.3' },
    // `::127.0.0.1` names the IPv6 address `::7f00:1`, so the tail spelling an
    // IPv4 loopback address makes it no loopback bind.
    { bind: '::127.0.0.1', printed: '[::7f00:1]' },
  ])('warns and advertises the $bind bind address when the listener is not loopback', async ({ bind, printed }) => {
    stageDist()
    const ctx = new Context()
    onTestFinished(() => ctx.fiber.dispose())
    ctx.provide('webServer', fakeHttpServer(bind))
    provideConnection(ctx)
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const openBrowser = vi.fn(async () => {})
    internals.openBrowser = openBrowser
    apply(ctx, new Config({ openBrowser: true, printUrl: true, surfaceContext: false }))
    await vi.waitFor(() => { expect(openBrowser).toHaveBeenCalled() })

    // A non-loopback bind has no loopback listener, so the printed and opened
    // root names the bind address; startup warns that the port is plain HTTP.
    expect(warn).toHaveBeenCalledTimes(1)
    expect(warn).toHaveBeenCalledWith(
      `lepal web: listening on ${bind} over plain HTTP; restrict this port to a trusted proxy or network`,
    )
    expect(log).toHaveBeenCalledWith(`lepal web: http://${printed}:4567/?token=test-token`)
    expect(openBrowser).toHaveBeenCalledWith(`http://${printed}:4567/?token=test-token`, expect.any(AbortSignal))
  })


  it('drops an IPv6 zone id from the advertised URL', async () => {
    stageDist()
    const ctx = new Context()
    onTestFinished(() => ctx.fiber.dispose())
    // `::1%lo` listens on IPv6 loopback, but a zone id cannot appear in a URL;
    // the advertised form must stay a parseable address.
    ctx.provide('webServer', fakeHttpServer('::1%lo'))
    provideConnection(ctx)
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    apply(ctx, new Config({ openBrowser: false, printUrl: true, surfaceContext: false }))
    await vi.waitFor(() => { expect(log).toHaveBeenCalled() })

    expect(log).toHaveBeenCalledWith('lepal web: http://[::1]:4567/?token=test-token')
  })

  it.each(['fe80::1%lo', '::127.0.0.1%lo'])('refuses its own activation when %s carries an interface zone id', async (bind) => {
    stageDist()
    // A zone id cannot appear in a URL, and a non-loopback bind that names one
    // has no root this runtime can prove reachable: this row must fail rather
    // than let a boot continue without an advertised entry point.
    const ctx = new Context()
    onTestFinished(() => ctx.fiber.dispose())
    ctx.provide('webServer', fakeHttpServer(bind))
    expect(() => { apply(ctx, new Config({ openBrowser: false, printUrl: true, surfaceContext: false })) })
      .toThrow(/carries an interface zone id, which no URL can express; pass --public-url/u)

    // A declared root makes the same bind usable.
    const declared = new Context()
    onTestFinished(() => declared.fiber.dispose())
    declared.provide('webServer', fakeHttpServer(bind))
    provideConnection(declared)
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    apply(declared, new Config({
      openBrowser: false, printUrl: true, surfaceContext: false, publicUrl: 'https://app.example/ui/',
    }))
    await vi.waitFor(() => { expect(log).toHaveBeenCalled() })
    expect(log).toHaveBeenCalledWith('lepal web: https://app.example/ui/?token=test-token')
  })


  it('does not publish readiness again when Connection reloads', async () => {
    stageDist()
    const ctx = new Context()
    ctx.provide('webServer', fakeHttpServer())
    const first = ctx.plugin((connectionCtx: Context) => { provideConnection(connectionCtx) })
    await first
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    apply(ctx, new Config({ openBrowser: false, printUrl: true, surfaceContext: true }))
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(log).toHaveBeenCalledTimes(1)

    await first.dispose()
    await ctx.plugin((connectionCtx: Context) => { provideConnection(connectionCtx) })
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(log).toHaveBeenCalledTimes(1)
    await ctx.fiber.dispose()
  })

  it('advertises the loopback URL when the composition sets publicUrl to null', async () => {
    stageDist()
    const ctx = new Context()
    onTestFinished(() => ctx.fiber.dispose())
    ctx.provide('webServer', fakeHttpServer())
    provideConnection(ctx)
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    apply(ctx, new Config({ openBrowser: false, printUrl: true, surfaceContext: false, publicUrl: null as never }))
    await vi.waitFor(() => { expect(log).toHaveBeenCalledWith('lepal web: http://127.0.0.1:4567/?token=test-token') })
  })

  it.each([
    ['SSH_CONNECTION', '10.0.0.2 55000 10.0.0.9 22'],
    ['SSH_TTY', '/dev/pts/3'],
  ] as const)('prints the host URL but skips browser handoff when %s marks an SSH launch', async (name, value) => {
    vi.stubEnv(name, value)
    stageDist()
    const ctx = new Context()
    ctx.provide('webServer', fakeHttpServer())
    provideConnection(ctx)
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    const openBrowser = vi.fn(async () => {})
    internals.openBrowser = openBrowser
    apply(ctx, new Config({ openBrowser: true, printUrl: true, surfaceContext: false }))
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(log).toHaveBeenCalledWith('lepal web: http://127.0.0.1:4567/?token=test-token')
    expect(openBrowser).not.toHaveBeenCalled()
    await ctx.fiber.dispose()
  })

  it('defers readiness publication until Loader settlement and drops it on failure or teardown', async () => {
    stageDist()
    const openBrowser = vi.fn(async () => {})
    internals.openBrowser = openBrowser
    // Settlement path: both actions wait for loader.await() so their consumers
    // can request the complete app immediately.
    const settled = new Context()
    settled.provide('webServer', fakeHttpServer())
    provideConnection(settled)
    let release: () => void
    const settlement = new Promise<void>((resolve) => { release = resolve })
    provideLoader(settled, () => settlement)
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    apply(settled, new Config({ openBrowser: true, printUrl: true, surfaceContext: true }))
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(log).not.toHaveBeenCalled()
    expect(openBrowser).not.toHaveBeenCalled()
    release!()
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(log).toHaveBeenCalledWith('lepal web: http://127.0.0.1:4567/?token=test-token')
    expect(openBrowser).toHaveBeenCalledWith('http://127.0.0.1:4567/?token=test-token', expect.any(AbortSignal))
    await settled.fiber.dispose()

    // Failed path: Loader reports the sibling failure; the app prints no URL
    // for a process that is about to exit.
    log.mockClear()
    openBrowser.mockClear()
    const failed = new Context()
    failed.provide('webServer', fakeHttpServer())
    provideConnection(failed)
    provideLoader(failed, async () => { throw new Error('boot failed') })
    apply(failed, new Config({ openBrowser: true, printUrl: true, surfaceContext: true }))
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(log).not.toHaveBeenCalled()
    expect(openBrowser).not.toHaveBeenCalled()
    await failed.fiber.dispose()

    // Torn-down path: settlement resolves after the webserver is gone — no
    // line, no crash.
    log.mockClear()
    openBrowser.mockClear()
    const torn = new Context()
    const child = torn.plugin((childCtx: Context) => {
      childCtx.provide('webServer', fakeHttpServer())
      provideConnection(childCtx)
    })
    await child
    let releaseTorn: () => void
    const tornSettlement = new Promise<void>((resolve) => { releaseTorn = resolve })
    provideLoader(torn, () => tornSettlement)
    apply(torn, new Config({ openBrowser: true, printUrl: true, surfaceContext: true }))
    await new Promise(resolve => setTimeout(resolve, 0))
    await child.dispose() // the webServer service goes away
    releaseTorn!()
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(log).not.toHaveBeenCalled()
    expect(openBrowser).not.toHaveBeenCalled()
    await torn.fiber.dispose()
  })

  it.each([
    { id: 'webserver', announces: false },
    { id: 'modules', announces: false },
    { id: 'connection', announces: false },
    { id: 'optional-tool', announces: true },
  ])('announces readiness=$announces after the $id sibling fails', async ({ id, announces }) => {
    stageDist()
    const ctx = new Context()
    onTestFinished(() => ctx.fiber.dispose())
    ctx.baseUrl = 'file:///'
    ctx.provide('webServer', fakeHttpServer())
    provideConnection(ctx)
    await ctx.plugin(Loader)
    ctx.loader.builtins.failure = () => { throw new Error('sibling rejected') }
    await ctx.loader.root.update([{ id, name: 'cordis:failure' }])
    await ctx.loader.await()
    await expect(ctx.loader.resolve(id).fiber?.await()).rejects.toThrow('sibling rejected')
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    const openBrowser = vi.fn(async () => {})
    internals.openBrowser = openBrowser
    const audit = vi.spyOn(AppBoot, 'auditStartupEntries')
    apply(ctx, new Config({ openBrowser: true, printUrl: true, surfaceContext: false }))
    await vi.waitFor(() => { expect(audit).toHaveBeenCalledOnce() })
    await Promise.allSettled(audit.mock.results.map(result => result.value as Promise<void>))
    if (announces) {
      expect(log).toHaveBeenCalledWith('lepal web: http://127.0.0.1:4567/?token=test-token')
      expect(openBrowser).toHaveBeenCalledWith('http://127.0.0.1:4567/?token=test-token', expect.any(AbortSignal))
    } else {
      expect(log).not.toHaveBeenCalled()
      expect(openBrowser).not.toHaveBeenCalled()
    }
  })

  it.each([
    { bind: '10.1.2.3', advertised: '10.1.2.3' },
    { bind: '::127.0.0.1', advertised: '[::127.0.0.1]' },
  ])('warns about plaintext exposure and advertises the $bind bind address', ({ bind, advertised }) => {
    const ctx = context(bind)
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    apply(ctx, new Config({ printUrl: false, openBrowser: false, surfaceContext: false }))
    expect(ctx.webApp.getAdvertisedUrl()).toBe(`http://${advertised}:4567`)
    expect(warn).toHaveBeenCalledExactlyOnceWith(
      `lepal web: listening on ${bind} over plain HTTP; restrict this port to a trusted proxy or network`,
    )
  })

  it.each([
    ['Error', new Error('no desktop'), 'no desktop'],
    ['non-Error', 'desktop unavailable', 'desktop unavailable'],
  ] as const)('keeps the server running and reports the manual URL when a browser failure is %s', async (_kind, failure, reason) => {
    stageDist()
    const ctx = new Context()
    ctx.provide('webServer', fakeHttpServer())
    provideConnection(ctx)
    internals.openBrowser = vi.fn(async () => { throw failure })
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    const diagnostic = vi.spyOn(console, 'error').mockImplementation(() => {})
    apply(ctx, new Config({ openBrowser: true, printUrl: false, surfaceContext: false }))
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(log).toHaveBeenCalledWith('lepal web: opening the default browser; pass --no-open to disable')
    expect(diagnostic).toHaveBeenCalledWith(
      `web-app: could not open the default browser because ${reason}; use the lepal web URL printed at startup`,
    )
  })

  it('keeps the plaintext warning when an HTTPS public URL fronts an HTTP listener', () => {
    const ctx = context('10.1.2.3')
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    apply(ctx, new Config({ printUrl: false, openBrowser: false, surfaceContext: false, publicUrl: 'https://proxy.example/ui/' }))
    expect(warn).toHaveBeenCalledOnce()
    expect(ctx.webApp.getAdvertisedUrl()).toBe('https://proxy.example/ui/')
  })

  it('advertises listener TLS without a plaintext warning', () => {
    const ctx = context('10.1.2.3', 'https:')
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    apply(ctx, new Config({ printUrl: false, openBrowser: false, surfaceContext: false }))
    expect(ctx.webApp.getAdvertisedUrl()).toBe('https://10.1.2.3:4567')
    expect(warn).not.toHaveBeenCalled()
  })

  it.each(['fe80::1%lo', '::127.0.0.1%lo'])('requires publicUrl when %s cannot form an advertised URL', (bind) => {
    const ctx = context(bind)
    expect(() => { apply(ctx, new Config({ printUrl: false, openBrowser: false, surfaceContext: false })) })
      .toThrow(/carries an interface zone id, which no URL can express; pass --public-url/u)
    const declared = new Context()
    onTestFinished(() => declared.fiber.dispose())
    declared.provide('webServer', fakeHttpServer(bind))
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    apply(declared, new Config({ printUrl: false, openBrowser: false, surfaceContext: false, publicUrl: 'https://app.example/ui/' }))
    expect(declared.webApp.getAdvertisedUrl()).toBe('https://app.example/ui/')
  })

  it('uses the bind address when publicUrl is explicitly null', () => {
    const ctx = context()
    apply(ctx, new Config({ printUrl: false, openBrowser: false, surfaceContext: false, publicUrl: null as never }))
    expect(ctx.webApp.getAdvertisedUrl()).toBe('http://127.0.0.1:4567')
  })

  it('anchors the dist index on the frontend package manifest without requiring a built dist', () => {
    expect(originalResolve()).toMatch(/dist[/\\]index\.html$/)
  })
})
