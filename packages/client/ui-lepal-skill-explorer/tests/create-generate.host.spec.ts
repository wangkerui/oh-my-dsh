/** Host-side skill-creator generation validates drafts, bounds input, and supports refinement. */
import { Context } from '@deepseek-ai/cordis'
import LlmRuntime, { LlmAdapter } from '@deepseek-ai/dsh-llm'
import type { GenerateOptions, LlmResolvedModelInfo, StreamChunk } from '@deepseek-ai/dsh-llm'
import { onTestFinished, expect, it } from 'vitest'
import { SkillCreateService, type CreateGenerationConfig } from '../src/create-generate.ts'

const CONFIG: CreateGenerationConfig = {
  timeoutMs: 2_000,
  ttlMs: 10_000,
  maxInputBytes: 16_384,
  maxOutputTokens: 1_024,
  maxContentBytes: 16_384,
}

class CreateAdapter extends LlmAdapter {
  readonly requests: GenerateOptions[] = []

  constructor(private readonly responses: readonly string[], private readonly hang = false) {
    super()
  }

  override resolveModel(provider: string, model: string): Promise<LlmResolvedModelInfo> {
    return Promise.resolve({ provider, id: model, name: model })
  }

  override async * stream(options: GenerateOptions): AsyncIterable<StreamChunk> {
    this.requests.push(options)
    if (this.hang) {
      await new Promise<never>((_resolve, reject) => {
        const signal = options.signal
        if (signal === undefined) throw new Error('expected create signal')
        const abort = (): void => {
          reject(signal.reason instanceof Error ? signal.reason : new Error('create cancelled'))
        }
        if (signal.aborted) abort()
        else signal.addEventListener('abort', abort, { once: true })
      })
    }
    yield { type: 'block-start', index: 0, blockType: 'text' }
    yield { type: 'text-delta', index: 0, text: this.responses[this.requests.length - 1] ?? '{}' }
    yield { type: 'finish', reason: { kind: 'stop' } }
  }
}

function response(name: string, category = 'data'): string {
  return JSON.stringify({
    name,
    description: 'A generated skill',
    whenToUse: 'For generated work',
    category,
    content: '# Generated\n\n## Workflow\n\n1. Act.\n',
  })
}

async function service(responses: readonly string[], hang = false): Promise<{
  ctx: Context
  adapter: CreateAdapter
  create: SkillCreateService
}> {
  const ctx = new Context()
  onTestFinished(() => ctx.fiber.dispose())
  await ctx.plugin(LlmRuntime)
  const adapter = new CreateAdapter(responses, hang)
  ctx.llm.registerAdapter(['create-route'], adapter)
  const create = new SkillCreateService({
    config: CONFIG,
    llm: () => ctx.llm,
    route: () => ({ provider: 'create-route', model: 'create-model' }),
    instructions: () => Promise.resolve('Use the bundled skill-creator rules.'),
  })
  onTestFinished(() => { create.dispose() })
  return { ctx, adapter, create }
}

function userText(options: GenerateOptions | undefined): string {
  return options?.messages
    .flatMap(message => message.content)
    .flatMap(block => block.type === 'text' ? [block.text] : [])
    .join('\n') ?? ''
}

it('generates a draft and refines it through the same creator contract', async () => {
  const { adapter, create } = await service([response('generated-skill'), response('skill-helper')])
  const initial = create.start({ prompt: 'Summarize customer interviews' })
  expect(initial).toMatchObject({ status: 'running', stage: 'analyzing' })
  await expect.poll(() => create.status(initial.id)?.status).toBe('completed')
  const first = create.status(initial.id)?.draft
  expect(first).toMatchObject({
    name: 'generated-skill', category: 'data', categorySource: 'llm',
  })
  expect(adapter.requests[0]?.system).toContain('Use the bundled skill-creator rules.')
  expect(adapter.requests[0]?.purpose).toBe('skill-explorer-create')
  expect(userText(adapter.requests[0])).toContain('Summarize customer interviews')

  const refined = create.start({
    draft: {
      name: first!.name,
      description: first!.description,
      content: first!.content,
      category: first!.category,
    },
    instruction: 'Add a priority table',
  })
  await expect.poll(() => create.status(refined.id)?.status).toBe('completed')
  expect(create.status(refined.id)?.draft).toMatchObject({
    name: 'skill-helper', category: 'meta', categorySource: 'fixed',
  })
  expect(userText(adapter.requests[1])).toContain('Add a priority table')
  expect(userText(adapter.requests[1])).toContain('currentDraft')
})

it('maps an invented category to other and rejects an invalid generated name', async () => {
  const { create } = await service([response('generated-skill', 'invented'), response('Invalid Name')])
  const accepted = create.start({ prompt: 'Generate a skill' })
  await expect.poll(() => create.status(accepted.id)?.status).toBe('completed')
  expect(create.status(accepted.id)?.draft).toMatchObject({ category: 'other', categorySource: 'other' })

  const rejected = create.start({ prompt: 'Generate another skill' })
  await expect.poll(() => create.status(rejected.id)?.status).toBe('failed')
  expect(create.status(rejected.id)?.error).toContain('invalid skill name')
})

it('cancels and forgets a running generation', async () => {
  const { create } = await service([], true)
  const started = create.start({ prompt: 'Hang until cancelled' })
  expect(create.cancel(started.id)).toBe(true)
  expect(create.status(started.id)).toBeUndefined()
})
