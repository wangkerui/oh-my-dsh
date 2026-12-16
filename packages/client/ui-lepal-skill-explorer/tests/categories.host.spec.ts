/** Usage classification applies fixed name rules, explicit overrides, and a durable read-only store. */
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  META_CATEGORY,
  OFFICE_CATEGORY,
  SkillCategoryOverrides,
  UNCLASSIFIED_CATEGORY,
  categoryOverridePath,
  categoryRank,
  fixedCategory,
  normalizeCategory,
  resolveCategory,
} from '../src/categories.ts'
import { normalizeAiCategory } from '../src/category-catalog.ts'

let root = ''
let file = ''

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'lepal-skill-categories-'))
  file = join(root, 'skill-explorer', 'categories.json')
})

afterEach(async () => {
  await rm(root, { recursive: true, force: true })
})

describe('skill usage categories', () => {
  it('derives fixed categories from names and lets explicit choices win', () => {
    expect(fixedCategory('skill-creator')).toBe(META_CATEGORY)
    expect(fixedCategory('personalized-pages')).toBe(META_CATEGORY)
    expect(fixedCategory('official-plugins')).toBe(META_CATEGORY)
    expect(fixedCategory('PERSONALIZED-PAGES')).toBe(META_CATEGORY)
    expect(fixedCategory('OFFICE-docs')).toBe(OFFICE_CATEGORY)
    expect(fixedCategory('weekly-report')).toBeUndefined()
    expect(resolveCategory('skill-creator')).toEqual({ category: META_CATEGORY, categorySource: 'fixed' })
    expect(resolveCategory('weekly-report')).toEqual({
      category: UNCLASSIFIED_CATEGORY,
      categorySource: 'unclassified',
    })
    expect(resolveCategory('skill-creator', '团队工具')).toEqual({
      category: '团队工具',
      categorySource: 'explicit',
    })
    expect(resolveCategory('weekly-report', undefined, '效率协作')).toEqual({
      category: '效率协作',
      categorySource: 'explicit',
    })
    expect(normalizeCategory('  客户洞察  ')).toBe('客户洞察')
    expect(() => normalizeCategory('   ')).toThrow('category is required')
    expect(() => normalizeCategory('x'.repeat(65))).toThrow('category is too long')
    expect(() => normalizeCategory('bad\ncategory')).toThrow('category contains an invalid character')
    expect(normalizeAiCategory('data')).toEqual({ category: 'data', source: 'llm' })
    expect(normalizeAiCategory('DATA')).toEqual({ category: 'data', source: 'llm' })
    expect(normalizeAiCategory('invented')).toEqual({ category: 'other', source: 'other' })
    expect(normalizeAiCategory(undefined)).toEqual({ category: 'other', source: 'other' })
    expect(['meta', 'other', 'automation', 'office', 'research', 'data'].sort((left, right) => categoryRank(left) - categoryRank(right)))
      .toEqual(['data', 'research', 'office', 'automation', 'other', 'meta'])
  })

  it('persists serialized overrides and clears one without discarding siblings', async () => {
    const store = new SkillCategoryOverrides(file)
    await expect(store.read()).resolves.toEqual({})
    await Promise.all([
      store.set('one', '数据分析'),
      store.set('two', '效率协作'),
    ])
    await store.set('two', '通用办公')
    await expect(store.read()).resolves.toEqual({ one: '数据分析', two: '通用办公' })
    await store.set('one', null)
    await expect(store.read()).resolves.toEqual({ two: '通用办公' })
    const body = JSON.parse(await readFile(file, 'utf8')) as { version: number; categories: Record<string, string> }
    expect(body).toEqual({ version: 1, categories: { two: '通用办公' } })
  })

  it('rejects a corrupt override file and resolves the default path from the Harness home', async () => {
    await mkdir(join(root, 'skill-explorer'), { recursive: true })
    await writeFile(file, '{not json', 'utf8')
    await expect(new SkillCategoryOverrides(file).read()).rejects.toThrow('invalid JSON')
    const previous = process.env.DSH_HOME
    process.env.DSH_HOME = root
    try {
      expect(categoryOverridePath()).toBe(join(root, 'skill-explorer', 'categories.json'))
    } finally {
      if (previous === undefined) delete process.env.DSH_HOME
      else process.env.DSH_HOME = previous
    }
  })
})
