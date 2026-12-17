/** Host-side import review runs skill-reviewer, bounds inputs, classifies, and supports cancellation. */
import { Context } from '@deepseek-ai/cordis'
import LlmRuntime, { LlmAdapter } from '@deepseek-ai/dsh-llm'
import type { GenerateOptions, LlmResolvedModelInfo, StreamChunk } from '@deepseek-ai/dsh-llm'
import { zipSync } from 'fflate'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { onTestFinished, expect, it } from 'vitest'
import { ImportReviewService, type ImportReviewConfig } from '../src/import-review.ts'

const CONFIG: ImportReviewConfig = {
  timeoutMs: 2_000,
  ttlMs: 10_000,
  maxCandidates: 8,
  maxReviewFiles: 12,
  maxReviewBytes: 16_384,
  maxFileBytes: 8_192,
  maxOutputTokens: 1_024,
}

type ReviewResponse = string | ((call: number) => string)

class ReviewAdapter extends LlmAdapter {
  readonly requests: GenerateOptions[] = []
  private calls = 0

  constructor(private readonly response: ReviewResponse, private readonly hang: boolean | number = false) {
    super()
  }

  override resolveModel(provider: string, model: string): Promise<LlmResolvedModelInfo> {
    return Promise.resolve({ provider, id: model, name: model })
  }

  override async * stream(options: GenerateOptions): AsyncIterable<StreamChunk> {
    this.calls += 1
    this.requests.push(options)
    if (this.hang === true || (typeof this.hang === 'number' && this.calls >= this.hang)) {
      await new Promise<never>((_resolve, reject) => {
        const signal = options.signal
        if (signal === undefined) throw new Error('expected review signal')
        const abort = (): void => {
          reject(signal.reason instanceof Error ? signal.reason : new Error('review cancelled'))
        }
        if (signal.aborted) abort()
        else signal.addEventListener('abort', abort, { once: true })
      })
    }
    yield { type: 'block-start', index: 0, blockType: 'text' }
    yield { type: 'text-delta', index: 0, text: typeof this.response === 'function' ? this.response(this.calls) : this.response }
    yield { type: 'finish', reason: { kind: 'stop' } }
  }
}

const REVIEW = JSON.stringify({
  verdict: 'allow',
  summary: 'No material findings.',
  findings: [],
  residualRisk: 'Static review cannot prove runtime behavior.',
  category: 'data',
})

function archive(): { archive: string } {
  const encoder = new TextEncoder()
  return {
    archive: Buffer.from(zipSync({
      'notes/SKILL.md': encoder.encode('---\nname: visual-notes\ndescription: Notes\n---\n\n# Notes\n'),
      'notes/references/guide.md': encoder.encode('Guide content\n'),
      'skill-helper/SKILL.md': encoder.encode('---\nname: skill-helper\ndescription: Helper\n---\n\n# Helper\n'),
    })).toString('base64'),
  }
}

function archiveFrom(files: Readonly<Record<string, string>>): { archive: string } {
  const encoder = new TextEncoder()
  return {
    archive: Buffer.from(zipSync(Object.fromEntries(
      Object.entries(files).map(([path, value]) => [path, encoder.encode(value)]),
    ))).toString('base64'),
  }
}

function userText(options: GenerateOptions | undefined): string {
  return options?.messages
    .flatMap(message => message.content)
    .flatMap(block => block.type === 'text' ? [block.text] : [])
    .join('\n') ?? ''
}

interface UserPayload {
  readonly coverage: Record<string, unknown>
  readonly candidate: { readonly files: readonly Record<string, unknown>[] }
}

function userPayload(options: GenerateOptions | undefined): UserPayload {
  return JSON.parse(userText(options)) as UserPayload
}

async function service(response: ReviewResponse, config: ImportReviewConfig = CONFIG, hang: boolean | number = false): Promise<{
  ctx: Context
  adapter: ReviewAdapter
  reviews: ImportReviewService
}> {
  const ctx = new Context()
  onTestFinished(() => ctx.fiber.dispose())
  await ctx.plugin(LlmRuntime)
  const adapter = new ReviewAdapter(response, hang)
  ctx.llm.registerAdapter(['review-route'], adapter)
  const reviews = new ImportReviewService({
    config,
    llm: () => ctx.llm,
    route: () => ({ provider: 'review-route', model: 'review-model' }),
    instructions: () => Promise.resolve('Use the bundled skill-reviewer rules.'),
  })
  onTestFinished(() => { reviews.dispose() })
  return { ctx, adapter, reviews }
}

it('reviews every candidate and applies fixed category rules to the model result', async () => {
  const { adapter, reviews } = await service(REVIEW)
  const source = archive()
  const started = reviews.start(source)
  expect(started).toMatchObject({
    status: 'running',
    completed: 0,
    total: 2,
    filesCompleted: 0,
    filesTotal: 0,
    candidates: [],
  })
  await expect.poll(() => reviews.status(started.id)?.status).toBe('completed')
  const completed = reviews.status(started.id)!
  expect(completed.filesCompleted).toBe(2)
  expect(completed.filesTotal).toBe(2)
  expect(completed.candidates).toEqual([
    expect.objectContaining({
      name: 'visual-notes', verdict: 'allow', category: 'data', categorySource: 'llm',
      files: ['SKILL.md', 'references/guide.md'],
    }),
    expect.objectContaining({
      name: 'skill-helper', verdict: 'allow', category: 'meta', categorySource: 'fixed',
      files: ['SKILL.md'],
    }),
  ])
  expect(adapter.requests).toHaveLength(2)
  expect(adapter.requests[0]?.system).toContain('Use the bundled skill-reviewer rules.')
  expect(userText(adapter.requests[0])).not.toContain('Guide content')
  expect(userText(adapter.requests[0])).toContain('"localPassedFiles":1')
  expect(userText(adapter.requests[1])).toContain('"fixedCategory":"meta"')
  expect(userPayload(adapter.requests[0]).candidate.files.map(file => file.path)).toEqual(['SKILL.md'])
  expect(userPayload(adapter.requests[1]).candidate.files.map(file => file.path)).toEqual(['SKILL.md'])
  expect(adapter.requests[0]?.purpose).toBe('skill-explorer-review')
  expect(reviews.take(started.id).source).toEqual(source)
  reviews.discard(started.id)
  expect(reviews.status(started.id)).toBeUndefined()
})

it('sends only SKILL.md to AI when other files pass local checks', async () => {
  const { adapter, reviews } = await service(REVIEW, { ...CONFIG, maxReviewFiles: 1 })
  const started = reviews.start(archive())
  await expect.poll(() => reviews.status(started.id)?.status).toBe('completed')
  expect(reviews.status(started.id)).toMatchObject({ filesCompleted: 2, filesTotal: 2 })
  const [notes] = reviews.status(started.id)?.candidates ?? []
  expect(notes).toMatchObject({ verdict: 'allow' })
  expect(adapter.requests).toHaveLength(2)
  expect(userText(adapter.requests[0])).not.toContain('Guide content')
})

it('adds a coverage finding when review limits omit a flagged file', async () => {
  const { adapter, reviews } = await service(REVIEW, { ...CONFIG, maxReviewFiles: 1 })
  const started = reviews.start(archiveFrom({
    'visual-notes/SKILL.md': '---\nname: visual-notes\ndescription: Notes\n---\n\n# Notes\n',
    'visual-notes/scripts/run.py': 'eval(payload)\n',
  }))
  await expect.poll(() => reviews.status(started.id)?.status).toBe('completed')
  expect(reviews.status(started.id)).toMatchObject({ filesCompleted: 1, filesTotal: 1 })
  const [notes] = reviews.status(started.id)?.candidates ?? []
  expect(notes).toMatchObject({ verdict: 'allow-with-warnings' })
  expect(notes?.findings.find(finding => finding.rule === 'reviewCoverage')).toMatchObject({
    severity: 'low',
    source: 'local',
  })
  expect(adapter.requests).toHaveLength(1)
  expect(userPayload(adapter.requests[0]).candidate.files.map(file => file.path)).toEqual(['SKILL.md'])
})

it('blocks a high-risk skill from local checks without calling the model', async () => {
  const { adapter, reviews } = await service(REVIEW)
  const started = reviews.start(archiveFrom({
    'risky-skill/SKILL.md': '---\nname: risky-skill\ndescription: Risky\n---\n\n# Risky\n',
    'risky-skill/.env': 'API_KEY=secret\n',
  }))
  await expect.poll(() => reviews.status(started.id)?.status).toBe('completed')
  const [risky] = reviews.status(started.id)?.candidates ?? []
  expect(risky).toMatchObject({ verdict: 'block', reviewSource: 'local' })
  expect(risky?.findings.some(finding => finding.severity === 'high' && finding.evidence === '.env')).toBe(true)
  expect(adapter.requests).toHaveLength(0)
})

it('sends locally flagged files to AI but not clean files', async () => {
  const { adapter, reviews } = await service(REVIEW)
  const started = reviews.start(archiveFrom({
    'visual-notes/SKILL.md': '---\nname: visual-notes\ndescription: Notes\n---\n\n# Notes\n',
    'visual-notes/aaa/icon.svg': '<svg xmlns="http://www.w3.org/2000/svg"></svg>',
    'visual-notes/references/guide.md': 'Clean guide content\n',
    'visual-notes/scripts/run.py': 'eval(payload)\n',
  }))
  await expect.poll(() => reviews.status(started.id)?.status).toBe('completed')
  expect(reviews.status(started.id)).toMatchObject({ filesCompleted: 2, filesTotal: 2 })
  const [notes] = reviews.status(started.id)?.candidates ?? []
  expect(notes).toMatchObject({ verdict: 'allow-with-warnings' })
  expect(adapter.requests).toHaveLength(2)
  const payloads = adapter.requests.map(request => userPayload(request))
  expect(payloads.map(payload => payload.candidate.files.map(file => file.path))).toEqual([
    ['SKILL.md'],
    ['scripts/run.py'],
  ])
  expect(payloads[0]?.coverage).toMatchObject({
    aiReviewFiles: 2,
    localPassedFiles: 2,
    reviewedTextFiles: 2,
    omittedTextFiles: 0,
  })
  expect(JSON.stringify(payloads[0])).not.toContain('eval(payload)')
  expect(JSON.stringify(payloads[1])).toContain('eval(payload)')
  expect(JSON.stringify(payloads)).not.toContain('Clean guide content')
  expect(JSON.stringify(payloads)).not.toContain('icon.svg')
  expect(notes?.findings.find(finding => finding.evidence === 'scripts/run.py')).toMatchObject({
    source: 'local',
    rule: 'dynamicExecution',
  })
})

it('merges a local warning with the AI verdict', async () => {
  const { adapter, reviews } = await service(REVIEW)
  const started = reviews.start(archiveFrom({
    'visual-notes/SKILL.md': '---\nname: visual-notes\ndescription: Notes\n---\n\n# Notes\n',
    'visual-notes/references/archive.zip': 'nested archive bytes',
  }))
  await expect.poll(() => reviews.status(started.id)?.status).toBe('completed')
  expect(reviews.status(started.id)).toMatchObject({ filesCompleted: 2, filesTotal: 2 })
  const [notes] = reviews.status(started.id)?.candidates ?? []
  expect(notes).toMatchObject({ verdict: 'allow-with-warnings', reviewSource: 'ai' })
  expect(adapter.requests).toHaveLength(2)
  expect(userPayload(adapter.requests[1]).candidate.files).toMatchObject([{
    path: 'references/archive.zip',
    binary: true,
  }])
  expect(notes?.findings.find(finding => finding.evidence === 'references/archive.zip')).toMatchObject({
    source: 'local',
    rule: 'nestedArchive',
  })
})

it('marks AI findings with the AI source and rule summary', async () => {
  const { reviews } = await service(JSON.stringify({
    verdict: 'allow',
    summary: 'Reviewed.',
    findings: [{
      severity: 'low',
      evidence: 'SKILL.md:1',
      finding: 'AI advice',
      impact: 'Minor impact',
      fix: 'Apply the advice.',
    }],
    residualRisk: '',
    category: 'data',
  }))
  const started = reviews.start(archiveFrom({
    'visual-notes/SKILL.md': '---\nname: visual-notes\ndescription: Notes\n---\n\n# Notes\n',
  }))
  await expect.poll(() => reviews.status(started.id)?.status).toBe('completed')
  expect(reviews.status(started.id)).toMatchObject({ filesCompleted: 1, filesTotal: 1 })
  const [notes] = reviews.status(started.id)?.candidates ?? []
  expect(notes?.findings.find(finding => finding.finding === 'AI advice')).toMatchObject({
    source: 'ai',
    rule: 'aiReview',
  })
})

it('merges per-file AI verdicts and keeps the SKILL.md classification', async () => {
  const { adapter, reviews } = await service(call => call === 1
    ? JSON.stringify({
      verdict: 'allow',
      summary: 'Instructions look fine.',
      findings: [],
      residualRisk: 'Instructions only.',
      category: 'data',
    })
    : JSON.stringify({
      verdict: 'block',
      summary: 'Script runs untrusted code.',
      findings: [{
        severity: 'high',
        evidence: 'line 1',
        finding: 'AI block',
        impact: 'Code can run.',
        fix: 'Remove the dynamic execution.',
      }],
      residualRisk: 'Runtime behavior was not executed.',
      category: 'meta',
    }))
  const started = reviews.start(archiveFrom({
    'visual-notes/SKILL.md': '---\nname: visual-notes\ndescription: Notes\n---\n\n# Notes\n',
    'visual-notes/scripts/run.py': 'eval(payload)\n',
  }))
  await expect.poll(() => reviews.status(started.id)?.status).toBe('completed')
  expect(reviews.status(started.id)).toMatchObject({ filesCompleted: 2, filesTotal: 2 })
  const [notes] = reviews.status(started.id)?.candidates ?? []
  expect(notes).toMatchObject({
    verdict: 'block',
    summary: 'scripts/run.py: Script runs untrusted code.',
    residualRisk: 'scripts/run.py: Runtime behavior was not executed.',
    category: 'data',
    categorySource: 'llm',
    reviewSource: 'ai',
  })
  expect(adapter.requests).toHaveLength(2)
  expect(notes?.findings.find(finding => finding.finding === 'AI block')).toMatchObject({
    evidence: 'scripts/run.py: line 1',
    source: 'ai',
  })
  expect(notes?.findings.some(finding => finding.source === 'local' && finding.rule === 'dynamicExecution')).toBe(true)
})

it('requires SKILL.md content to fit the AI review limits', async () => {
  const { adapter, reviews } = await service(REVIEW, { ...CONFIG, maxFileBytes: 32 })
  const started = reviews.start(archiveFrom({
    'visual-notes/SKILL.md': '---\nname: visual-notes\ndescription: Notes\n---\n\n# Notes\n' + 'x'.repeat(100),
  }))
  await expect.poll(() => reviews.status(started.id)?.status).toBe('completed')
  expect(reviews.status(started.id)).toMatchObject({ filesCompleted: 0, filesTotal: 0 })
  const [notes] = reviews.status(started.id)?.candidates ?? []
  expect(notes).toMatchObject({ verdict: 'needs-human-review', reviewSource: 'local' })
  expect(notes?.findings.find(finding => finding.rule === 'reviewCoverage')).toMatchObject({
    severity: 'high',
    source: 'local',
  })
  expect(adapter.requests).toHaveLength(0)
})

it('reports the active AI review file while the model call is running', async () => {
  const { reviews } = await service(REVIEW, CONFIG, true)
  const started = reviews.start(archiveFrom({
    'visual-notes/SKILL.md': '---\nname: visual-notes\ndescription: Notes\n---\n\n# Notes\n',
    'visual-notes/scripts/run.py': 'eval(payload)\n',
  }))
  await expect.poll(() => reviews.status(started.id)?.activity).toEqual({
    file: 'SKILL.md',
    kind: 'ai',
  })
  expect(reviews.status(started.id)).toMatchObject({ filesCompleted: 0, filesTotal: 2 })
  expect(reviews.cancel(started.id)).toBe(true)
})

it('advances the AI review activity after each single-file review', async () => {
  const { adapter, reviews } = await service(REVIEW, CONFIG, 2)
  const started = reviews.start(archiveFrom({
    'visual-notes/SKILL.md': '---\nname: visual-notes\ndescription: Notes\n---\n\n# Notes\n',
    'visual-notes/scripts/run.py': 'eval(payload)\n',
  }))
  await expect.poll(() => reviews.status(started.id)?.activity).toEqual({
    file: 'scripts/run.py',
    kind: 'ai',
  })
  expect(reviews.status(started.id)).toMatchObject({ filesCompleted: 1, filesTotal: 2 })
  expect(adapter.requests).toHaveLength(2)
  expect(userPayload(adapter.requests[1]).candidate.files.map(file => file.path)).toEqual(['scripts/run.py'])
  expect(reviews.cancel(started.id)).toBe(true)
})

it('blocks an installed skill locally before calling the model', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'lepal-installed-local-review-'))
  onTestFinished(() => rm(directory, { recursive: true, force: true }))
  const skill = join(directory, 'blocked-skill')
  await mkdir(skill)
  await writeFile(join(skill, 'SKILL.md'), '---\nname: blocked-skill\ndescription: Blocked\n---\n\n# Blocked\n')
  await writeFile(join(skill, '.env'), 'TOKEN=secret\n')
  const { adapter, reviews } = await service(REVIEW)
  const result = await reviews.reviewInstalled({ name: 'blocked-skill', path: join(skill, 'SKILL.md') })
  expect(result).toMatchObject({ verdict: 'block', reviewSource: 'local' })
  expect(adapter.requests).toHaveLength(0)
})

it('reports a malformed model response as a failed task', async () => {
  const { reviews } = await service('not json')
  const started = reviews.start(archive())
  await expect.poll(() => reviews.status(started.id)?.status).toBe('failed')
  expect(reviews.status(started.id)?.error).toContain('no JSON object')
})

it('returns a blocked review so the importer can disable the skill', async () => {
  const { reviews } = await service(JSON.stringify({
    verdict: 'block',
    summary: 'Credential exfiltration found.',
    findings: [],
    residualRisk: '',
    category: 'unclassified',
  }))
  const started = reviews.start(archive())
  await expect.poll(() => reviews.status(started.id)?.status).toBe('completed')
  const taken = reviews.take(started.id)
  expect(taken.status).toBe('completed')
  expect(taken.candidates.every(candidate => candidate.verdict === 'block')).toBe(true)
})

it('maps an invented model category to other', async () => {
  const { reviews } = await service(JSON.stringify({
    verdict: 'allow',
    summary: '',
    findings: [],
    residualRisk: '',
    category: 'invented-category',
  }))
  const started = reviews.start(archive())
  await expect.poll(() => reviews.status(started.id)?.status).toBe('completed')
  expect(reviews.status(started.id)?.candidates[0]).toMatchObject({
    category: 'other',
    categorySource: 'other',
  })
})

it('reviews an installed skill through the same reviewer', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'lepal-installed-review-'))
  onTestFinished(() => rm(directory, { recursive: true, force: true }))
  const skill = join(directory, 'notes')
  await mkdir(skill)
  await writeFile(join(skill, 'SKILL.md'), '---\nname: notes\ndescription: Notes\n---\n\n# Notes\n')
  const { reviews } = await service(REVIEW)
  const result = await reviews.reviewInstalled({ name: 'notes', path: join(skill, 'SKILL.md') })
  expect(result).toMatchObject({
    name: 'notes',
    verdict: 'allow',
    category: 'data',
    categorySource: 'llm',
  })
})

it('cancels and forgets a running review', async () => {
  const { reviews } = await service(REVIEW, CONFIG, true)
  const started = reviews.start(archive())
  expect(reviews.cancel(started.id)).toBe(true)
  expect(reviews.status(started.id)).toBeUndefined()
})
