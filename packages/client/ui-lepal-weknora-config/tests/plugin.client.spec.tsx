// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react'
import { Context } from '@deepseek-ai/cordis'
import { afterEach, describe, expect, it, vi } from 'vitest'
import * as plugin from '../src/client/index.ts'
import { WeknoraConfigPage } from '../src/client/Page.tsx'
import { WeknoraConfigIcon } from '../src/client/Icon.tsx'
import { en, zh } from '../src/client/locales.ts'

afterEach(cleanup)

describe('LePal WeKnora configuration registration', () => {
  it('registers one Settings section and its navigation icon with bundled dictionaries', () => {
    interface RegistrationOptions {
      name: string
      id?: string
      order?: number
      locale?: string
      label?: () => string
      inject?: () => { api: unknown }
    }
    const register = vi.fn((_options: RegistrationOptions, _component: unknown) => () => {})
    const inject = vi.fn((_name: string, install: () => unknown) => install())
    const ctx = new Context()
    ctx.provide('locale', { register: () => () => {}, bind: () => (key: string) => key } as never)
    ctx.provide('slots', { inject, register } as never)
    plugin.apply(ctx)

    expect(inject).toHaveBeenCalledWith('settings.section', expect.any(Function))
    expect(inject).toHaveBeenCalledWith('settings.section.icon', expect.any(Function))
    const section = register.mock.calls.find(call => call[0].name === 'settings.section')
    expect(section).toBeDefined()
    if (section === undefined) throw new Error('settings section was not registered')
    expect(section[0]).toEqual(expect.objectContaining({
      name: 'settings.section',
      id: 'weknora-config',
      order: 80,
      locale: 'weknoraConfig',
    }))
    expect(section[1]).toBe(WeknoraConfigPage)
    expect(typeof section[0].inject?.().api).toBe('object')
    const icon = register.mock.calls.find(call => call[0].name === 'settings.section.icon')
    expect(icon).toBeDefined()
    if (icon === undefined) throw new Error('settings icon was not registered')
    expect(icon[0]).toEqual(expect.objectContaining({
      name: 'settings.section.icon',
      id: 'weknora-config',
      locale: 'weknoraConfig',
    }))
    expect(icon[1]).toBe(WeknoraConfigIcon)
    const view = render(WeknoraConfigIcon({ size: 16, active: false } as never))
    expect(view.container.querySelector('svg')).toBeTruthy()
    expect(section[0].label?.()).toBe('title')
  })

  it('keeps the Chinese and English dictionaries key-for-key', () => {
    expect(Object.keys(zh).sort()).toEqual(Object.keys(en).sort())
  })
})
