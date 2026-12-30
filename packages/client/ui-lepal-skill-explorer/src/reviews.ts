/** Durable AI-review state and content digests that gate skill enablement. */

import { createHash } from 'node:crypto'
import { mkdir, readFile, readdir, stat } from 'node:fs/promises'
import { basename, dirname, join, resolve } from 'node:path'
import { writeFileAtomic } from '@deepseek-ai/dsh-atomic-write'
import { MAX_SKILL_BUNDLE_BYTES, MAX_SKILL_BUNDLE_ENTRIES } from './bundle-limits.ts'
import type { ImportReviewFinding, ImportReviewVerdict } from './import-review.ts'
import { dshHomePath } from './skill-roots.ts'

/** Review lifecycle persisted for one writable skill. */
export type SkillReviewStatus = 'approved' | 'rejected' | 'error' | 'skipped' | 'pending'

/** Durable review state keyed by the absolute instruction path. */
export interface SkillReviewRecord {
  readonly status: SkillReviewStatus
  readonly digest: string
  readonly reviewedAt: string
  readonly verdict?: ImportReviewVerdict
  readonly summary?: string
  readonly findings?: readonly ImportReviewFinding[]
  readonly message?: string
}

/** Review state projected to the browser; the content digest stays Host-owned. */
export interface SkillReviewSummary {
  readonly status: SkillReviewStatus
  readonly reviewedAt: string
  readonly verdict?: ImportReviewVerdict
  readonly summary?: string
  readonly findings?: readonly ImportReviewFinding[]
  readonly message?: string
}

/** Read access to persisted review state. */
export interface SkillReviewReader {
  read(): Promise<Readonly<Record<string, SkillReviewRecord>>>
}

const VERSION = 1
const MAX_FINDINGS = 30
const REVIEW_STATUSES = new Set<SkillReviewStatus>(['approved', 'rejected', 'error', 'skipped', 'pending'])
const REVIEW_VERDICTS = new Set<ImportReviewVerdict>(['allow', 'allow-with-warnings', 'block', 'needs-human-review'])

interface ReviewFile {
  readonly version: number
  readonly reviews: Record<string, SkillReviewRecord>
}

/**
 * Host-owned path for durable review state.
 * @returns review file path under the Harness home.
 */
export function reviewStatePath(): string {
  return join(dshHomePath(), 'skill-explorer', 'reviews.json')
}

function string(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined
}

function parseFinding(value: unknown): ImportReviewFinding {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new Error('skill review state is invalid')
  const finding = value as Record<string, unknown>
  const severity = finding.severity
  if (severity !== 'high' && severity !== 'medium' && severity !== 'low' && severity !== 'info') {
    throw new Error('skill review state is invalid')
  }
  const evidence = string(finding.evidence)
  const text = string(finding.finding)
  const impact = string(finding.impact)
  const fix = string(finding.fix)
  if (evidence === undefined || text === undefined || impact === undefined || fix === undefined) {
    throw new Error('skill review state is invalid')
  }
  const rawSource = finding.source
  if (rawSource !== undefined && rawSource !== 'local' && rawSource !== 'ai') {
    throw new Error('skill review state is invalid')
  }
  const source = rawSource === 'local' ? 'local' : 'ai'
  const rawRule = string(finding.rule)
  let rule: string
  if (rawRule === undefined || rawRule.trim() === '') rule = source === 'ai' ? 'aiReview' : 'localCheck'
  else rule = rawRule.slice(0, 64)
  return { severity, evidence, finding: text, impact, fix, source, rule }
}

function parseRecord(value: unknown): SkillReviewRecord {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new Error('skill review state is invalid')
  const record = value as Record<string, unknown>
  const status = record.status
  const digest = string(record.digest)
  const reviewedAt = string(record.reviewedAt)
  if (!REVIEW_STATUSES.has(status as SkillReviewStatus) || digest === undefined || !/^[a-f0-9]{64}$/u.test(digest)
    || reviewedAt === undefined) {
    throw new Error('skill review state is invalid')
  }
  const verdict = record.verdict
  if (verdict !== undefined && !REVIEW_VERDICTS.has(verdict as ImportReviewVerdict)) {
    throw new Error('skill review state is invalid')
  }
  const findings = record.findings
  if (findings !== undefined && !Array.isArray(findings)) throw new Error('skill review state is invalid')
  const summary = string(record.summary)
  const message = string(record.message)
  return {
    status: status as SkillReviewStatus,
    digest,
    reviewedAt,
    ...(verdict === undefined ? {} : { verdict: verdict as ImportReviewVerdict }),
    ...(summary === undefined ? {} : { summary }),
    ...(findings === undefined ? {} : { findings: findings.slice(0, MAX_FINDINGS).map(parseFinding) }),
    ...(message === undefined ? {} : { message }),
  }
}

/** Serialized JSON review records with atomic, private writes. */
export class SkillReviewStates implements SkillReviewReader {
  private queue: Promise<unknown> = Promise.resolve()

  /** @param path - review state file; tests inject a temporary file. */
  constructor(private readonly path = reviewStatePath()) {}

  /**
   * Read all review records.
   * @returns absolute instruction path to review state; an absent file is empty.
   * @throws Error when the file is corrupt or belongs to an unknown schema version.
   */
  read(): Promise<Readonly<Record<string, SkillReviewRecord>>> {
    return this.serialize(() => this.readFile())
  }

  /**
   * Replace one skill's review state.
   * @param path - instruction file path.
   * @param record - new durable review state.
   */
  set(path: string, record: SkillReviewRecord): Promise<void> {
    return this.serialize(async () => {
      const reviews = await this.readFile()
      reviews[resolve(path)] = {
        ...record,
        ...(record.findings === undefined ? {} : { findings: record.findings.slice(0, MAX_FINDINGS) }),
      }
      await this.writeFile(reviews)
    })
  }

  /**
   * Mark an already tracked skill as needing review after its content changed.
   * @param path - instruction file path.
   * @param message - user-facing reason.
   * @returns true when a prior review record existed.
   */
  invalidate(path: string, message: string): Promise<boolean> {
    return this.serialize(async () => {
      const reviews = await this.readFile()
      const key = resolve(path)
      const current = reviews[key]
      if (current === undefined) return false
      reviews[key] = {
        status: 'pending',
        digest: current.digest,
        reviewedAt: new Date().toISOString(),
        message,
      }
      await this.writeFile(reviews)
      return true
    })
  }

  /**
   * Forget one skill's review state.
   * @param path - instruction file path.
   */
  remove(path: string): Promise<void> {
    return this.serialize(async () => {
      const reviews = await this.readFile()
      const key = resolve(path)
      await this.writeFile(Object.fromEntries(Object.entries(reviews).filter(([name]) => name !== key)))
    })
  }

  /* jscpd:ignore-start -- each owned JSON state file validates its own schema and reports its own error copy. */
  private async readFile(): Promise<Record<string, SkillReviewRecord>> {
    let source: string
    try {
      source = await readFile(this.path, 'utf8')
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return {}
      throw error
    }
    let parsed: unknown
    try { parsed = JSON.parse(source) } catch { throw new Error('skill review state contains invalid JSON') }
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      throw new Error('skill review state is invalid')
    }
    const file = parsed as Record<string, unknown>
    if (file.version !== VERSION || typeof file.reviews !== 'object' || file.reviews === null || Array.isArray(file.reviews)) {
      throw new Error('skill review state is invalid')
    }
    const reviews: Record<string, SkillReviewRecord> = {}
    for (const [key, value] of Object.entries(file.reviews)) reviews[resolve(key)] = parseRecord(value)
    return reviews
  }
  /* jscpd:ignore-end */

  /* jscpd:ignore-start -- each owned JSON state file validates its own schema and reports its own error copy. */
  private async writeFile(reviews: Record<string, SkillReviewRecord>): Promise<void> {
    await mkdir(dirname(this.path), { recursive: true })
    const body: ReviewFile = { version: VERSION, reviews }
    await writeFileAtomic(this.path, `${JSON.stringify(body, null, 2)}\n`, { mode: 0o600, dirMode: 0o700 })
  }

  private serialize<T>(operation: () => Promise<T>): Promise<T> {
    const next = this.queue.then(operation, operation)
    this.queue = next.then(() => undefined, () => undefined)
    return next
  }
  /* jscpd:ignore-end */
}

/** Strip UI-owned frontmatter keys so toggling or recategorizing does not invalidate a review. */
function normalizedSkillSource(bytes: Uint8Array): Uint8Array {
  const source = Buffer.from(bytes).toString('utf8')
  const match = /^---\r?\n([\s\S]*?)\r?\n---/u.exec(source)
  if (match === null) return bytes
  const lines = (match[1] ?? '').split(/\r?\n/u)
    .filter(line => !/^(?:category|disable-model-invocation)\s*:/u.test(line))
  return Buffer.from(`---\n${lines.join('\n')}\n---${source.slice(match[0].length)}`)
}

function digestFiles(files: ReadonlyArray<{ readonly path: string; readonly bytes: Uint8Array }>, skillPath: string): string {
  const hash = createHash('sha256')
  for (const file of [...files].sort((left, right) => left.path.localeCompare(right.path))) {
    const bytes = file.path === skillPath ? normalizedSkillSource(file.bytes) : file.bytes
    hash.update(file.path)
    hash.update('\0')
    hash.update(String(bytes.byteLength))
    hash.update('\0')
    hash.update(bytes)
  }
  return hash.digest('hex')
}

/**
 * Hash a writable skill's reviewed content, ignoring only category and enable-state frontmatter.
 * @param skillFile - directory bundle's SKILL.md or a flat Markdown skill.
 * @returns SHA-256 over sorted relative paths and file bytes.
 * @throws Error when the bundle exceeds the review file-count or byte bound.
 */
export async function digestSkillAt(skillFile: string): Promise<string> {
  const target = resolve(skillFile)
  const info = await stat(target)
  if (!info.isFile()) throw new Error('skill instruction path is not a file')
  if (basename(target) !== 'SKILL.md') {
    return digestFiles([{ path: basename(target), bytes: await readFile(target) }], basename(target))
  }
  const root = dirname(target)
  const files: Array<{ path: string; bytes: Uint8Array }> = []
  let total = 0
  const walk = async (directory: string, prefix: string): Promise<void> => {
    const entries = await readdir(directory, { withFileTypes: true })
    entries.sort((left, right) => left.name.localeCompare(right.name))
    for (const entry of entries) {
      if (entry.isSymbolicLink()) continue
      const path = prefix === '' ? entry.name : `${prefix}/${entry.name}`
      const absolute = join(directory, entry.name)
      if (entry.isDirectory()) {
        await walk(absolute, path)
        continue
      }
      if (!entry.isFile()) continue
      const bytes = await readFile(absolute)
      total += bytes.byteLength
      if (files.length + 1 > MAX_SKILL_BUNDLE_ENTRIES || total > MAX_SKILL_BUNDLE_BYTES) {
        throw new Error('skill is too large to review')
      }
      files.push({ path, bytes })
    }
  }
  await walk(root, '')
  return digestFiles(files, 'SKILL.md')
}
