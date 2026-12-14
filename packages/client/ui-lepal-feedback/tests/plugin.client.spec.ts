import { Context } from '@deepseek-ai/cordis'
import { describe, expect, it, vi } from 'vitest'
import * as plugin from '../src/client/index.ts'

describe('LePal feedback configuration', () => {
  it('defaults to the LePal collection form', () => {
    expect(plugin.Config({}).url).toBe('https://infocol.paas.cmbchina.com/web/collectionDown.html?colId=0ffd5926-5bb7-44f5-aa20-40f50cf6adb3')
  })

  it('rejects a non-HTTPS destination before registering the entry', async () => {
    const ctx = new Context()
    ctx.provide('locale', { register: () => () => {}, bind: () => () => 'Feedback' } as never)
    ctx.provide('slots', { inject: vi.fn() } as never)
    await expect(async () => { plugin.apply(ctx, { url: 'http://insecure.example' }) }).rejects.toThrow(/https/u)
  })
})
