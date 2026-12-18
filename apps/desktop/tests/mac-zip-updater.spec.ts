import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ app: { getPath: vi.fn() } }))
vi.mock('electron-updater', () => ({ AppUpdater: class { readonly mocked = true } }))
vi.mock('electron-updater/out/providers/Provider.js', () => ({ findFile: vi.fn() }))

const { MacZipUpdater, macAppBundlePath } = await import('../src/updates/mac-zip/updater.ts')

describe('unsigned macOS ZIP updater', () => {
  it('derives the application bundle from the running executable', () => {
    expect(macAppBundlePath('/Applications/LePal.app/Contents/MacOS/LePal')).toBe('/Applications/LePal.app')
    expect(macAppBundlePath('/Users/test/Applications/LePal.app/Contents/MacOS/LePal'))
      .toBe('/Users/test/Applications/LePal.app')
    expect(() => macAppBundlePath('/tmp/LePal')).toThrow('not inside a macOS application bundle')
  })

  it('refuses installation before a ZIP target is prepared', () => {
    const updater = new MacZipUpdater()
    expect(() => updater.quitAndInstall()).toThrow('not prepared')
  })
})
