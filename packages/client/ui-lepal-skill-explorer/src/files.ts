/** Guarded skill file operations used by the Skill Explorer write routes. */

import { existsSync } from 'node:fs'
import { mkdir, readFile, readdir, rename, rm, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, dirname, join, relative, resolve, sep } from 'node:path'
import { writeFileAtomic } from '@deepseek-ai/dsh-atomic-write'
import { unzipSync, zipSync } from 'fflate'
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml'

const NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/u
const MAX_ARCHIVE_BYTES = 8 * 1024 * 1024
const MAX_UNPACKED_BYTES = 24 * 1024 * 1024
const MAX_ENTRIES = 300

/** Writable skill root names. */
export type SkillRootName = 'user' | 'project'

/** Error with a stable message safe for the panel. */
export class SkillFileError extends Error {}

/** Nearest Git project root, or the Workspace itself when no `.git` exists. */
export function projectDirectory(cwd: string): string {
  let current = resolve(cwd)
  while (true) {
    if (existsSync(join(current, '.git'))) return current
    const parent = dirname(current)
    if (parent === current) return resolve(cwd)
    current = parent
  }
}

/** Root paths used by create and import. */
export function skillRoots(cwd: string): Record<SkillRootName, string> {
  const home = process.env.DSH_HOME?.trim() || join(homedir(), '.lepal')
  return {
    user: join(home, 'skills'),
    project: join(projectDirectory(cwd), '.dsh', 'skills'),
  }
}

function assertName(name: string): void {
  if (!NAME.test(name) || name.length > 64) throw new SkillFileError('invalid skill name')
}

function assertRoot(root: unknown): SkillRootName {
  if (root !== 'user' && root !== 'project') throw new SkillFileError('invalid skill root')
  return root
}

function isInside(path: string, root: string): boolean {
  const rel = relative(resolve(root), resolve(path))
  return rel !== '' && !rel.startsWith(`..${sep}`) && rel !== '..' && !rel.startsWith('/')
}

function assertWritable(path: string, cwd: string): void {
  const roots = skillRoots(cwd)
  if (!isInside(path, roots.user) && !isInside(path, roots.project)) {
    throw new SkillFileError('skill path is outside the writable roots')
  }
}

/** Frontmatter fields and body from one SKILL.md. */
export interface SkillSource {
  readonly frontmatter: Record<string, unknown>
  readonly body: string
}

/** Parse one SKILL.md, rejecting malformed frontmatter. */
export function parseSkillSource(source: string): SkillSource {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/u.exec(source)
  if (match === null) throw new SkillFileError('missing frontmatter')
  let parsed: unknown
  try { parsed = parseYaml(match[1] ?? '') } catch { throw new SkillFileError('invalid frontmatter') }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new SkillFileError('invalid frontmatter')
  }
  return { frontmatter: parsed as Record<string, unknown>, body: source.slice(match[0].length) }
}

/** Remove a leading YAML frontmatter block from a body the editor may have carried over. */
export function skillBody(source: string): string {
  let body = source
  while (true) {
    const match = /^---\r?\n[\s\S]*?\r?\n---\r?\n?/u.exec(body)
    if (match === null) return body
    body = body.slice(match[0].length)
  }
}

/** Build a complete SKILL.md while preserving the panel's simple fields. */
export function buildSource(input: {
  readonly name: string
  readonly description: string
  readonly whenToUse?: string | undefined
  readonly body: string
  readonly disabled?: boolean
}): string {
  assertName(input.name)
  if (input.description.trim() === '') throw new SkillFileError('description is required')
  if (input.body.trim() === '') throw new SkillFileError('content is required')
  const lines = [
    '---',
    `name: ${input.name}`,
    `description: ${JSON.stringify(input.description.trim())}`,
    ...(input.whenToUse?.trim() ? [`whenToUse: ${JSON.stringify(input.whenToUse.trim())}`] : []),
    ...(input.disabled === true ? ['disable-model-invocation: true'] : []),
    '---',
    '',
    skillBody(input.body).trim(),
    '',
  ]
  return lines.join('\n')
}

/** Build a SKILL.md while preserving all other existing frontmatter fields. */
function buildUpdatedSource(existing: Record<string, unknown>, input: {
  readonly name: string
  readonly description: string
  readonly whenToUse?: string | undefined
  readonly body: string
}): string {
  const frontmatter: Record<string, unknown> = { ...existing, name: input.name, description: input.description }
  if (input.whenToUse?.trim()) frontmatter.whenToUse = input.whenToUse.trim()
  else delete frontmatter.whenToUse
  return `---\n${stringifyYaml(frontmatter).trimEnd()}\n---\n\n${skillBody(input.body).trim()}\n`
}

/** Create a new directory-bundle skill without replacing an existing one. */
export async function createSkill(input: {
  readonly root: SkillRootName
  readonly cwd: string
  readonly name: string
  readonly description: string
  readonly whenToUse?: string | undefined
  readonly body: string
}): Promise<string> {
  assertName(input.name)
  const root = skillRoots(input.cwd)[assertRoot(input.root)]
  await mkdir(root, { recursive: true })
  const directory = join(root, input.name)
  try {
    await mkdir(directory, { recursive: false })
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') throw new SkillFileError('skill already exists')
    throw error
  }
  const path = join(directory, 'SKILL.md')
  try {
    await writeFileAtomic(path, buildSource(input), { mode: 0o644, dirMode: 0o755 })
  } catch (error) {
    await rm(directory, { recursive: true, force: true })
    throw error
  }
  return path
}

/** Update an existing writable SKILL.md, carrying its disabled state forward. */
export async function updateSkill(input: {
  readonly cwd: string
  readonly name: string
  readonly path: string
  readonly description: string
  readonly whenToUse?: string | undefined
  readonly body: string
}): Promise<string> {
  assertName(input.name)
  const path = resolve(input.path)
  assertWritable(path, input.cwd)
  const existing = parseSkillSource(await readFile(path, 'utf8'))
  await writeFileAtomic(path, buildUpdatedSource(existing.frontmatter, input), { mode: 0o644, dirMode: 0o755 })
  return path
}

/** Move a writable skill bundle or flat file into its root's .trash directory. */
export async function trashSkill(input: { readonly cwd: string; readonly path: string }): Promise<string> {
  const path = resolve(input.path)
  assertWritable(path, input.cwd)
  const directory = basename(path) === 'SKILL.md' ? dirname(path) : path
  assertWritable(directory, input.cwd)
  const trash = join(dirname(directory), '.trash')
  await mkdir(trash, { recursive: true })
  const moved = join(trash, `${basename(directory)}-${Date.now()}`)
  await rename(directory, moved)
  return moved
}

/** Toggle model visibility by rewriting one frontmatter key in place. */
export async function setSkillEnabled(input: { readonly cwd: string; readonly path: string; readonly enabled: boolean }): Promise<string> {
  const path = resolve(input.path)
  assertWritable(path, input.cwd)
  const source = await readFile(path, 'utf8')
  const match = /^---\r?\n([\s\S]*?)\r?\n---/u.exec(source)
  if (match === null) throw new SkillFileError('missing frontmatter')
  const lines = (match[1] ?? '').split(/\r?\n/u).filter(line => !/^disable-model-invocation\s*:/u.test(line))
  if (!input.enabled) lines.push('disable-model-invocation: true')
  const next = source.replace(match[0], `---\n${lines.join('\n')}\n---`)
  await writeFileAtomic(path, next, { mode: 0o644, dirMode: 0o755 })
  return path
}

/** One import result. */
export interface ImportOutcome {
  readonly name: string
  readonly status: 'imported' | 'skipped'
  readonly reason?: string
}

/**
 * Pack one trusted skill into a zip. Directory bundles keep their resource
 * files under `<name>/`; a flat Markdown skill becomes `<name>/SKILL.md`.
 * @param input - trusted scanned name and path.
 * @returns zip bytes, or an error when the bundle is too large.
 */
export async function exportSkillArchive(input: { readonly name: string; readonly path: string }): Promise<Uint8Array> {
  assertName(input.name)
  const path = resolve(input.path)
  const info = await stat(path)
  const files: Record<string, Uint8Array> = {}
  let total = 0
  let count = 0
  const add = async (file: string, relativePath: string): Promise<void> => {
    const bytes = await readFile(file)
    total += bytes.byteLength
    count += 1
    if (total > MAX_UNPACKED_BYTES) throw new SkillFileError('skill is too large to export')
    if (count > MAX_ENTRIES) throw new SkillFileError('skill has too many files to export')
    files[`${input.name}/${relativePath}`] = bytes
  }
  const walk = async (directory: string, relativeDirectory: string): Promise<void> => {
    const entries = await readdir(directory, { withFileTypes: true })
    for (const entry of entries) {
      if (entry.isSymbolicLink()) continue
      const file = join(directory, entry.name)
      const relativePath = relativeDirectory === '' ? entry.name : `${relativeDirectory}/${entry.name}`
      if (entry.isDirectory()) await walk(file, relativePath)
      else if (entry.isFile()) await add(file, relativePath)
    }
  }
  const bundle = info.isDirectory() ? path : basename(path) === 'SKILL.md' ? dirname(path) : undefined
  if (bundle === undefined) {
    await add(path, 'SKILL.md')
  } else {
    const entries = await readdir(bundle, { withFileTypes: true })
    if (!entries.some(entry => entry.isFile() && entry.name === 'SKILL.md')) {
      throw new SkillFileError('skill has no SKILL.md')
    }
    await walk(bundle, '')
  }
  return zipSync(files, { level: 6 })
}

/** Aggregate result shared by archive and ClawPartner imports. */
export interface ImportResult {
  readonly imported: number
  readonly skipped: number
  readonly outcomes: ImportOutcome[]
}

/** Decode one base64 zip and import every valid skill directory without overwrite. */
export async function importSkills(input: {
  readonly root: SkillRootName
  readonly cwd: string
  readonly archive?: string | undefined
  readonly files?: Readonly<Record<string, string>> | undefined
}): Promise<ImportResult> {
  const root = assertRoot(input.root)
  if (input.archive === undefined && input.files === undefined) throw new SkillFileError('import source is required')
  if (input.archive !== undefined && input.files !== undefined) throw new SkillFileError('choose one import source')
  let files: Record<string, Uint8Array>
  if (input.archive !== undefined) {
    if (input.archive.length > MAX_ARCHIVE_BYTES * 2) throw new SkillFileError('archive is too large')
    try {
      files = unzipSync(new Uint8Array(Buffer.from(input.archive, 'base64')))
    } catch { throw new SkillFileError('invalid zip archive') }
  } else {
    files = {}
    for (const [name, data] of Object.entries(input.files ?? {})) {
      files[name] = new Uint8Array(Buffer.from(data, 'base64'))
    }
  }
  const entries = Object.entries(files)
  if (entries.length > MAX_ENTRIES) throw new SkillFileError('archive has too many files')
  let unpacked = 0
  for (const [name, bytes] of entries) {
    if (name.includes('\\') || name.startsWith('/') || name.split('/').includes('..')) {
      throw new SkillFileError('archive contains an unsafe path')
    }
    unpacked += bytes.byteLength
    if (unpacked > MAX_UNPACKED_BYTES) throw new SkillFileError('archive expands beyond the limit')
  }
  const skills = new Map<string, string>()
  for (const name of Object.keys(files)) {
    if (name === 'SKILL.md' || name.endsWith('/SKILL.md')) skills.set(name, name.slice(0, -'SKILL.md'.length).replace(/\/$/u, ''))
  }
  if (skills.size === 0) throw new SkillFileError('archive contains no SKILL.md')
  const outcomes: ImportOutcome[] = []
  for (const [skillFile, prefix] of skills) {
    let parsed: SkillSource
    try { parsed = parseSkillSource(new TextDecoder().decode(files[skillFile])) } catch {
      outcomes.push({ name: prefix || skillFile, status: 'skipped', reason: 'invalid-frontmatter' })
      continue
    }
    const name = parsed.frontmatter.name
    if (typeof name !== 'string' || !NAME.test(name)) {
      outcomes.push({ name: prefix || skillFile, status: 'skipped', reason: 'invalid-name' })
      continue
    }
    const targetRoot = skillRoots(input.cwd)[root]
    await mkdir(targetRoot, { recursive: true })
    const target = join(targetRoot, name)
    try {
      await mkdir(target, { recursive: false })
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'EEXIST') {
        outcomes.push({ name, status: 'skipped', reason: 'exists' })
        continue
      }
      throw error
    }
    try {
      for (const [file, bytes] of entries) {
        if (file.endsWith('/')) continue
        if (prefix !== '' && !file.startsWith(`${prefix}/`)) continue
        if (prefix === '' && file !== skillFile && file.includes('/')) continue
        const relativePath = prefix === '' ? 'SKILL.md' : file.slice(prefix.length + 1)
        if (relativePath === '' || relativePath.split('/').includes('..')) continue
        const destination = join(target, relativePath)
        await mkdir(dirname(destination), { recursive: true })
        await writeFileAtomic(destination, bytes, { mode: 0o644, dirMode: 0o755 })
      }
      outcomes.push({ name, status: 'imported' })
    } catch (error) {
      await rm(target, { recursive: true, force: true })
      throw error
    }
  }
  return {
    imported: outcomes.filter(outcome => outcome.status === 'imported').length,
    skipped: outcomes.filter(outcome => outcome.status === 'skipped').length,
    outcomes,
  }
}
