/** Skill usage classification, fixed name rules, and read-only overrides. */

import { mkdir, readFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { writeFileAtomic } from '@deepseek-ai/dsh-atomic-write'
import { AI_CLASSIFICATION_IDS } from './category-catalog.ts'
import { dshHomePath } from './skill-roots.ts'

export {
  META_CATEGORY,
  OFFICE_CATEGORY,
  OTHER_CATEGORY,
  UNCLASSIFIED_CATEGORY,
} from './category-catalog.ts'

import {
  META_CATEGORY,
  OFFICE_CATEGORY,
  UNCLASSIFIED_CATEGORY,
} from './category-catalog.ts'

/** Where the displayed category came from. */
export type SkillCategorySource = 'fixed' | 'explicit' | 'unclassified'

/** One resolved category. */
export interface ResolvedCategory {
  readonly category: string
  readonly categorySource: SkillCategorySource
}

/** Read access to read-only skill classification overrides. */
export interface CategoryOverrideReader {
  read(): Promise<Readonly<Record<string, string>>>
}

const VERSION = 1
const MAX_CATEGORY_LENGTH = 64

/**
 * Fixed usage categories derived from a skill name.
 * @param name - resolved skill name.
 * @returns the fixed category, or undefined for an ordinary name.
 */
export function fixedCategory(name: string): string | undefined {
  const normalized = name.toLowerCase()
  if (normalized.startsWith('skill-') || normalized === 'personalized-pages' || normalized === 'official-plugins') return META_CATEGORY
  if (normalized.startsWith('office')) return OFFICE_CATEGORY
  return undefined
}

/**
 * Validate and trim one explicit category label.
 * @param value - category label entered by a user or returned by classification.
 * @returns the trimmed label.
 * @throws Error when the label is empty, too long, or contains a control character.
 */
export function normalizeCategory(value: string): string {
  const category = value.trim()
  if (category === '') throw new Error('category is required')
  if (category.length > MAX_CATEGORY_LENGTH) throw new Error('category is too long')
  if (/[\u0000-\u001f\u007f]/u.test(category)) throw new Error('category contains an invalid character')
  return category
}

/**
 * Resolve one skill's category; an explicit choice outranks the fixed name rule.
 * @param name - resolved skill name.
 * @param explicit - category stored in the skill's frontmatter.
 * @param override - category stored for a read-only provider skill.
 * @returns the accepted category and its provenance.
 */
export function resolveCategory(name: string, explicit?: string, override?: string): ResolvedCategory {
  if (override !== undefined) return { category: normalizeCategory(override), categorySource: 'explicit' }
  if (explicit !== undefined && explicit.trim() !== '') return { category: normalizeCategory(explicit), categorySource: 'explicit' }
  const fixed = fixedCategory(name)
  if (fixed !== undefined) return { category: fixed, categorySource: 'fixed' }
  return { category: UNCLASSIFIED_CATEGORY, categorySource: 'unclassified' }
}

/**
 * Rank the fixed AI categories before custom labels and the legacy unclassified bucket.
 * @param category - category key.
 * @returns sort rank.
 */
export function categoryRank(category: string): number {
  const index = AI_CLASSIFICATION_IDS.indexOf(category)
  if (index >= 0) return index
  if (category === UNCLASSIFIED_CATEGORY) return AI_CLASSIFICATION_IDS.length + 1
  return AI_CLASSIFICATION_IDS.length
}

/**
 * Host-owned path for read-only skill classification overrides.
 * @returns override file path under the Harness home.
 */
export function categoryOverridePath(): string {
  return join(dshHomePath(), 'skill-explorer', 'categories.json')
}

interface OverrideFile {
  readonly version: number
  readonly categories: Record<string, string>
}

/** Serialized JSON overrides for skills whose source files must stay unchanged. */
export class SkillCategoryOverrides implements CategoryOverrideReader {
  private queue: Promise<unknown> = Promise.resolve()

  /** @param path - override file path; tests inject a temporary file. */
  constructor(private readonly path = categoryOverridePath()) {}

  /**
   * Read all current overrides.
   * @returns skill name to category labels; an absent file is empty.
   * @throws Error when the file is corrupt or belongs to an unknown schema version.
   */
  read(): Promise<Readonly<Record<string, string>>> {
    return this.serialize(() => this.readFile())
  }

  /**
   * Set or clear one read-only skill's category.
   * @param name - resolved skill name.
   * @param category - explicit category, or null to return to automatic classification.
   */
  set(name: string, category: string | null): Promise<void> {
    return this.serialize(async () => {
      const categories = new Map(Object.entries(await this.readFile()))
      if (category === null) categories.delete(name)
      else categories.set(name, normalizeCategory(category))
      await mkdir(dirname(this.path), { recursive: true })
      const body: OverrideFile = { version: VERSION, categories: Object.fromEntries(categories) }
      await writeFileAtomic(this.path, `${JSON.stringify(body, null, 2)}\n`, { mode: 0o600, dirMode: 0o700 })
    })
  }

  private async readFile(): Promise<Record<string, string>> {
    let source: string
    try {
      source = await readFile(this.path, 'utf8')
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return {}
      throw error
    }
    let parsed: unknown
    try { parsed = JSON.parse(source) } catch { throw new Error('skill category overrides contain invalid JSON') }
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      throw new Error('skill category overrides are invalid')
    }
    const file = parsed as Record<string, unknown>
    if (file.version !== VERSION || typeof file.categories !== 'object' || file.categories === null || Array.isArray(file.categories)) {
      throw new Error('skill category overrides are invalid')
    }
    const categories: Record<string, string> = {}
    for (const [name, value] of Object.entries(file.categories)) {
      if (typeof value !== 'string') throw new Error('skill category overrides are invalid')
      categories[name] = normalizeCategory(value)
    }
    return categories
  }

  private serialize<T>(operation: () => Promise<T>): Promise<T> {
    const next = this.queue.then(operation, operation)
    this.queue = next.then(() => undefined, () => undefined)
    return next
  }
}
