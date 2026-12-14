import { Context } from '@deepseek-ai/cordis'
import { describe, expect, it, vi } from 'vitest'
import * as plugin from '../src/client/index.ts'

describe('LePal changelog registration', () => {
  it('registers one Settings section with bundled locale copy', async () => {
    const register = vi.fn(() => () => {})
    const ctx = new Context()
    ctx.provide('locale', { register: () => () => {}, bind: () => (key: string) => key } as never)
    ctx.provide('slots', { inject: (_name: string, install: () => unknown) => install(), register } as never)
    plugin.apply(ctx)
    expect(register).toHaveBeenCalledWith(expect.objectContaining({
      name: 'settings.section', id: 'changelog', order: 90, locale: 'changelog',
    }), expect.any(Function))
  })
})
