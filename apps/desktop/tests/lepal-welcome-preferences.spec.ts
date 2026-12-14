/** LePal startup reads preferences only; retained account and credential operations stay dormant. */
import { expect, it, vi } from 'vitest'
import { connectDesktopWelcome } from '../src/welcome-backend.ts'

it('reads startup preferences without account, credential, or provider requests', async () => {
  const methods: string[] = []
  const send = vi.fn<NonNullable<Parameters<typeof connectDesktopWelcome>[2]>>(async (_input, init) => {
    const { rpcId, method } = JSON.parse(init!.body as string) as { rpcId: string; method: string }
    methods.push(method)
    const value = method === 'settings/describe'
      ? { namespaces: [
        { ns: 'llm-deepseek', value: { apiKeyEnv: 'CUSTOM_DEEPSEEK_KEY' } },
        { ns: 'locale', value: { preference: 'zh' } },
        { ns: 'ui-theme', value: { preference: 'dark' } },
      ] }
      : undefined
    return Response.json({ type: 'server-response', rpcId, result: { ok: true, value } })
  })

  const backend = connectDesktopWelcome('http://127.0.0.1:19387/', 'dsh-auth-fixture=signed', send)
  await expect(backend.readStartupPreferences()).resolves.toEqual({ localePreference: 'zh', themePreference: 'dark' })
  expect(methods).toEqual(['settings/describe'])
})
