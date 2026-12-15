/** Asynchronous skill-creator generation and draft refinement for the create wizard. */

import { randomUUID } from 'node:crypto'
import {
  BlockAssembler,
  createUserMessage,
  type GenerateOptions,
  type LlmRuntime,
  type ReasoningEffortId,
} from '@deepseek-ai/dsh-llm'
import { AI_CLASSIFICATION_CATEGORIES, normalizeAiCategory } from './category-catalog.ts'
import { fixedCategory } from './categories.ts'
import { skillBody } from './files.ts'

declare module '@deepseek-ai/dsh-llm' {
  interface LlmRequestPurposeMap {
    'skill-explorer-create': true
  }
}

/** Draft fields submitted back for refinement. */
export interface SkillDraftInput {
  readonly name: string
  readonly description: string
  readonly whenToUse?: string
  readonly content: string
  readonly category: string
}

/** One generated skill draft with its category provenance. */
export interface SkillDraft extends SkillDraftInput {
  readonly categorySource: 'fixed' | 'llm' | 'other'
}

/** Input for one initial generation or refinement job. */
export interface CreateGenerationInput {
  readonly prompt?: string
  readonly draft?: SkillDraftInput
  readonly instruction?: string
}

/** Lifecycle of one create-generation task. */
export type CreateGenerationStatus = 'running' | 'completed' | 'failed' | 'cancelled'

/** Coarse stage reported while the creator model works. */
export type CreateGenerationStage = 'analyzing' | 'generating' | 'validating' | 'completed'

/** Polled create-generation state. */
export interface CreateGenerationSnapshot {
  readonly id: string
  readonly status: CreateGenerationStatus
  readonly stage: CreateGenerationStage
  readonly draft?: SkillDraft
  readonly error?: string
}

/** Bounds and model controls for create generation. */
export interface CreateGenerationConfig {
  readonly timeoutMs: number
  readonly ttlMs: number
  readonly maxInputBytes: number
  readonly maxOutputTokens: number
  readonly maxContentBytes: number
}

/** Host services used by the create-generation task. */
export interface CreateGenerationDeps {
  readonly config: CreateGenerationConfig
  readonly llm: () => LlmRuntime | undefined
  readonly route: () => { readonly provider: string; readonly model: string; readonly reasoningEffort?: ReasoningEffortId } | undefined
  readonly instructions: () => Promise<string>
}

interface CreateJob {
  readonly id: string
  readonly input: CreateGenerationInput
  readonly controller: AbortController
  status: CreateGenerationStatus
  stage: CreateGenerationStage
  draft?: SkillDraft
  error?: string
  timer?: NodeJS.Timeout
}

const CREATE_OUTPUT_SCHEMA = `Return exactly one JSON object and no surrounding prose:
{
  "name": "lowercase-hyphenated skill name",
  "description": "what the skill does and when to use it",
  "whenToUse": "optional short trigger guidance",
  "category": "one exact id from allowedCategories",
  "content": "complete SKILL.md body without frontmatter"
}

The name must match ^[a-z0-9]+(?:-[a-z0-9]+)*$ and be at most 64 characters. Content must be a complete, concise skill body. Never invent, translate, or rename an allowed category id; use "other" when none applies. Do not invoke tools, run scripts, or ask follow-up questions.`

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function text(value: unknown, max: number): string {
  return typeof value === 'string' ? value.slice(0, max) : ''
}

function jsonObject(source: string): unknown {
  const start = source.indexOf('{')
  const end = source.lastIndexOf('}')
  if (start < 0 || end <= start) throw new Error('skill-creator returned no JSON object')
  try {
    return JSON.parse(source.slice(start, end + 1))
  } catch { throw new Error('skill-creator returned invalid JSON') }
}

function draftInput(value: unknown): SkillDraftInput {
  if (!record(value)) throw new Error('draft is required')
  const name = text(value.name, 64).trim()
  const description = text(value.description, 4_000).trim()
  const whenToUse = typeof value.whenToUse === 'string' ? value.whenToUse.trim() : ''
  const content = typeof value.content === 'string' ? value.content : ''
  const category = text(value.category, 64).trim()
  if (name === '' || description === '' || content.trim() === '') {
    throw new Error('draft name, description, and content are required')
  }
  return {
    name,
    description,
    ...(whenToUse === '' ? {} : { whenToUse }),
    content,
    category,
  }
}

function parseDraft(value: unknown, maxContentBytes: number): SkillDraft {
  if (!record(value)) throw new Error('skill-creator did not return a JSON object')
  const name = text(value.name, 128).trim()
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/u.test(name) || name.length > 64) {
    throw new Error('skill-creator returned an invalid skill name')
  }
  const description = text(value.description, 4_000).trim()
  if (description === '') throw new Error('skill-creator returned an empty description')
  const content = skillBody(typeof value.content === 'string' ? value.content : '').trim()
  if (content === '') throw new Error('skill-creator returned empty content')
  if (Buffer.byteLength(content) > maxContentBytes) throw new Error('skill-creator content is too large')
  const fixed = fixedCategory(name)
  const classified = normalizeAiCategory(typeof value.category === 'string' ? value.category : undefined)
  const category = fixed ?? classified.category
  const categorySource = fixed !== undefined ? 'fixed' : classified.source
  return {
    name,
    description,
    ...(typeof value.whenToUse === 'string' && value.whenToUse.trim() !== ''
      ? { whenToUse: value.whenToUse.trim().slice(0, 4_000) }
      : {}),
    content,
    category,
    categorySource,
  }
}

/** In-memory create-generation tasks owned by one plugin instance. */
export class SkillCreateService {
  private readonly jobs = new Map<string, CreateJob>()
  private instructionsCache: Promise<string> | undefined

  /** @param deps - model resolution, creator instructions, and validated bounds. */
  constructor(private readonly deps: CreateGenerationDeps) {}

  /**
   * Start one initial generation or refinement task.
   * @param input - prompt, or a draft plus refinement instruction.
   * @returns the initial running snapshot.
   * @throws Error when the request is empty, malformed, or exceeds the input bound.
   */
  start(input: CreateGenerationInput): CreateGenerationSnapshot {
    const prompt = input.prompt?.trim() ?? ''
    const instruction = input.instruction?.trim() ?? ''
    let normalized: CreateGenerationInput
    let bytes: number
    if (input.draft === undefined) {
      if (prompt === '') throw new Error('describe what the skill should do')
      const user = JSON.stringify({
        task: 'generate',
        request: prompt,
        allowedCategories: AI_CLASSIFICATION_CATEGORIES,
      })
      bytes = Buffer.byteLength(user)
      normalized = { prompt }
    } else {
      if (instruction === '') throw new Error('add requirements to refine the draft')
      const draft = draftInput(input.draft)
      const user = JSON.stringify({
        task: 'refine',
        request: instruction,
        currentDraft: draft,
        allowedCategories: AI_CLASSIFICATION_CATEGORIES,
      })
      bytes = Buffer.byteLength(user)
      normalized = { draft, instruction }
    }
    if (bytes > this.deps.config.maxInputBytes) throw new Error('create request is too large')
    const job: CreateJob = {
      id: randomUUID(),
      input: normalized,
      controller: new AbortController(),
      status: 'running',
      stage: 'analyzing',
    }
    this.jobs.set(job.id, job)
    job.timer = setTimeout(() => {
      job.controller.abort()
      this.jobs.delete(job.id)
    }, this.deps.config.ttlMs)
    job.timer.unref()
    void this.run(job)
    return this.snapshot(job)
  }

  /**
   * Read one create task.
   * @param id - task identifier.
   * @returns current state, or undefined when unknown or expired.
   */
  status(id: string): CreateGenerationSnapshot | undefined {
    const job = this.jobs.get(id)
    return job === undefined ? undefined : this.snapshot(job)
  }

  /**
   * Cancel one running create task.
   * @param id - task identifier.
   * @returns true when the task existed.
   */
  cancel(id: string): boolean {
    const job = this.jobs.get(id)
    if (job === undefined) return false
    if (job.status === 'running') {
      job.status = 'cancelled'
      job.controller.abort()
    }
    if (job.timer !== undefined) clearTimeout(job.timer)
    this.jobs.delete(id)
    return true
  }

  /** Abort active jobs and forget their inputs when the plugin unloads. */
  dispose(): void {
    for (const job of this.jobs.values()) {
      job.controller.abort()
      if (job.timer !== undefined) clearTimeout(job.timer)
    }
    this.jobs.clear()
  }

  private snapshot(job: CreateJob): CreateGenerationSnapshot {
    return {
      id: job.id,
      status: job.status,
      stage: job.stage,
      ...(job.draft === undefined ? {} : { draft: job.draft }),
      ...(job.error === undefined ? {} : { error: job.error }),
    }
  }

  private async run(job: CreateJob): Promise<void> {
    try {
      const llm = this.deps.llm()
      if (llm === undefined) throw new Error('model service is unavailable')
      const route = this.deps.route()
      if (route === undefined) throw new Error('configure a default model before generating skills')
      this.instructionsCache ??= this.deps.instructions()
      const creator = await this.instructionsCache
      const user = JSON.stringify(job.input.draft === undefined
        ? {
          task: 'generate',
          request: job.input.prompt,
          allowedCategories: AI_CLASSIFICATION_CATEGORIES,
        }
        : {
          task: 'refine',
          request: job.input.instruction,
          currentDraft: job.input.draft,
          allowedCategories: AI_CLASSIFICATION_CATEGORIES,
        })
      if (Buffer.byteLength(creator) + Buffer.byteLength(user) > this.deps.config.maxInputBytes) {
        throw new Error('create request is too large')
      }
      job.stage = 'generating'
      const signal = AbortSignal.any([
        job.controller.signal,
        AbortSignal.timeout(this.deps.config.timeoutMs),
      ])
      const call = await llm.prepareCall({
        provider: route.provider,
        model: route.model,
        ...(route.reasoningEffort === undefined ? {} : { reasoningEffort: route.reasoningEffort }),
        maxTokens: this.deps.config.maxOutputTokens,
      }, signal)
      const options: GenerateOptions = {
        ...call.config,
        messages: [createUserMessage({
          content: [{ type: 'text', text: user }],
          source: { kind: 'user' },
        })],
        system: `${creator}\n\n## Draft output contract\n\n${CREATE_OUTPUT_SCHEMA}`,
        purpose: 'skill-explorer-create',
        signal,
      }
      const assembler = new BlockAssembler()
      for await (const chunk of call.stream(options)) assembler.push(chunk)
      if (assembler.finish.kind !== 'stop') throw new Error(`skill-creator finished with ${assembler.finish.kind}`)
      job.stage = 'validating'
      const response = assembler.blocks()
        .flatMap(block => block.type === 'text' ? [block.text] : [])
        .join('\n')
      job.draft = parseDraft(jsonObject(response), this.deps.config.maxContentBytes)
      job.stage = 'completed'
      if (job.status === 'running') job.status = 'completed'
    } catch (error) {
      if (job.status === 'cancelled') return
      job.status = 'failed'
      job.error = error instanceof Error ? error.message : 'skill generation failed'
    }
  }
}
