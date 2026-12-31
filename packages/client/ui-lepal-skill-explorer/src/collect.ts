/** Read-only skill discovery for the LePal Skill Explorer. */

import type { Dirent } from 'node:fs'
import { readdir, readFile, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { parse as parseYaml } from 'yaml'
import type { SkillSummary } from '@deepseek-ai/dsh-skill'
import {
  categoryRank,
  resolveCategory,
  type CategoryOverrideReader,
  type SkillCategorySource,
} from './categories.ts'
import type { SkillReviewRecord, SkillReviewReader, SkillReviewSummary } from './reviews.ts'
import { scannedSkillRoots, type SkillRoot } from './skill-roots.ts'

/** One row sent to the panel. */
export interface ExplorerSkill {
  readonly name: string
  readonly description: string
  readonly whenToUse?: string
  readonly provider?: string
  readonly source: string
  readonly path?: string
  readonly rank: number
  readonly modelInvocable: boolean
  readonly userInvocable: boolean
  readonly writable: boolean
  readonly category: string
  readonly categorySource: SkillCategorySource
  readonly review?: SkillReviewSummary
}

/** One source group. */
export interface ExplorerGroup {
  readonly key: string
  readonly title: string
  readonly skills: ExplorerSkill[]
}

/** Registry surface needed by collection. */
export interface RegistryReader {
  snapshot(options: { cwd?: string }): Promise<{ skills: readonly SkillSummary[]; complete: boolean }>
}

const RANKS: Record<string, number> = {
  'project-dsh': 100,
  'project-agents': 200,
  runtime: 250,
  custom: 300,
  'user-dsh': 400,
  'user-agents': 500,
  bundled: 600,
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

interface ParsedFrontmatter {
  readonly name: string
  readonly description: string
  readonly whenToUse?: string
  readonly modelInvocable: boolean
  readonly userInvocable: boolean
  readonly category?: string
}

function frontmatter(source: string): ParsedFrontmatter | undefined {
  const match = /^---\r?\n([\s\S]*?)\r?\n---/u.exec(source)
  if (match === null) return undefined
  let parsed: unknown
  try { parsed = parseYaml(match[1] ?? '') } catch { return undefined }
  if (!record(parsed) || typeof parsed.name !== 'string' || typeof parsed.description !== 'string') return undefined
  return {
    name: parsed.name,
    description: parsed.description,
    ...(typeof parsed.whenToUse === 'string' ? { whenToUse: parsed.whenToUse } : {}),
    modelInvocable: parsed['disable-model-invocation'] !== true,
    userInvocable: parsed['user-invocable'] !== false,
    ...(typeof parsed.category === 'string' && parsed.category.trim() !== '' ? { category: parsed.category } : {}),
  }
}

async function readRootSkill(root: SkillRoot, entry: Dirent): Promise<ExplorerSkill | undefined> {
  let path: string | undefined
  if (entry.isDirectory()) path = join(root.path, entry.name, 'SKILL.md')
  else if (entry.isFile() && entry.name.endsWith('.md')) path = join(root.path, entry.name)
  if (path === undefined) return undefined
  if (!(await stat(path)).isFile()) return undefined
  const parsed = frontmatter(await readFile(path, 'utf8'))
  if (parsed === undefined) return undefined
  const resolved = resolveCategory(parsed.category)
  return {
    ...parsed,
    ...resolved,
    source: root.key,
    path,
    rank: root.rank,
    modelInvocable: parsed.modelInvocable,
    userInvocable: parsed.userInvocable,
    writable: root.writable,
  }
}

/**
 * Scan immediate directory bundles and flat Markdown files under one root.
 * @param root - Source metadata and whether its entries are writable.
 * @returns valid entries with readable frontmatter; unreadable roots and entries are omitted.
 */
export async function scanRoot(root: SkillRoot): Promise<ExplorerSkill[]> {
  let entries
  try { entries = await readdir(root.path, { withFileTypes: true }) } catch { return [] }
  const skills: ExplorerSkill[] = []
  for (const entry of entries) {
    let skill: ExplorerSkill | undefined
    try {
      skill = await readRootSkill(root, entry)
    } catch (error) {
      // One unreadable skill must not hide the rest of the root.
      void error
    }
    if (skill !== undefined) skills.push(skill)
  }
  return skills
}

/**
 * Collect registry and filesystem skills, resolving duplicate names by source rank.
 * @param skills - registry snapshot reader.
 * @param cwd - Workspace whose project roots should be scanned.
 * @param categories - read-only category overrides.
 * @param reviews - durable per-skill review state.
 * @returns grouped skills and registry completeness.
 */
export async function collectSkills(
  skills: RegistryReader,
  cwd?: string,
  categories?: CategoryOverrideReader,
  reviews?: SkillReviewReader,
): Promise<{ groups: ExplorerGroup[]; complete: boolean }> {
  const snapshot = await skills.snapshot(cwd === undefined ? {} : { cwd })
  const overrides = categories === undefined ? {} : await categories.read()
  const selected = new Map<string, ExplorerSkill>()
  for (const skill of snapshot.skills) {
    const rank = RANKS[skill.source] ?? 900
    const resolved = resolveCategory(undefined, overrides[skill.name])
    selected.set(skill.name, {
      name: skill.name,
      description: skill.description,
      ...(skill.whenToUse === undefined ? {} : { whenToUse: skill.whenToUse }),
      provider: skill.provider,
      source: skill.source,
      ...(skill.path === undefined ? {} : { path: skill.path }),
      rank,
      modelInvocable: skill.invocation.modelInvocable,
      userInvocable: skill.invocation.userInvocable,
      writable: false,
      ...resolved,
    })
  }
  const roots = scannedSkillRoots(cwd)
  const scanned = (await Promise.all(roots.map(scanRoot))).flat()
  const reviewStates = reviews === undefined ? {} : await reviews.read()
  const reviewOf = (path: string | undefined): SkillReviewSummary | undefined => {
    if (path === undefined) return undefined
    const record: SkillReviewRecord | undefined = reviewStates[path]
    if (record === undefined) return undefined
    return {
      status: record.status,
      reviewedAt: record.reviewedAt,
      ...(record.verdict === undefined ? {} : { verdict: record.verdict }),
      ...(record.summary === undefined ? {} : { summary: record.summary }),
      ...(record.findings === undefined ? {} : { findings: record.findings }),
      ...(record.message === undefined ? {} : { message: record.message }),
    }
  }
  for (const skill of scanned) {
    const current = selected.get(skill.name)
    const reviewed = reviewOf(skill.path)
    const withReview = reviewed === undefined ? skill : { ...skill, review: reviewed }
    if (current === undefined || skill.rank <= current.rank) selected.set(skill.name, withReview)
  }
  const grouped = new Map<string, ExplorerSkill[]>()
  for (const skill of selected.values()) {
    const list = grouped.get(skill.category) ?? []
    list.push(skill)
    grouped.set(skill.category, list)
  }
  const groups = [...grouped.entries()]
    .sort(([left], [right]) => categoryRank(left) - categoryRank(right) || left.localeCompare(right))
    .map(([key, entries]) => ({
      key,
      title: key,
      skills: entries.sort((left, right) => left.name.localeCompare(right.name)),
    }))
  return { groups, complete: snapshot.complete }
}

/**
 * Find one collected skill by name.
 * @param skills - registry snapshot reader.
 * @param cwd - Workspace whose project roots should be scanned.
 * @param name - resolved skill name.
 * @returns the matching skill, if any.
 */
export async function readExplorerSkill(skills: RegistryReader, cwd: string | undefined, name: string): Promise<ExplorerSkill | undefined> {
  const { groups } = await collectSkills(skills, cwd)
  return groups.flatMap(group => group.skills).find(skill => skill.name === name)
}
