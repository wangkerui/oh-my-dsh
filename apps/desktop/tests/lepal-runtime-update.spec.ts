import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  applyLePalRuntimeUpdatePolicy,
  readLePalRuntimeUpdateServerUrl,
  resolveLePalRuntimeUpdateFeedUrl,
} from '../src/lepal-runtime-update.ts'
import type { DesktopPolicyConfig } from '../src/mandatory-update-policy.ts'

function withTemp(action: (root: string) => void): void {
  const root = mkdtempSync(join(tmpdir(), 'lepal-runtime-update-'))
  try {
    action(root)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}

function profileDir(root: string): string {
  return join(root, 'profiles', 'desktop')
}

function writePatch(path: string, rows: string): void {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, rows)
}

const POLICY: DesktopPolicyConfig = {
  origin: 'https://old.example.com',
  allowedPageOrigins: ['https://old.example.com'],
  allowedAuthOrigins: ['https://old.example.com'],
  intervalMs: 600_000,
  timeoutMs: 15_000,
  maxBackoffMs: 3_600_000,
  jitter: 0.2,
  authentication: 'feishu-test',
  allowInsecureHttp: true,
}

describe('runtime LePal update server overrides', () => {
  it('returns nothing when neither profile nor home patches override the update server', () => {
    withTemp((root) => {
      expect(readLePalRuntimeUpdateServerUrl(profileDir(root), false)).toBeUndefined()
    })
  })

  it('reads the update server origin from the profile patch and accepts HTTP only for test policy', () => {
    withTemp((root) => {
      const profile = profileDir(root)
      writePatch(join(profile, 'cordis.patch.yml'), [
        '- id: lepal-services',
        '  config:',
        '    authServerUrl: https://auth.example.com',
        '    updateServerUrl: http://127.0.0.1:8080/',
        '',
      ].join('\n'))
      expect(readLePalRuntimeUpdateServerUrl(profile, true)).toBe('http://127.0.0.1:8080')
      expect(() => readLePalRuntimeUpdateServerUrl(profile, false)).toThrow('HTTPS origin')
    })
  })

  it('lets the home patch replace the profile lepal-services row config', () => {
    withTemp((root) => {
      const profile = profileDir(root)
      writePatch(join(profile, 'cordis.patch.yml'), [
        '- id: lepal-services',
        '  config:',
        '    updateServerUrl: https://profile.example.com',
        '',
      ].join('\n'))
      const homePatch = join(root, 'cordis.patch.yml')
      writePatch(homePatch, [
        '- id: lepal-services',
        '  config:',
        '    updateServerUrl: https://home.example.com',
        '',
      ].join('\n'))
      expect(readLePalRuntimeUpdateServerUrl(profile, true)).toBe('https://home.example.com')
      writePatch(homePatch, [
        '- id: lepal-services',
        '  config:',
        '    authServerUrl: https://home-auth.example.com',
        '',
      ].join('\n'))
      expect(readLePalRuntimeUpdateServerUrl(profile, true)).toBeUndefined()
    })
  })

  it.each([
    ['an expression value', { __jsExpr: "'https://runtime.example.com'" }],
    ['a path', 'https://runtime.example.com/prefix'],
    ['credentials', 'https://user:secret@runtime.example.com'],
    ['a query', 'https://runtime.example.com/?x=1'],
    ['a fragment', 'https://runtime.example.com/#x'],
    ['a non-origin scheme', 'file:///tmp/update'],
  ])('rejects %s in updateServerUrl', (_name, value) => {
    withTemp((root) => {
      const profile = profileDir(root)
      const serialized = typeof value === 'string' ? value : JSON.stringify(value)
      writePatch(join(profile, 'cordis.patch.yml'), `- id: lepal-services\n  config:\n    updateServerUrl: ${serialized}\n`)
      expect(() => readLePalRuntimeUpdateServerUrl(profile, true)).toThrow('desktop update:')
    })
  })

  it('repoints the packaged generic feed while keeping its release, target, and channel path', () => {
    withTemp((root) => {
      writeFileSync(join(root, 'app-update.yml'), [
        'provider: generic',
        'url: https://old.example.com/dsh-desk/0123456789abcdef0123456789abcdef/feeds/win-x64/',
        'channel: stable',
        'updaterCacheDirName: lepal-updater',
        '',
      ].join('\n'))
      expect(resolveLePalRuntimeUpdateFeedUrl(root, 'https://updates.example.com'))
        .toBe('https://updates.example.com/dsh-desk/0123456789abcdef0123456789abcdef/feeds/win-x64/')
    })
  })

  it('skips the feed override when updates are disabled and rejects a non-generic package config', () => {
    withTemp((root) => {
      expect(resolveLePalRuntimeUpdateFeedUrl(root, 'https://updates.example.com')).toBeUndefined()
      writeFileSync(join(root, 'app-update.yml'), 'provider: s3\nurl: https://old.example.com/\n')
      expect(() => resolveLePalRuntimeUpdateFeedUrl(root, 'https://updates.example.com'))
        .toThrow('generic feed')
    })
  })

  it('moves the mandatory-update policy origin and allows the new origin for policy pages and login', () => {
    expect(applyLePalRuntimeUpdatePolicy(POLICY, 'https://updates.example.com')).toEqual({
      ...POLICY,
      origin: 'https://updates.example.com',
      allowedPageOrigins: ['https://old.example.com', 'https://updates.example.com'],
      allowedAuthOrigins: ['https://old.example.com', 'https://updates.example.com'],
    })
    expect(applyLePalRuntimeUpdatePolicy(undefined, 'https://updates.example.com')).toBeUndefined()
    expect(applyLePalRuntimeUpdatePolicy({
      ...POLICY,
      authentication: 'anonymous',
      allowedAuthOrigins: [],
    }, 'https://updates.example.com')).toMatchObject({
      origin: 'https://updates.example.com',
      allowedAuthOrigins: [],
    })
  })
})
