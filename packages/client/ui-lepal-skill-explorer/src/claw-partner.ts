/** Fixed-root ClawPartner discovery and create-only import through the archive pipeline. */

import { readdir, readFile, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, dirname, join, relative, resolve, sep } from 'node:path'
import { scanRoot, type ExplorerSkill } from './collect.ts'
import {
  exportSkillArchive,
  parseSkillSource,
  readImportSource,
  SkillFileError,
  type ImportSourceInput,
} from './files.ts'

const MAX_PREVIEW_FILES = 200

/** ClawPartner candidates and the Host directory that supplied them. */
export interface ClawPartnerList {
  readonly root: string
  readonly skills: ExplorerSkill[]
}

/** One file included in a ClawPartner preview. */
export interface ClawPartnerPreviewFile {
  readonly path: string
  readonly size: number
}

/** Read-only ClawPartner detail shown before import. */
export interface ClawPartnerPreview {
  readonly name: string
  readonly description: string
  readonly whenToUse?: string
  readonly path: string
  readonly content: string
  readonly files: readonly ClawPartnerPreviewFile[]
  readonly truncated: boolean
}

/**
 * Return the external ClawPartner skill root, independently of DSH_HOME.
 * @returns absolute path to the default ClawPartner workspace's skill directory.
 */
export function clawPartnerSkillsRoot(): string {
  return join(homedir(), '.pal', 'workspaces', 'default', 'skills')
}

/**
 * List directory bundles and flat Markdown skills under a ClawPartner root.
 * @param root - Host-owned source directory.
 * @returns sorted valid candidates; a missing root or an invalid entry produces no row for that path.
 */
export async function listClawPartnerSkills(root: string): Promise<ClawPartnerList> {
  const sourceRoot = resolve(root)
  const skills = await scanRoot({ key: 'clawpartner', path: sourceRoot, rank: 0, writable: false })
  return { root: sourceRoot, skills: skills.sort((left, right) => left.name.localeCompare(right.name)) }
}

/** List bounded file metadata without following links inside one candidate bundle. */
async function previewFiles(path: string, sourceRoot: string): Promise<{ files: ClawPartnerPreviewFile[]; truncated: boolean }> {
  const relativePath = relative(resolve(sourceRoot), resolve(path))
  const bundle = basename(path) === 'SKILL.md' && relativePath.split(sep).length > 1
    ? dirname(path)
    : undefined
  if (bundle === undefined) {
    const info = await stat(path)
    return { files: [{ path: basename(path), size: info.size }], truncated: false }
  }
  const files: ClawPartnerPreviewFile[] = []
  const pending = [bundle]
  while (pending.length > 0) {
    const directory = pending.shift()
    if (directory === undefined) continue
    const entries = await readdir(directory, { withFileTypes: true })
    for (const entry of entries) {
      if (entry.isSymbolicLink()) continue
      const file = join(directory, entry.name)
      if (entry.isDirectory()) {
        pending.push(file)
        continue
      }
      if (!entry.isFile()) continue
      if (files.length >= MAX_PREVIEW_FILES) return { files, truncated: true }
      const relativePath = relative(bundle, file).split(sep).join('/')
      files.push({ path: relativePath, size: (await stat(file)).size })
    }
  }
  return {
    files: files.sort((left, right) => left.path === 'SKILL.md'
      ? -1
      : right.path === 'SKILL.md'
        ? 1
        : left.path.localeCompare(right.path)),
    truncated: false,
  }
}

/**
 * Read one ClawPartner candidate after revalidating the current scan.
 * @param input - Fixed source root and the candidate name and path from the list.
 * @returns instruction body and bounded bundle file metadata.
 * @throws SkillFileError when the candidate is stale, malformed, or unreadable.
 */
export async function readClawPartnerSkill(input: {
  readonly sourceRoot: string
  readonly name: string
  readonly path: string
}): Promise<ClawPartnerPreview> {
  const { skills } = await listClawPartnerSkills(input.sourceRoot)
  const skill = skills.find(candidate => candidate.name === input.name && candidate.path === input.path)
  if (skill?.path !== input.path) throw new SkillFileError('ClawPartner skill is no longer current')
  const parsed = parseSkillSource(await readFile(skill.path, 'utf8'))
  const files = await previewFiles(skill.path, input.sourceRoot)
  return {
    name: skill.name,
    description: skill.description,
    ...(skill.whenToUse === undefined ? {} : { whenToUse: skill.whenToUse }),
    path: skill.path,
    content: parsed.body,
    ...files,
  }
}

/** One selected ClawPartner candidate identified by name and Host-verified path. */
export interface ClawPartnerSelection {
  readonly name: string
  readonly path: string
}

/**
 * Build the bounded import source for one selected ClawPartner batch.
 * Each candidate is rescanned before its archive is merged under its skill name.
 * @param input - Fixed source root and selected candidate identities.
 * @returns browser-compatible file payload for review and import.
 * @throws SkillFileError when the selection is empty, duplicated, or no longer current.
 */
export async function clawPartnerSourceForSelection(input: {
  readonly sourceRoot: string
  readonly selections: readonly ClawPartnerSelection[]
}): Promise<ImportSourceInput> {
  if (input.selections.length === 0) throw new SkillFileError('select at least one ClawPartner skill')
  const { skills } = await listClawPartnerSkills(input.sourceRoot)
  const seenNames = new Set<string>()
  const files: Record<string, string> = {}
  for (const selection of input.selections) {
    if (seenNames.has(selection.name)) throw new SkillFileError('duplicate ClawPartner selection')
    seenNames.add(selection.name)
    const skill = skills.find(candidate => candidate.name === selection.name && candidate.path === selection.path)
    if (skill?.path !== selection.path) throw new SkillFileError('ClawPartner skill is no longer current')
    const archive = await exportSkillArchive({ name: skill.name, path: skill.path })
    const expanded = readImportSource({ archive: Buffer.from(archive).toString('base64') })
    for (const [path, bytes] of Object.entries(expanded)) {
      files[path] = Buffer.from(bytes).toString('base64')
    }
  }
  return { files }
}
