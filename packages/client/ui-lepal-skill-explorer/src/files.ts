/** Guarded skill file operations used by the Skill Explorer write routes. */

import { mkdir, readFile, readdir, rename, rm, stat } from 'node:fs/promises'
import { basename, dirname, join, resolve } from 'node:path'
import { writeFileAtomic } from '@deepseek-ai/dsh-atomic-write'
import { unzipSync, zipSync } from 'fflate'
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml'
import { MAX_SKILL_ARCHIVE_BYTES, MAX_SKILL_BUNDLE_BYTES, MAX_SKILL_BUNDLE_ENTRIES } from './bundle-limits.ts'
import { normalizeCategory } from './categories.ts'
import { isWritableSkillPath, skillRoots, type SkillRootName } from './skill-roots.ts'

const NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/u

/** Error with a stable message safe for the panel. */
export class SkillFileError extends Error {}

function assertName(name: string): void {
  if (!NAME.test(name) || name.length > 64) throw new SkillFileError('invalid skill name')
}

function assertRoot(root: unknown): SkillRootName {
  if (root !== 'user' && root !== 'project') throw new SkillFileError('invalid skill root')
  return root
}

function assertWritable(path: string, cwd: string): void {
  if (!isWritableSkillPath(path, cwd)) {
    throw new SkillFileError('skill path is outside the writable roots')
  }
}

/** Frontmatter fields and body from one SKILL.md. */
export interface SkillSource {
  readonly frontmatter: Record<string, unknown>
  readonly body: string
}

/**
 * Parse one SKILL.md, rejecting malformed frontmatter.
 * @param source - complete Markdown source.
 * @returns parsed frontmatter and body.
 * @throws SkillFileError when frontmatter is missing or invalid.
 */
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

/**
 * Remove a leading YAML frontmatter block from a body the editor may have carried over.
 * @param source - editor body that may include frontmatter.
 * @returns body without leading frontmatter blocks.
 */
export function skillBody(source: string): string {
  let body = source
  while (true) {
    const match = /^---\r?\n[\s\S]*?\r?\n---\r?\n?/u.exec(body)
    if (match === null) return body
    body = body.slice(match[0].length)
  }
}

/**
 * Build a complete SKILL.md while preserving the panel's simple fields.
 * @param input - instruction fields and optional disabled/category state.
 * @returns complete Markdown document.
 */
export function buildSource(input: {
  readonly name: string
  readonly description: string
  readonly whenToUse?: string | undefined
  readonly body: string
  readonly disabled?: boolean | undefined
  readonly category?: string | undefined
}): string {
  assertName(input.name)
  if (input.description.trim() === '') throw new SkillFileError('description is required')
  if (input.body.trim() === '') throw new SkillFileError('content is required')
  const lines = [
    '---',
    `name: ${input.name}`,
    `description: ${JSON.stringify(input.description.trim())}`,
    ...(input.whenToUse?.trim() ? [`whenToUse: ${JSON.stringify(input.whenToUse.trim())}`] : []),
    ...(input.category?.trim() ? [`category: ${JSON.stringify(normalizeCategory(input.category))}`] : []),
    ...(input.disabled === true ? ['disable-model-invocation: true'] : []),
    '---',
    '',
    skillBody(input.body).trim(),
    '',
  ]
  return lines.join('\n')
}

/** Serialize parsed instruction fields without reading or writing the skill. */
function sourceDocument(source: SkillSource): string {
  return `---\n${stringifyYaml(source.frontmatter).trimEnd()}\n---\n\n${skillBody(source.body).trim()}\n`
}

/**
 * Build a SKILL.md while preserving all other existing frontmatter fields.
 * @param existing - frontmatter retained from the reviewed skill archive.
 * @param input - replacement instruction fields.
 * @returns complete Markdown document for an in-memory review or write.
 */
export function buildUpdatedSource(existing: Record<string, unknown>, input: {
  readonly name: string
  readonly description: string
  readonly whenToUse?: string | undefined
  readonly body: string
}): string {
  const frontmatter: Record<string, unknown> = { ...existing, name: input.name, description: input.description }
  if (input.whenToUse?.trim()) frontmatter.whenToUse = input.whenToUse.trim()
  else delete frontmatter.whenToUse
  return sourceDocument({ frontmatter, body: input.body })
}

/**
 * Create a new directory-bundle skill without replacing an existing one.
 * @param input - destination and instruction fields.
 * @returns the new SKILL.md path.
 */
export async function createSkill(input: {
  readonly root: SkillRootName
  readonly cwd: string
  readonly name: string
  readonly description: string
  readonly whenToUse?: string | undefined
  readonly body: string
  readonly category?: string | undefined
  readonly disabled?: boolean | undefined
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

/**
 * Set or clear one writable skill's category in its frontmatter.
 * @param input - trusted writable skill path, containing Workspace, and category.
 * @returns the updated instruction path.
 */
export async function setSkillCategory(input: {
  readonly cwd: string
  readonly path: string
  readonly category: string | null
}): Promise<string> {
  const path = resolve(input.path)
  assertWritable(path, input.cwd)
  const existing = parseSkillSource(await readFile(path, 'utf8'))
  const frontmatter: Record<string, unknown> = { ...existing.frontmatter }
  if (input.category === null) delete frontmatter.category
  else frontmatter.category = normalizeCategory(input.category)
  await writeFileAtomic(path, `---\n${stringifyYaml(frontmatter).trimEnd()}\n---\n\n${skillBody(existing.body).trim()}\n`, {
    mode: 0o644,
    dirMode: 0o755,
  })
  return path
}

/**
 * Update an existing writable SKILL.md, carrying its disabled state forward.
 * @param input - resolved path and replacement instruction fields.
 * @returns the updated SKILL.md path.
 */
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

/**
 * Write a retained review candidate, applying only UI-owned frontmatter overrides.
 * @param input - writable instruction path, reviewed source, optional category, and enable state.
 * @returns the updated SKILL.md path.
 */
export async function updateReviewedSkill(input: {
  readonly cwd: string
  readonly path: string
  readonly source: SkillSource
  readonly category?: string | undefined
  readonly disabled?: boolean | undefined
}): Promise<string> {
  const path = resolve(input.path)
  assertWritable(path, input.cwd)
  const frontmatter: Record<string, unknown> = { ...input.source.frontmatter }
  if (input.category !== undefined) frontmatter.category = normalizeCategory(input.category)
  if (input.disabled === true) frontmatter['disable-model-invocation'] = true
  if (input.disabled === false) delete frontmatter['disable-model-invocation']
  await writeFileAtomic(path, sourceDocument({ frontmatter, body: input.source.body }), { mode: 0o644, dirMode: 0o755 })
  return path
}

/**
 * Move a writable skill bundle or flat file into its root's .trash directory.
 * @param input - Workspace and writable instruction path.
 * @returns the trash destination.
 */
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

/**
 * Toggle model visibility by rewriting one frontmatter key in place.
 * @param input - Workspace, instruction path, and next visibility.
 * @returns the updated SKILL.md path.
 */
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
    if (total > MAX_SKILL_BUNDLE_BYTES) throw new SkillFileError('skill is too large to export')
    if (count > MAX_SKILL_BUNDLE_ENTRIES) throw new SkillFileError('skill has too many files to export')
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
  const archive = zipSync(files, { level: 6 })
  if (archive.byteLength > MAX_SKILL_ARCHIVE_BYTES) throw new SkillFileError('skill is too large to export')
  return archive
}

/** Aggregate result shared by archive and ClawPartner imports. */
export interface ImportResult {
  readonly imported: number
  readonly skipped: number
  readonly outcomes: ImportOutcome[]
}

/** One import payload supplied by the browser. */
export interface ImportSourceInput {
  readonly archive?: string | undefined
  readonly files?: Readonly<Record<string, string>> | undefined
}

/**
 * Decode and validate one import payload without writing any target.
 * @param input - one base64 zip or one browser-packed file map.
 * @returns the decoded files, keyed by archive-relative path.
 */
export function readImportSource(input: ImportSourceInput): Record<string, Uint8Array> {
  if (input.archive === undefined && input.files === undefined) throw new SkillFileError('import source is required')
  if (input.archive !== undefined && input.files !== undefined) throw new SkillFileError('choose one import source')
  let files: Record<string, Uint8Array>
  if (input.archive !== undefined) {
    if (input.archive.length > Math.ceil(MAX_SKILL_ARCHIVE_BYTES / 3) * 4) throw new SkillFileError('archive is too large')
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
  if (entries.length > MAX_SKILL_BUNDLE_ENTRIES) throw new SkillFileError('archive has too many files')
  let unpacked = 0
  for (const [name, bytes] of entries) {
    if (name.includes('\\') || name.startsWith('/') || name.split('/').includes('..')) {
      throw new SkillFileError('archive contains an unsafe path')
    }
    unpacked += bytes.byteLength
    if (unpacked > MAX_SKILL_BUNDLE_BYTES) throw new SkillFileError('archive expands beyond the limit')
  }
  if (!Object.keys(files).some(name => name === 'SKILL.md' || name.endsWith('/SKILL.md'))) {
    throw new SkillFileError('archive contains no SKILL.md')
  }
  return files
}

/** One valid skill candidate found inside an import payload. */
export interface ImportedSkillCandidate {
  readonly name: string
  readonly skillFile: string
  readonly prefix: string
  readonly source: SkillSource
}

/** Valid and invalid entries from one validated import payload. */
export interface InspectedImport {
  readonly candidates: readonly ImportedSkillCandidate[]
  readonly invalid: readonly ImportOutcome[]
}

/**
 * Parse every SKILL.md in an already validated import payload.
 * @param files - decoded archive-relative files.
 * @returns valid candidates and skipped-entry outcomes in archive order.
 */
export function inspectImportedSkills(files: Readonly<Record<string, Uint8Array>>): InspectedImport {
  const skills = new Map<string, string>()
  for (const name of Object.keys(files)) {
    if (name === 'SKILL.md' || name.endsWith('/SKILL.md')) skills.set(name, name.slice(0, -'SKILL.md'.length).replace(/\/$/u, ''))
  }
  const candidates: ImportedSkillCandidate[] = []
  const invalid: ImportOutcome[] = []
  for (const [skillFile, prefix] of skills) {
    let parsed: SkillSource
    try { parsed = parseSkillSource(new TextDecoder().decode(files[skillFile])) } catch {
      invalid.push({ name: prefix || skillFile, status: 'skipped', reason: 'invalid-frontmatter' })
      continue
    }
    const name = parsed.frontmatter.name
    if (typeof name !== 'string' || !NAME.test(name)) {
      invalid.push({ name: prefix || skillFile, status: 'skipped', reason: 'invalid-name' })
      continue
    }
    candidates.push({ name, skillFile, prefix, source: parsed })
  }
  return { candidates, invalid }
}

/**
 * Files that belong to one candidate, with their candidate-relative paths.
 * @param files - decoded archive-relative files.
 * @param candidate - parsed candidate prefix and instruction file.
 * @returns file names and bytes in archive order.
 */
export function importedCandidateFiles(
  files: Readonly<Record<string, Uint8Array>>,
  candidate: ImportedSkillCandidate,
): readonly { readonly path: string; readonly bytes: Uint8Array }[] {
  const selected: { path: string; bytes: Uint8Array }[] = []
  for (const [file, bytes] of Object.entries(files)) {
    if (file.endsWith('/')) continue
    if (candidate.prefix !== '' && !file.startsWith(`${candidate.prefix}/`)) continue
    if (candidate.prefix === '' && file !== candidate.skillFile && file.includes('/')) continue
    selected.push({
      path: candidate.prefix === '' ? 'SKILL.md' : file.slice(candidate.prefix.length + 1),
      bytes,
    })
  }
  return selected
}

/**
 * Decode one import payload and import every valid skill directory without overwrite.
 * @param input - destination, source, optional categories, and post-import hook.
 * @returns imported/skipped counts and per-candidate outcomes.
 */
export async function importSkills(input: {
  readonly root: SkillRootName
  readonly cwd: string
  readonly archive?: string | undefined
  readonly files?: Readonly<Record<string, string>> | undefined
  readonly categories?: Readonly<Record<string, string>> | undefined
  readonly onImported?: (skill: {
    readonly name: string
    readonly path: string
    readonly cwd: string
    readonly root: SkillRootName
  }) => Promise<void>
}): Promise<ImportResult> {
  const root = assertRoot(input.root)
  const files = readImportSource(input)
  const inspected = inspectImportedSkills(files)
  const outcomes: ImportOutcome[] = [...inspected.invalid]
  for (const candidate of inspected.candidates) {
    const targetRoot = skillRoots(input.cwd)[root]
    await mkdir(targetRoot, { recursive: true })
    const target = join(targetRoot, candidate.name)
    try {
      await mkdir(target, { recursive: false })
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'EEXIST') {
        outcomes.push({ name: candidate.name, status: 'skipped', reason: 'exists' })
        continue
      }
      throw error
    }
    try {
      for (const file of importedCandidateFiles(files, candidate)) {
        if (file.path === '' || file.path.split('/').includes('..')) continue
        const destination = join(target, file.path)
        await mkdir(dirname(destination), { recursive: true })
        await writeFileAtomic(destination, file.bytes, { mode: 0o644, dirMode: 0o755 })
      }
      const category = input.categories?.[candidate.name]
      if (category !== undefined) {
        await setSkillCategory({ cwd: input.cwd, path: join(target, 'SKILL.md'), category })
      }
      await input.onImported?.({
        name: candidate.name,
        path: join(target, 'SKILL.md'),
        cwd: input.cwd,
        root,
      })
      outcomes.push({ name: candidate.name, status: 'imported' })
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

/**
 * Resolve and require one instruction path inside a scanned writable root.
 * @param input - Workspace and candidate instruction path.
 * @returns the resolved writable instruction path.
 * @throws SkillFileError when the path is outside the scanned writable roots.
 */
export function assertWritableSkillPath(input: { readonly cwd: string; readonly path: string }): string {
  const path = resolve(input.path)
  assertWritable(path, input.cwd)
  return path
}
