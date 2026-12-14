/** Read-only skill discovery for the LePal Skill Explorer. */

import { readdir, readFile, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { parse as parseYaml } from 'yaml'
import type { SkillSummary } from '@deepseek-ai/dsh-skill'
import { projectDirectory } from './files.ts'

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

interface Root {
  readonly key: string
  readonly path: string
  readonly rank: number
  readonly writable: boolean
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function rootsFor(cwd?: string): Root[] {
  const roots: Root[] = []
  if (cwd !== undefined) {
    const project = projectDirectory(cwd)
    roots.push(
      { key: 'project-dsh', path: join(project, '.dsh/skills'), rank: 100, writable: true },
      { key: 'project-agents', path: join(project, '.agents/skills'), rank: 200, writable: true },
    )
  }
  roots.push(
    { key: 'user-dsh', path: join(homedir(), '.lepal/skills'), rank: 400, writable: true },
    { key: 'user-agents', path: join(homedir(), '.agents/skills'), rank: 500, writable: true },
  )
  return roots
}

interface ParsedFrontmatter {
  readonly name: string
  readonly description: string
  readonly whenToUse?: string
  readonly modelInvocable: boolean
  readonly userInvocable: boolean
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
  }
}

/**
 * Scan immediate directory bundles and flat Markdown files under one root.
 * @param root - Source metadata and whether its entries are writable.
 * @returns valid entries with readable frontmatter; unreadable roots and entries are omitted.
 */
export async function scanRoot(root: Root): Promise<ExplorerSkill[]> {
  let entries
  try { entries = await readdir(root.path, { withFileTypes: true }) } catch { return [] }
  const skills: ExplorerSkill[] = []
  for (const entry of entries) {
    let path: string | undefined
    if (entry.isDirectory()) path = join(root.path, entry.name, 'SKILL.md')
    else if (entry.isFile() && entry.name.endsWith('.md')) path = join(root.path, entry.name)
    if (path === undefined) continue
    try {
      if (!(await stat(path)).isFile()) continue
      const parsed = frontmatter(await readFile(path, 'utf8'))
      if (parsed === undefined) continue
      skills.push({
        ...parsed,
        source: root.key,
        path,
        rank: root.rank,
        modelInvocable: parsed.modelInvocable,
        userInvocable: parsed.userInvocable,
        writable: root.writable,
      })
    } catch {
      // One unreadable skill must not hide the rest of the root.
    }
  }
  return skills
}

/** Collect registry and filesystem skills, resolving duplicate names by source rank. */
export async function collectSkills(skills: RegistryReader, cwd?: string): Promise<{ groups: ExplorerGroup[]; complete: boolean }> {
  const snapshot = await skills.snapshot(cwd === undefined ? {} : { cwd })
  const selected = new Map<string, ExplorerSkill>()
  for (const skill of snapshot.skills) {
    const rank = RANKS[skill.source] ?? 900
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
    })
  }
  const roots = rootsFor(cwd)
  const scanned = (await Promise.all(roots.map(scanRoot))).flat()
  for (const skill of scanned) {
    const current = selected.get(skill.name)
    if (current === undefined || skill.rank <= current.rank) selected.set(skill.name, skill)
  }
  const grouped = new Map<string, ExplorerSkill[]>()
  for (const skill of selected.values()) {
    const list = grouped.get(skill.source) ?? []
    list.push(skill)
    grouped.set(skill.source, list)
  }
  const groups = [...grouped.entries()]
    .sort(([left], [right]) => (RANKS[left] ?? 900) - (RANKS[right] ?? 900))
    .map(([key, entries]) => ({
      key,
      title: key,
      skills: entries.sort((left, right) => left.name.localeCompare(right.name)),
    }))
  return { groups, complete: snapshot.complete }
}

/** Find one collected skill by name. */
export async function readExplorerSkill(skills: RegistryReader, cwd: string | undefined, name: string): Promise<ExplorerSkill | undefined> {
  const { groups } = await collectSkills(skills, cwd)
  return groups.flatMap(group => group.skills).find(skill => skill.name === name)
}
