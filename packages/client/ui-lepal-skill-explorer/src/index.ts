/**
 * Bundled LePal skill provider.
 *
 * @module @deepseek-ai/dsh-client-ui-lepal-skill-explorer
 */

import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { IncomingMessage, ServerResponse } from 'node:http'
import z from '@deepseek-ai/schemastery'
import type { WebRoute } from '@deepseek-ai/dsh-host-webserver'
import type { HostConnectionHandle } from '@deepseek-ai/dsh-client-connection'
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-agent-default-model'
import type {} from '@deepseek-ai/dsh-client-ui-lepal-auth'
import type { ReasoningEffortId } from '@deepseek-ai/dsh-llm'
import { MAX_SKILL_BUNDLE_BYTES } from './bundle-limits.ts'
import { normalizeAiCategory } from './category-catalog.ts'
import { normalizeCategory, SkillCategoryOverrides } from './categories.ts'
import { collectSkills, readExplorerSkill } from './collect.ts'
import {
  clawPartnerSkillsRoot,
  clawPartnerSourceForSelection,
  listClawPartnerSkills,
  readClawPartnerSkill,
  type ClawPartnerSelection,
} from './claw-partner.ts'
import {
  assertWritableSkillPath,
  buildSource,
  buildUpdatedSource,
  createSkill,
  exportSkillArchive,
  importSkills,
  inspectImportedSkills,
  parseSkillSource,
  readImportSource,
  setSkillCategory,
  setSkillEnabled,
  SkillFileError,
  trashSkill,
  updateReviewedSkill,
  updateSkill,
  type ImportResult,
  type ImportSourceInput,
} from './files.ts'
import { projectDirectory, skillRoots } from './skill-roots.ts'
import { ImportReviewService, type ImportReviewConfig, type ImportReviewVerdict, type ReviewedImportCandidate } from './import-review.ts'
import {
  SkillCreateService,
  type CreateGenerationConfig,
  type SkillDraftInput,
} from './create-generate.ts'
import { digestSkillAt, SkillReviewStates, type SkillReviewRecord } from './reviews.ts'
import { SkillMarketError, SkillMarketPortal } from './marketplace.ts'
import {
  BUNDLED_SKILL_RANK,
  type SkillCandidate,
  type SkillDefinition,
  type SkillProvider,
} from '@deepseek-ai/dsh-skill'

const CREATOR_PROVIDER = 'lepal-skill-creator'
const LIST_PATH = '/api/lepal-skill-explorer/list'
const READ_PATH = '/api/lepal-skill-explorer/read'
const EXPORT_PATH = '/api/lepal-skill-explorer/export'
const CREATE_PATH = '/api/lepal-skill-explorer/create'
const UPDATE_PATH = '/api/lepal-skill-explorer/update'
const DELETE_PATH = '/api/lepal-skill-explorer/delete'
const ENABLE_PATH = '/api/lepal-skill-explorer/set-enabled'
const CATEGORY_PATH = '/api/lepal-skill-explorer/set-category'
const REVIEW_START_PATH = '/api/lepal-skill-explorer/import/review/start'
const REVIEW_STATUS_PATH = '/api/lepal-skill-explorer/import/review/status'
const REVIEW_CANCEL_PATH = '/api/lepal-skill-explorer/import/review/cancel'
const REVIEW_COMMIT_PATH = '/api/lepal-skill-explorer/import/review/commit'
const REVIEW_SKIP_PATH = '/api/lepal-skill-explorer/import/review/skip'
const REVIEW_SKILL_PATH = '/api/lepal-skill-explorer/review-skill'
const CREATE_AI_PATH = '/api/lepal-skill-explorer/create/ai'
const CREATE_REVIEW_START_PATH = '/api/lepal-skill-explorer/create/review/start'
const CREATE_REVIEW_SKIP_PATH = '/api/lepal-skill-explorer/create/review/skip'
const UPDATE_REVIEW_START_PATH = '/api/lepal-skill-explorer/update/review/start'
const UPDATE_REVIEW_COMMIT_PATH = '/api/lepal-skill-explorer/update/review/commit'
const UPDATE_REVIEW_SKIP_PATH = '/api/lepal-skill-explorer/update/review/skip'
const CREATE_GENERATE_START_PATH = '/api/lepal-skill-explorer/create/generate/start'
const CREATE_GENERATE_STATUS_PATH = '/api/lepal-skill-explorer/create/generate/status'
const CREATE_GENERATE_CANCEL_PATH = '/api/lepal-skill-explorer/create/generate/cancel'
const CLAWPARTNER_LIST_PATH = '/api/lepal-skill-explorer/clawpartner/list'
const CLAWPARTNER_READ_PATH = '/api/lepal-skill-explorer/clawpartner/read'
const CLAWPARTNER_REVIEW_START_PATH = '/api/lepal-skill-explorer/clawpartner/review/start'
const CLAWPARTNER_SKIP_PATH = '/api/lepal-skill-explorer/clawpartner/skip'
const MARKET_LIST_PATH = '/api/lepal-skill-explorer/market/catalog'
const MARKET_DETAIL_PATH = '/api/lepal-skill-explorer/market/detail'
const MARKET_SUBSCRIBE_PATH = '/api/lepal-skill-explorer/market/subscribe'
const MARKET_DOWNLOAD_PATH = '/api/lepal-skill-explorer/market/download'
const MARKET_SHARE_PATH = '/api/lepal-skill-explorer/market/share'
const SKILL_BODY_URL = new URL('../skills/skill-creator/SKILL.md', import.meta.url)
const MAX_REQUEST_BODY_BYTES = MAX_SKILL_BUNDLE_BYTES * 3 / 2
const RESOURCE_BASE = {
  kind: 'directory',
  path: fileURLToPath(new URL('../skills/skill-creator/', import.meta.url)),
} as const
const INVOCATION = { modelInvocable: true, userInvocable: true } as const
const ROUTING = 'Create, revise, test, and package LePal skills. Use whenever the user wants to turn a workflow into a reusable skill, write or edit a SKILL.md, improve a skill\'s trigger description, test a skill with realistic prompts, or package skills for import through the LePal Skill Explorer.'
const CANDIDATE: SkillCandidate = {
  name: 'skill-creator',
  description: ROUTING,
  invocation: INVOCATION,
  provider: CREATOR_PROVIDER,
  source: 'bundled',
  rank: BUNDLED_SKILL_RANK,
  resourceBase: RESOURCE_BASE,
  path: fileURLToPath(SKILL_BODY_URL),
  locator: SKILL_BODY_URL,
}

/** Remove the YAML frontmatter so the model sees only the instruction body. */
function stripFrontmatter(source: string): string {
  const match = /^---\r?\n[\s\S]*?\r?\n---\r?\n/u.exec(source)
  if (match === null) throw new Error('skill-creator: missing frontmatter')
  return source.slice(match[0].length)
}

const REVIEWER_PROVIDER = 'lepal-skill-reviewer'
const REVIEWER_BODY_URL = new URL('../skills/skill-reviewer/SKILL.md', import.meta.url)
const REVIEWER_RESOURCE_BASE = {
  kind: 'directory',
  path: fileURLToPath(new URL('../skills/skill-reviewer/', import.meta.url)),
} as const
const REVIEWER_ROUTING = 'Review a LePal skill before importing, enabling, or relying on it. Use when the user asks whether a SKILL.md or skill directory is safe, when a skill comes from an untrusted source, or when a skill asks for credentials, network access, shell commands, filesystem writes, or broad permissions.'
const REVIEWER_CANDIDATE: SkillCandidate = {
  name: 'skill-reviewer',
  description: REVIEWER_ROUTING,
  invocation: INVOCATION,
  provider: REVIEWER_PROVIDER,
  source: 'bundled',
  rank: BUNDLED_SKILL_RANK,
  resourceBase: REVIEWER_RESOURCE_BASE,
  path: fileURLToPath(REVIEWER_BODY_URL),
  locator: REVIEWER_BODY_URL,
}

const creatorProvider: SkillProvider = {
  name: CREATOR_PROVIDER,
  list: () => Promise.resolve([CANDIDATE]),
  async get(_candidate): Promise<SkillDefinition> {
    return {
      name: CANDIDATE.name,
      description: CANDIDATE.description,
      invocation: CANDIDATE.invocation,
      provider: CANDIDATE.provider,
      source: CANDIDATE.source,
      resourceBase: RESOURCE_BASE,
      path: fileURLToPath(SKILL_BODY_URL),
      content: stripFrontmatter(await readFile(SKILL_BODY_URL, 'utf8')),
    }
  },
}

const reviewerProvider: SkillProvider = {
  name: REVIEWER_PROVIDER,
  list: () => Promise.resolve([REVIEWER_CANDIDATE]),
  async get(_candidate): Promise<SkillDefinition> {
    return {
      name: REVIEWER_CANDIDATE.name,
      description: REVIEWER_CANDIDATE.description,
      invocation: REVIEWER_CANDIDATE.invocation,
      provider: REVIEWER_CANDIDATE.provider,
      source: REVIEWER_CANDIDATE.source,
      resourceBase: REVIEWER_RESOURCE_BASE,
      path: fileURLToPath(REVIEWER_BODY_URL),
      content: stripFrontmatter(await readFile(REVIEWER_BODY_URL, 'utf8')),
    }
  },
}

/** Cordis plugin name. */
export const name = 'lepal-skill-explorer'
/** Service required by the bundled provider. */
export const inject = ['skills']

/** Write one bounded JSON response. */
function json(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
  res.end(JSON.stringify(body))
}

/** Admit a browser request through the Host's existing connection boundary. */
function admitted(connection: HostConnectionHandle, req: IncomingMessage, res: ServerResponse): boolean {
  const admission = connection.admit(req)
  if (!('rejection' in admission)) return true
  res.writeHead(admission.rejection).end()
  return false
}

interface MarketAccess {
  readonly issuer: string
  readonly accessToken: string
}

/** Require the local LePal account and call the marketplace with its access grant. */
async function withMarketAccess<T>(
  ctx: Context,
  portal: SkillMarketPortal,
  action: (portal: SkillMarketPortal, access: MarketAccess) => Promise<T>,
): Promise<T> {
  const service = ctx.get('lepalAuth')
  if (service === undefined) {
    throw new SkillMarketError(401, 'LEPAL_LOGIN_REQUIRED', 'Sign in to use the skill marketplace.')
  }
  let grant
  try {
    grant = await service.getAccessGrant()
  } catch (error) {
    const code = typeof error === 'object' && error !== null && 'code' in error ? error.code : undefined
    if (code === 'LEPAL_AUTH_REFRESH_UNAVAILABLE') {
      throw new SkillMarketError(401, 'LEPAL_LOGIN_REQUIRED', 'Your LePal sign-in could not be refreshed. Sign in again.')
    }
    throw error
  }
  if (grant === undefined) {
    throw new SkillMarketError(401, 'LEPAL_LOGIN_REQUIRED', 'Sign in to use the skill marketplace.')
  }
  try {
    return await action(portal, grant)
  } catch (error) {
    if (error instanceof SkillMarketError && error.status === 401) {
      throw new SkillMarketError(401, 'LEPAL_LOGIN_REQUIRED', error.message)
    }
    throw error
  }
}

/** Write a marketplace or Explorer validation failure with its HTTP status. */
function marketFailure(res: ServerResponse, error: unknown): void {
  if (error instanceof SkillMarketError) {
    json(res, error.status, { error: error.message, code: error.code })
    return
  }
  const status = typeof error === 'object' && error !== null && 'status' in error && typeof error.status === 'number'
    ? error.status
    : 400
  const code = typeof error === 'object' && error !== null && 'code' in error && typeof error.code === 'string'
    ? error.code
    : 'SKILL_MARKET_ERROR'
  json(res, status, { error: error instanceof Error ? error.message : 'skill marketplace request failed', code })
}


/** One registered Workspace exposed to the panel. */
interface WorkspaceChoice {
  readonly id: string
  readonly title: string
  readonly path: string
  readonly projectRoot: string
}

/** Read the Workspace registry; the Host profile directory is never a skill root. */
function workspaceChoices(ctx: Context): WorkspaceChoice[] {
  const registry = ctx.get('workspaceRegistry') as { list(): readonly { id: string; title: string; path: string }[] } | undefined
  return (registry?.list() ?? []).map(workspace => ({
    id: workspace.id,
    title: workspace.title,
    path: workspace.path,
    projectRoot: projectDirectory(workspace.path),
  }))
}

/** Resolve the requested Workspace path, falling back to the first registered Workspace. */
function workspacePath(ctx: Context, requested?: string | null): string | undefined {
  const choices = workspaceChoices(ctx)
  if (requested === undefined || requested === null || requested === '') return choices[0]?.path
  const match = choices.find(workspace => workspace.path === requested)
  if (match === undefined) throw new SkillFileError('workspace is not registered')
  return match.path
}

/** Read one bounded JSON request body. */
async function jsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Uint8Array[] = []
  let size = 0
  for await (const chunk of req) {
    const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
    size += bytes.byteLength
    if (size > MAX_REQUEST_BODY_BYTES) throw new SkillFileError('request body is too large')
    chunks.push(bytes)
  }
  let value: unknown
  try { value = JSON.parse(Buffer.concat(chunks).toString('utf8')) } catch { throw new SkillFileError('invalid JSON') }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new SkillFileError('invalid JSON object')
  return value as Record<string, unknown>
}

function stringField(body: Record<string, unknown>, name: string, optional = false): string | undefined {
  const value = body[name]
  if (value === undefined && optional) return undefined
  if (typeof value !== 'string') throw new SkillFileError(`${name} is required`)
  return value
}

function requiredField(body: Record<string, unknown>, name: string): string {
  const value = stringField(body, name)
  if (value === undefined) throw new SkillFileError(`${name} is required`)
  return value
}

function bodyWorkspace(ctx: Context, body: Record<string, unknown>, root?: 'user' | 'project'): string | undefined {
  const requested = stringField(body, 'cwd', true)
  const cwd = workspacePath(ctx, requested)
  if (root === 'project' && cwd === undefined) throw new SkillFileError('no workspace is available for a project skill')
  return cwd
}

/** Parse the mutually exclusive archive or browser-packed file source. */
function importInput(body: Record<string, unknown>): ImportSourceInput {
  const archive = stringField(body, 'archive', true)
  const files = body.files
  if (files !== undefined && (typeof files !== 'object' || files === null || Array.isArray(files))) {
    throw new SkillFileError('files must be an object')
  }
  if (files !== undefined) {
    for (const [name, value] of Object.entries(files)) {
      if (typeof value !== 'string') throw new SkillFileError(`file ${name} must be base64 text`)
    }
  }
  if (archive === undefined && files === undefined) throw new SkillFileError('import source is required')
  if (archive !== undefined && files !== undefined) throw new SkillFileError('choose one import source')
  return {
    ...(archive === undefined ? {} : { archive }),
    ...(files === undefined ? {} : { files: files as Record<string, string> }),
  }
}

/** Verify that the client path is exactly the path a fresh scan resolved. */
async function trustedSkill(ctx: Context, name: string, path: string, cwd?: string): Promise<string | undefined> {
  const candidates = [cwd, ...workspaceChoices(ctx).map(workspace => workspace.path)]
    .filter((value, index, all): value is string => value !== undefined && all.indexOf(value) === index)
  if (cwd === undefined) {
    const skill = await readExplorerSkill(ctx.skills, undefined, name)
    if (skill?.path === path) return undefined
  }
  for (const candidate of candidates) {
    const skill = await readExplorerSkill(ctx.skills, candidate, name)
    if (skill?.path === path) return candidate
  }
  throw new SkillFileError('skill path is no longer current')
}

/** Whether one reviewer verdict satisfies the enable gate. */
function reviewApproved(verdict: ImportReviewVerdict | undefined): boolean {
  return verdict === 'allow' || verdict === 'allow-with-warnings'
}

/** Project one review result, or its absence, into a durable enable gate. */
function reviewRecord(result: ReviewedImportCandidate | undefined, failure?: string): {
  readonly approved: boolean
  readonly record: Omit<SkillReviewRecord, 'digest' | 'reviewedAt'>
} {
  if (result === undefined) {
    return {
      approved: false,
      record: { status: 'error', message: failure ?? 'review did not complete' },
    }
  }
  const approved = reviewApproved(result.verdict)
  return {
    approved,
    record: {
      status: approved ? 'approved' : 'rejected',
      verdict: result.verdict,
      summary: result.summary,
      findings: result.findings,
    },
  }
}

/** Build the bounded category map written with a reviewed or skipped import. */
function categoriesForImport(
  candidates: readonly { readonly name: string }[],
  requested: Readonly<Record<string, string>>,
  results: readonly ReviewedImportCandidate[],
): Record<string, string> {
  const byName = new Map(results.map(result => [result.name, result]))
  const categories: Record<string, string> = {}
  for (const candidate of candidates) {
    const selected = requested[candidate.name] ?? byName.get(candidate.name)?.category
    categories[candidate.name] = normalizeAiCategory(selected).category
  }
  return categories
}

/** Validate one optional category map submitted with an import. */
function requestedCategories(value: unknown, names: ReadonlySet<string>): Record<string, string> {
  if (value === undefined) return {}
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new SkillFileError('categories must be an object')
  }
  const categories: Record<string, string> = {}
  for (const [name, category] of Object.entries(value)) {
    if (!names.has(name) || typeof category !== 'string') throw new SkillFileError('invalid reviewed category')
    categories[name] = category
  }
  return categories
}

/** Parse selected ClawPartner candidate identities from a request body. */
function clawSelections(body: Record<string, unknown>): ClawPartnerSelection[] {
  const value = body.selections
  if (!Array.isArray(value) || value.length === 0) throw new SkillFileError('select at least one ClawPartner skill')
  return value.map((entry) => {
    if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) {
      throw new SkillFileError('invalid ClawPartner selection')
    }
    const name = requiredField(entry as Record<string, unknown>, 'name')
    const path = requiredField(entry as Record<string, unknown>, 'path')
    return { name, path }
  })
}

/** Parse one optional generated-draft payload for refinement. */
function createDraftField(value: unknown): SkillDraftInput | undefined {
  if (value === undefined) return undefined
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new SkillFileError('draft must be an object')
  }
  const draft = value as Record<string, unknown>
  const whenToUse = stringField(draft, 'whenToUse', true)
  return {
    name: requiredField(draft, 'name'),
    description: requiredField(draft, 'description'),
    ...(whenToUse === undefined ? {} : { whenToUse }),
    content: requiredField(draft, 'content'),
    category: requiredField(draft, 'category'),
  }
}

/** Build the single-candidate source reviewed before a create or create-skip. */
function createReviewSource(body: Record<string, unknown>): ImportSourceInput {
  const name = requiredField(body, 'name')
  const source = buildSource({
    name,
    description: requiredField(body, 'description'),
    whenToUse: stringField(body, 'whenToUse', true),
    body: requiredField(body, 'content'),
    category: stringField(body, 'category', true),
  })
  return { files: { [`${name}/SKILL.md`]: Buffer.from(source).toString('base64') } }
}

/** Convert decoded archive files back into an immutable review payload. */
function reviewFilesSource(files: Readonly<Record<string, Uint8Array>>): ImportSourceInput {
  return {
    files: Object.fromEntries(Object.entries(files).map(([path, bytes]) => [path, Buffer.from(bytes).toString('base64')])),
  }
}

/** Require one retained candidate so an edit cannot commit another review operation. */
function retainedEditCandidate(files: Readonly<Record<string, Uint8Array>>, name: string) {
  const inspected = inspectImportedSkills(files)
  const matching = inspected.candidates.filter(candidate => candidate.name === name)
  const candidate = matching[0]
  if (inspected.candidates.length !== 1 || matching.length !== 1 || candidate === undefined) {
    throw new SkillFileError('review does not contain exactly one matching skill')
  }
  return candidate
}

/** Reject resource changes that would otherwise be hashed into a stale approval. */
function assertReviewedResources(
  reviewed: Readonly<Record<string, Uint8Array>>,
  reviewedSkillFile: string,
  current: Readonly<Record<string, Uint8Array>>,
  currentSkillFile: string,
): void {
  const reviewedPaths = Object.keys(reviewed).filter(path => path !== reviewedSkillFile).sort()
  const currentPaths = Object.keys(current).filter(path => path !== currentSkillFile).sort()
  const same = reviewedPaths.length === currentPaths.length && reviewedPaths.every((path, index) => {
    const currentPath = currentPaths[index]
    const reviewedBytes = reviewed[path]
    const currentBytes = currentPath === undefined ? undefined : current[currentPath]
    return path === currentPath && reviewedBytes !== undefined && currentBytes !== undefined
      && Buffer.from(reviewedBytes).equals(Buffer.from(currentBytes))
  })
  if (!same) throw new SkillFileError('skill resources changed; review the update again')
}

/** Import an unreviewed source with every new skill recorded as skipped and disabled. */
async function importSkippedSource(input: {
  readonly source: ImportSourceInput
  readonly root: 'user' | 'project'
  readonly cwd: string
  readonly reviewStates: SkillReviewStates
  readonly preserveCategories?: boolean | undefined
}): Promise<ImportResult> {
  const inspected = inspectImportedSkills(readImportSource(input.source))
  if (inspected.candidates.length === 0) throw new SkillFileError('archive contains no importable skills')
  const categories = input.preserveCategories === true ? undefined : categoriesForImport(inspected.candidates, {}, [])
  return importSkills({
    root: input.root,
    cwd: input.cwd,
    ...input.source,
    ...(categories === undefined ? {} : { categories }),
    onImported: async (skill) => {
      await setSkillEnabled({ cwd: skill.cwd, path: skill.path, enabled: false })
      const digest = await digestSkillAt(skill.path)
      await input.reviewStates.set(skill.path, {
        status: 'skipped',
        digest,
        reviewedAt: new Date().toISOString(),
        message: 'review skipped during import',
      })
    },
  })
}

/** Build the read-only route family used by the C2 panel. */
function routes(
  ctx: Context,
  categories: SkillCategoryOverrides,
  importReviews: ImportReviewService,
  reviewStates: SkillReviewStates,
  createService: SkillCreateService,
  reviewTtlMs: number,
  marketPortal: SkillMarketPortal,
): WebRoute[] {
  const originalInstructions = new Map<string, { readonly bytes: Uint8Array; readonly timer: NodeJS.Timeout }>()
  const discardOriginalInstructions = (id: string): void => {
    const snapshot = originalInstructions.get(id)
    if (snapshot !== undefined) clearTimeout(snapshot.timer)
    originalInstructions.delete(id)
  }
  const captureOriginalInstructions = (id: string, bytes: Uint8Array): void => {
    discardOriginalInstructions(id)
    const timer = setTimeout(() => { originalInstructions.delete(id) }, reviewTtlMs)
    timer.unref()
    originalInstructions.set(id, { bytes: Uint8Array.from(bytes), timer })
  }
  const assertOriginalInstructions = (id: string, current: Uint8Array | undefined): void => {
    const snapshot = originalInstructions.get(id)
    if (snapshot === undefined) throw new SkillFileError('review is missing or expired')
    if (current === undefined || !Buffer.from(snapshot.bytes).equals(Buffer.from(current))) {
      throw new SkillFileError('skill instructions changed; review the update again')
    }
  }
  ctx.effect(() => () => {
    for (const snapshot of originalInstructions.values()) clearTimeout(snapshot.timer)
    originalInstructions.clear()
  }, 'lepal-skill-explorer: original instruction snapshots')
  return [
    {
      kind: 'exact',
      path: MARKET_LIST_PATH,
      handler: async (req, res) => {
        if (!admitted(ctx.connection, req, res)) return
        if (req.method !== 'GET') { res.writeHead(405).end(); return }
        try {
          json(res, 200, await withMarketAccess(ctx, marketPortal, (portal, access) =>
            portal.list(access.issuer, access.accessToken)))
        } catch (error) { marketFailure(res, error) }
      },
    },
    {
      kind: 'exact',
      path: MARKET_DETAIL_PATH,
      handler: async (req, res) => {
        if (!admitted(ctx.connection, req, res)) return
        if (req.method !== 'GET') { res.writeHead(405).end(); return }
        try {
          const name = new URL(req.url ?? '/', 'http://127.0.0.1').searchParams.get('name')
          if (name === null || name === '') {
            json(res, 400, { error: 'name is required' })
            return
          }
          json(res, 200, await withMarketAccess(ctx, marketPortal, (portal, access) =>
            portal.detail(access.issuer, access.accessToken, name)))
        } catch (error) { marketFailure(res, error) }
      },
    },
    {
      kind: 'exact',
      path: MARKET_SUBSCRIBE_PATH,
      handler: async (req, res) => {
        if (!admitted(ctx.connection, req, res)) return
        if (req.method !== 'POST') { res.writeHead(405).end(); return }
        try {
          const body = await jsonBody(req)
          const name = requiredField(body, 'name')
          const subscribed = body.subscribed
          if (typeof subscribed !== 'boolean') throw new SkillFileError('subscribed is required')
          json(res, 200, {
            ok: true,
            ...await withMarketAccess(ctx, marketPortal, (portal, access) =>
              portal.subscribe(access.issuer, access.accessToken, name, subscribed)),
          })
        } catch (error) { marketFailure(res, error) }
      },
    },
    {
      kind: 'exact',
      path: MARKET_DOWNLOAD_PATH,
      handler: async (req, res) => {
        if (!admitted(ctx.connection, req, res)) return
        if (req.method !== 'GET') { res.writeHead(405).end(); return }
        try {
          const url = new URL(req.url ?? '/', 'http://127.0.0.1')
          const name = url.searchParams.get('name')
          const version = url.searchParams.get('version')
          if (name === null || version === null) {
            json(res, 400, { error: 'name and version are required' })
            return
          }
          const archive = await withMarketAccess(ctx, marketPortal, (portal, access) =>
            portal.download(access.issuer, access.accessToken, name, version))
          res.writeHead(200, {
            'content-type': 'application/zip',
            'content-length': String(archive.byteLength),
            'cache-control': 'no-store',
          })
          res.end(Buffer.from(archive))
        } catch (error) { marketFailure(res, error) }
      },
    },
    {
      kind: 'exact',
      path: MARKET_SHARE_PATH,
      handler: async (req, res) => {
        if (!admitted(ctx.connection, req, res)) return
        if (req.method !== 'POST') { res.writeHead(405).end(); return }
        try {
          const body = await jsonBody(req)
          const name = requiredField(body, 'name')
          const path = requiredField(body, 'path')
          const version = requiredField(body, 'version')
          const title = stringField(body, 'title', true)
          const description = stringField(body, 'description', true)
          const changelog = stringField(body, 'changelog', true)
          const requestedCwd = bodyWorkspace(ctx, body)
          const cwd = await trustedSkill(ctx, name, path, requestedCwd)
          const workdir = cwd ?? process.cwd()
          const target = assertWritableSkillPath({ cwd: workdir, path })
          const review = (await reviewStates.read())[resolve(target)]
          if (review === undefined
            || review.status !== 'approved'
            || (review.verdict !== 'allow' && review.verdict !== 'allow-with-warnings')) {
            throw new SkillMarketError(
              409,
              'SKILL_REVIEW_REQUIRED',
              'Only skills whose AI review passed or passed with warnings can be shared.',
            )
          }
          if (await digestSkillAt(target) !== review.digest) {
            throw new SkillMarketError(
              409,
              'SKILL_REVIEW_STALE',
              'The skill changed since its last review. Review it again before sharing.',
            )
          }
          const archive = await exportSkillArchive({ name, path: target })
          const result = await withMarketAccess(ctx, marketPortal, (portal, access) =>
            portal.share(access.issuer, access.accessToken, archive, {
              version,
              ...(title === undefined ? {} : { title }),
              ...(description === undefined ? {} : { description }),
              ...(changelog === undefined ? {} : { changelog }),
            }))
          json(res, 200, { ok: true, ...result })
        } catch (error) { marketFailure(res, error) }
      },
    },
    {
      kind: 'exact',
      path: EXPORT_PATH,
      handler: async (req, res) => {
        if (!admitted(ctx.connection, req, res)) return
        if (req.method !== 'GET') { res.writeHead(405).end(); return }
        try {
          const url = new URL(req.url ?? '/', 'http://127.0.0.1')
          const name = url.searchParams.get('name')
          if (name === null) { json(res, 400, { error: 'name is required' }); return }
          const skill = await readExplorerSkill(ctx.skills, workspacePath(ctx, url.searchParams.get('cwd')), name)
          if (skill === undefined) { json(res, 404, { error: 'skill not found' }); return }
          if (skill.path === undefined) { json(res, 404, { error: 'skill has no local file' }); return }
          const archive = await exportSkillArchive({ name: skill.name, path: skill.path })
          res.writeHead(200, {
            'content-type': 'application/zip',
            'content-disposition': `attachment; filename="${skill.name}.zip"`,
            'content-length': String(archive.byteLength),
            'cache-control': 'no-store',
          })
          res.end(Buffer.from(archive))
        } catch (error) { json(res, 400, { error: error instanceof Error ? error.message : 'export failed' }) }
      },
    },
    {
      kind: 'exact',
      path: LIST_PATH,
      handler: async (req, res) => {
        if (!admitted(ctx.connection, req, res)) return
        if (req.method !== 'GET') { res.writeHead(405).end(); return }
        try {
          const url = new URL(req.url ?? '/', 'http://127.0.0.1')
          const cwd = workspacePath(ctx, url.searchParams.get('cwd'))
          const collected = await collectSkills(ctx.skills, cwd, categories, reviewStates)
          const userRoot = skillRoots(cwd ?? process.cwd()).user
          json(res, 200, { cwd: cwd ?? '', userRoot, workspaces: workspaceChoices(ctx), complete: collected.complete, groups: collected.groups })
        } catch (error) { json(res, 400, { error: error instanceof Error ? error.message : 'list failed' }) }
      },
    },
    {
      kind: 'exact',
      path: CLAWPARTNER_LIST_PATH,
      handler: async (req, res) => {
        if (!admitted(ctx.connection, req, res)) return
        if (req.method !== 'GET') { res.writeHead(405).end(); return }
        try {
          json(res, 200, await listClawPartnerSkills(clawPartnerSkillsRoot()))
        } catch (error) { json(res, 400, { error: error instanceof Error ? error.message : 'ClawPartner list failed' }) }
      },
    },
    {
      kind: 'exact',
      path: CLAWPARTNER_READ_PATH,
      handler: async (req, res) => {
        if (!admitted(ctx.connection, req, res)) return
        if (req.method !== 'GET') { res.writeHead(405).end(); return }
        try {
          const url = new URL(req.url ?? '/', 'http://127.0.0.1')
          const name = url.searchParams.get('name')
          const path = url.searchParams.get('path')
          if (name === null || path === null) { json(res, 400, { error: 'name and path are required' }); return }
          json(res, 200, await readClawPartnerSkill({ sourceRoot: clawPartnerSkillsRoot(), name, path }))
        } catch (error) { json(res, 400, { error: error instanceof Error ? error.message : 'ClawPartner read failed' }) }
      },
    },
    {
      kind: 'exact',
      path: CLAWPARTNER_REVIEW_START_PATH,
      handler: async (req, res) => {
        if (!admitted(ctx.connection, req, res)) return
        if (req.method !== 'POST') { res.writeHead(405).end(); return }
        try {
          const body = await jsonBody(req)
          const source = await clawPartnerSourceForSelection({
            sourceRoot: clawPartnerSkillsRoot(),
            selections: clawSelections(body),
          })
          json(res, 200, importReviews.start(source))
        } catch (error) { json(res, 400, { error: error instanceof Error ? error.message : 'ClawPartner review failed to start' }) }
      },
    },
    {
      kind: 'exact',
      path: CLAWPARTNER_SKIP_PATH,
      handler: async (req, res) => {
        if (!admitted(ctx.connection, req, res)) return
        if (req.method !== 'POST') { res.writeHead(405).end(); return }
        try {
          const body = await jsonBody(req)
          const source = await clawPartnerSourceForSelection({
            sourceRoot: clawPartnerSkillsRoot(),
            selections: clawSelections(body),
          })
          const root = (stringField(body, 'root') ?? 'user') as 'user' | 'project'
          const cwd = bodyWorkspace(ctx, body, root)
          const result = await importSkippedSource({
            source,
            root,
            cwd: cwd ?? process.cwd(),
            reviewStates,
          })
          json(res, 200, { ok: true, ...result })
        } catch (error) { json(res, 400, { error: error instanceof Error ? error.message : 'ClawPartner import failed' }) }
      },
    },
    {
      kind: 'exact',
      path: READ_PATH,
      handler: async (req, res) => {
        if (!admitted(ctx.connection, req, res)) return
        if (req.method !== 'GET') { res.writeHead(405).end(); return }
        try {
          const url = new URL(req.url ?? '/', 'http://127.0.0.1')
          const name = url.searchParams.get('name')
          if (name === null) { json(res, 400, { error: 'name is required' }); return }
          const skill = await readExplorerSkill(ctx.skills, workspacePath(ctx, url.searchParams.get('cwd')), name)
          if (skill === undefined) { json(res, 404, { error: 'skill not found' }); return }
          if (skill.path === undefined) { json(res, 404, { error: 'skill has no local file' }); return }
          json(res, 200, {
            name: skill.name,
            description: skill.description,
            ...(skill.whenToUse === undefined ? {} : { whenToUse: skill.whenToUse }),
            content: parseSkillSource(await readFile(skill.path, 'utf8')).body,
            path: skill.path,
            modelInvocable: skill.modelInvocable,
            userInvocable: skill.userInvocable,
            writable: skill.writable,
          })
        } catch (error) { json(res, 400, { error: error instanceof Error ? error.message : 'read failed' }) }
      },
    },
    {
      kind: 'exact', path: CREATE_PATH,
      handler: async (req, res) => {
        if (!admitted(ctx.connection, req, res)) return
        if (req.method !== 'POST') { res.writeHead(405).end(); return }
        try {
          const body = await jsonBody(req)
          const root = (stringField(body, 'root') ?? 'user') as 'user' | 'project'
          const cwd = bodyWorkspace(ctx, body, root)
          const path = await createSkill({
            root,
            cwd: cwd ?? process.cwd(),
            name: requiredField(body, 'name'),
            description: requiredField(body, 'description'),
            whenToUse: stringField(body, 'whenToUse', true),
            body: requiredField(body, 'content'),
            category: stringField(body, 'category', true),
          })
          json(res, 200, { ok: true, path })
        } catch (error) { json(res, 400, { error: error instanceof Error ? error.message : 'create failed' }) }
      },
    },
    {
      kind: 'exact', path: CREATE_AI_PATH,
      handler: async (req, res) => {
        if (!admitted(ctx.connection, req, res)) return
        if (req.method !== 'POST') { res.writeHead(405).end(); return }
        try {
          const body = await jsonBody(req)
          const root = (stringField(body, 'root') ?? 'user') as 'user' | 'project'
          const cwd = bodyWorkspace(ctx, body, root)
          const workdir = cwd ?? process.cwd()
          const name = requiredField(body, 'name')
          const path = await createSkill({
            root,
            cwd: workdir,
            name,
            description: requiredField(body, 'description'),
            whenToUse: stringField(body, 'whenToUse', true),
            body: requiredField(body, 'content'),
            category: stringField(body, 'category', true),
            disabled: true,
          })
          try {
            await reviewStates.set(path, {
              status: 'pending',
              digest: await digestSkillAt(path),
              reviewedAt: new Date().toISOString(),
              message: 'generated by skill-creator; AI review required',
            })
          } catch (error) {
            try { await trashSkill({ cwd: workdir, path }) } catch (_cleanup: unknown) {
              // The created skill is disabled; preserve the review-state failure as the response.
            }
            throw error
          }
          let review: ReviewedImportCandidate | undefined
          let reviewError: string | undefined
          try {
            review = await importReviews.reviewInstalled({ name, path })
          } catch (error) {
            reviewError = error instanceof Error ? error.message : 'AI review failed'
          }
          const outcome = reviewRecord(review, reviewError)
          await reviewStates.set(path, {
            ...outcome.record,
            digest: await digestSkillAt(path),
            reviewedAt: new Date().toISOString(),
          })
          if (outcome.approved) await setSkillEnabled({ cwd: workdir, path, enabled: true })
          json(res, 200, {
            ok: true,
            path,
            approved: outcome.approved,
            ...(review === undefined ? {} : { review }),
            ...(reviewError === undefined ? {} : { reviewError }),
          })
        } catch (error) { json(res, 400, { error: error instanceof Error ? error.message : 'AI create failed' }) }
      },
    },
    {
      kind: 'exact', path: CREATE_REVIEW_START_PATH,
      handler: async (req, res) => {
        if (!admitted(ctx.connection, req, res)) return
        if (req.method !== 'POST') { res.writeHead(405).end(); return }
        try {
          const body = await jsonBody(req)
          json(res, 200, importReviews.start(createReviewSource(body)))
        } catch (error) { json(res, 400, { error: error instanceof Error ? error.message : 'create review failed to start' }) }
      },
    },
    {
      kind: 'exact', path: CREATE_REVIEW_SKIP_PATH,
      handler: async (req, res) => {
        if (!admitted(ctx.connection, req, res)) return
        if (req.method !== 'POST') { res.writeHead(405).end(); return }
        try {
          const body = await jsonBody(req)
          const root = (stringField(body, 'root') ?? 'user') as 'user' | 'project'
          const cwd = bodyWorkspace(ctx, body, root)
          const result = await importSkippedSource({
            source: createReviewSource(body),
            root,
            cwd: cwd ?? process.cwd(),
            reviewStates,
            preserveCategories: true,
          })
          json(res, 200, { ok: true, ...result })
        } catch (error) { json(res, 400, { error: error instanceof Error ? error.message : 'create without review failed' }) }
      },
    },
    {
      kind: 'exact', path: CREATE_GENERATE_START_PATH,
      handler: async (req, res) => {
        if (!admitted(ctx.connection, req, res)) return
        if (req.method !== 'POST') { res.writeHead(405).end(); return }
        try {
          const body = await jsonBody(req)
          const draft = createDraftField(body.draft)
          const prompt = stringField(body, 'prompt', true)
          const instruction = stringField(body, 'instruction', true)
          json(res, 200, createService.start({
            ...(prompt === undefined ? {} : { prompt }),
            ...(draft === undefined ? {} : { draft }),
            ...(instruction === undefined ? {} : { instruction }),
          }))
        } catch (error) { json(res, 400, { error: error instanceof Error ? error.message : 'generation failed to start' }) }
      },
    },
    {
      kind: 'exact', path: CREATE_GENERATE_STATUS_PATH,
      handler: (req, res) => {
        if (!admitted(ctx.connection, req, res)) return
        if (req.method !== 'GET') { res.writeHead(405).end(); return }
        const id = new URL(req.url ?? '/', 'http://127.0.0.1').searchParams.get('id')
        if (id === null || id === '') { json(res, 400, { error: 'id is required' }); return }
        const generation = createService.status(id)
        if (generation === undefined) { json(res, 404, { error: 'generation is missing or expired' }); return }
        json(res, 200, generation)
      },
    },
    {
      kind: 'exact', path: CREATE_GENERATE_CANCEL_PATH,
      handler: async (req, res) => {
        if (!admitted(ctx.connection, req, res)) return
        if (req.method !== 'POST') { res.writeHead(405).end(); return }
        try {
          const body = await jsonBody(req)
          if (!createService.cancel(requiredField(body, 'id'))) {
            json(res, 404, { error: 'running generation not found' })
            return
          }
          json(res, 200, { ok: true })
        } catch (error) { json(res, 400, { error: error instanceof Error ? error.message : 'generation cancel failed' }) }
      },
    },
    {
      kind: 'exact', path: CATEGORY_PATH,
      handler: async (req, res) => {
        if (!admitted(ctx.connection, req, res)) return
        if (req.method !== 'POST') { res.writeHead(405).end(); return }
        try {
          const body = await jsonBody(req)
          const name = requiredField(body, 'name')
          const value = body.category
          if (value !== null && typeof value !== 'string') throw new SkillFileError('category is required')
          const category = value === null || value.trim() === '' ? null : normalizeCategory(value)
          const cwd = bodyWorkspace(ctx, body)
          const skill = await readExplorerSkill(ctx.skills, cwd, name)
          if (skill === undefined) { json(res, 404, { error: 'skill not found' }); return }
          if (skill.writable && skill.path !== undefined) {
            await setSkillCategory({ cwd: cwd ?? process.cwd(), path: skill.path, category })
          } else {
            await categories.set(name, category)
          }
          json(res, 200, { ok: true, category })
        } catch (error) { json(res, 400, { error: error instanceof Error ? error.message : 'category update failed' }) }
      },
    },
    {
      kind: 'exact', path: UPDATE_PATH,
      handler: async (req, res) => {
        if (!admitted(ctx.connection, req, res)) return
        if (req.method !== 'POST') { res.writeHead(405).end(); return }
        try {
          const body = await jsonBody(req)
          const name = requiredField(body, 'name')
          const path = requiredField(body, 'path')
          const requestedCwd = bodyWorkspace(ctx, body)
          const cwd = await trustedSkill(ctx, name, path, requestedCwd)
          await updateSkill({
            cwd: cwd ?? process.cwd(), name, path,
            description: requiredField(body, 'description'),
            whenToUse: stringField(body, 'whenToUse', true),
            body: requiredField(body, 'content'),
          })
          const wasReviewed = await reviewStates.invalidate(path, 'skill content changed; review again before enabling')
          if (wasReviewed) await setSkillEnabled({ cwd: cwd ?? process.cwd(), path, enabled: false })
          json(res, 200, { ok: true, path })
        } catch (error) { json(res, 400, { error: error instanceof Error ? error.message : 'update failed' }) }
      },
    },
    {
      kind: 'exact', path: UPDATE_REVIEW_START_PATH,
      handler: async (req, res) => {
        if (!admitted(ctx.connection, req, res)) return
        if (req.method !== 'POST') { res.writeHead(405).end(); return }
        try {
          const body = await jsonBody(req)
          const name = requiredField(body, 'name')
          const path = requiredField(body, 'path')
          const requestedCwd = bodyWorkspace(ctx, body)
          const cwd = await trustedSkill(ctx, name, path, requestedCwd)
          const workdir = cwd ?? process.cwd()
          const target = assertWritableSkillPath({ cwd: workdir, path })
          const archive = Buffer.from(await exportSkillArchive({ name, path: target })).toString('base64')
          const files = readImportSource({ archive })
          const candidate = retainedEditCandidate(files, name)
          const original = files[candidate.skillFile]
          if (original === undefined) throw new SkillFileError('skill instruction file is not reviewable')
          files[candidate.skillFile] = new TextEncoder().encode(buildUpdatedSource(candidate.source.frontmatter, {
            name,
            description: requiredField(body, 'description'),
            whenToUse: stringField(body, 'whenToUse', true),
            body: requiredField(body, 'content'),
          }))
          const started = importReviews.start(reviewFilesSource(files))
          captureOriginalInstructions(started.id, original)
          json(res, 200, started)
        } catch (error) { json(res, 400, { error: error instanceof Error ? error.message : 'update review failed to start' }) }
      },
    },
    {
      kind: 'exact', path: UPDATE_REVIEW_COMMIT_PATH,
      handler: async (req, res) => {
        if (!admitted(ctx.connection, req, res)) return
        if (req.method !== 'POST') { res.writeHead(405).end(); return }
        try {
          const body = await jsonBody(req)
          const id = requiredField(body, 'id')
          const name = requiredField(body, 'name')
          const path = requiredField(body, 'path')
          const review = importReviews.take(id)
          const requestedCwd = bodyWorkspace(ctx, body)
          const cwd = await trustedSkill(ctx, name, path, requestedCwd)
          const workdir = cwd ?? process.cwd()
          const target = assertWritableSkillPath({ cwd: workdir, path })
          const reviewedFiles = readImportSource(review.source)
          const candidate = retainedEditCandidate(reviewedFiles, name)
          const currentArchive = Buffer.from(await exportSkillArchive({ name, path: target })).toString('base64')
          const currentFiles = readImportSource({ archive: currentArchive })
          const currentCandidate = retainedEditCandidate(currentFiles, name)
          assertOriginalInstructions(id, currentFiles[currentCandidate.skillFile])
          assertReviewedResources(reviewedFiles, candidate.skillFile, currentFiles, currentCandidate.skillFile)
          const requested = requestedCategories(body.categories, new Set([name]))
          const categories = categoriesForImport([candidate], requested, review.candidates)
          const reviewed = review.candidates.find(result => result.name === name)
          const outcome = reviewRecord(reviewed, review.error)
          await updateReviewedSkill({
            cwd: workdir,
            path: target,
            source: candidate.source,
            category: categories[name],
            disabled: !outcome.approved,
          })
          await reviewStates.set(target, {
            ...outcome.record,
            digest: await digestSkillAt(target),
            reviewedAt: new Date().toISOString(),
          })
          importReviews.discard(id)
          discardOriginalInstructions(id)
          json(res, 200, {
            ok: true,
            path: target,
            approved: outcome.approved,
            ...(reviewed === undefined ? {} : { review: reviewed }),
            ...(review.error === undefined ? {} : { reviewError: review.error }),
          })
        } catch (error) { json(res, 400, { error: error instanceof Error ? error.message : 'reviewed update failed' }) }
      },
    },
    {
      kind: 'exact', path: UPDATE_REVIEW_SKIP_PATH,
      handler: async (req, res) => {
        if (!admitted(ctx.connection, req, res)) return
        if (req.method !== 'POST') { res.writeHead(405).end(); return }
        try {
          const body = await jsonBody(req)
          const name = requiredField(body, 'name')
          const path = requiredField(body, 'path')
          const requestedCwd = bodyWorkspace(ctx, body)
          const cwd = await trustedSkill(ctx, name, path, requestedCwd)
          const workdir = cwd ?? process.cwd()
          const target = assertWritableSkillPath({ cwd: workdir, path })
          await updateSkill({
            cwd: workdir,
            name,
            path: target,
            description: requiredField(body, 'description'),
            whenToUse: stringField(body, 'whenToUse', true),
            body: requiredField(body, 'content'),
          })
          await setSkillEnabled({ cwd: workdir, path: target, enabled: false })
          await reviewStates.set(target, {
            status: 'skipped',
            digest: await digestSkillAt(target),
            reviewedAt: new Date().toISOString(),
            message: 'review skipped during edit',
          })
          json(res, 200, { ok: true, path: target, approved: false })
        } catch (error) { json(res, 400, { error: error instanceof Error ? error.message : 'update without review failed' }) }
      },
    },
    {
      kind: 'exact', path: DELETE_PATH,
      handler: async (req, res) => {
        if (!admitted(ctx.connection, req, res)) return
        if (req.method !== 'POST') { res.writeHead(405).end(); return }
        try {
          const body = await jsonBody(req)
          const name = requiredField(body, 'name')
          const path = requiredField(body, 'path')
          const requestedCwd = bodyWorkspace(ctx, body)
          const cwd = await trustedSkill(ctx, name, path, requestedCwd)
          const moved = await trashSkill({ cwd: cwd ?? process.cwd(), path })
          await reviewStates.remove(path)
          json(res, 200, { ok: true, moved })
        } catch (error) { json(res, 400, { error: error instanceof Error ? error.message : 'delete failed' }) }
      },
    },
    {
      kind: 'exact', path: ENABLE_PATH,
      handler: async (req, res) => {
        if (!admitted(ctx.connection, req, res)) return
        if (req.method !== 'POST') { res.writeHead(405).end(); return }
        try {
          const body = await jsonBody(req)
          const name = requiredField(body, 'name')
          const path = requiredField(body, 'path')
          if (typeof body.enabled !== 'boolean') throw new SkillFileError('enabled is required')
          const requestedCwd = bodyWorkspace(ctx, body)
          const cwd = await trustedSkill(ctx, name, path, requestedCwd)
          if (body.enabled) {
            const review = (await reviewStates.read())[resolve(path)]
            if (review !== undefined) {
              if (review.status !== 'approved') {
                throw new SkillFileError('AI review must pass before enabling this skill')
              }
              const digest = await digestSkillAt(path)
              if (digest !== review.digest) {
                await reviewStates.set(path, {
                  status: 'pending',
                  digest,
                  reviewedAt: new Date().toISOString(),
                  message: 'skill content changed; review again before enabling',
                })
                throw new SkillFileError('skill content changed; review again before enabling')
              }
            }
          }
          await setSkillEnabled({ cwd: cwd ?? process.cwd(), path, enabled: body.enabled })
          json(res, 200, { ok: true, enabled: body.enabled })
        } catch (error) { json(res, 400, { error: error instanceof Error ? error.message : 'update failed' }) }
      },
    },
    {
      kind: 'exact', path: REVIEW_START_PATH,
      handler: async (req, res) => {
        if (!admitted(ctx.connection, req, res)) return
        if (req.method !== 'POST') { res.writeHead(405).end(); return }
        try {
          const body = await jsonBody(req)
          json(res, 200, importReviews.start(importInput(body)))
        } catch (error) { json(res, 400, { error: error instanceof Error ? error.message : 'review failed to start' }) }
      },
    },
    {
      kind: 'exact', path: REVIEW_STATUS_PATH,
      handler: (req, res) => {
        if (!admitted(ctx.connection, req, res)) return
        if (req.method !== 'GET') { res.writeHead(405).end(); return }
        const id = new URL(req.url ?? '/', 'http://127.0.0.1').searchParams.get('id')
        if (id === null || id === '') { json(res, 400, { error: 'id is required' }); return }
        const review = importReviews.status(id)
        if (review === undefined) { json(res, 404, { error: 'review is missing or expired' }); return }
        json(res, 200, review)
      },
    },
    {
      kind: 'exact', path: REVIEW_CANCEL_PATH,
      handler: async (req, res) => {
        if (!admitted(ctx.connection, req, res)) return
        if (req.method !== 'POST') { res.writeHead(405).end(); return }
        try {
          const body = await jsonBody(req)
          const id = requiredField(body, 'id')
          const cancelled = importReviews.cancel(id)
          discardOriginalInstructions(id)
          if (!cancelled) {
            json(res, 404, { error: 'running review not found' })
            return
          }
          json(res, 200, { ok: true })
        } catch (error) { json(res, 400, { error: error instanceof Error ? error.message : 'review cancel failed' }) }
      },
    },
    {
      kind: 'exact', path: REVIEW_COMMIT_PATH,
      handler: async (req, res) => {
        if (!admitted(ctx.connection, req, res)) return
        if (req.method !== 'POST') { res.writeHead(405).end(); return }
        try {
          const body = await jsonBody(req)
          const id = requiredField(body, 'id')
          const review = importReviews.take(id)
          const files = readImportSource(review.source)
          const inspected = inspectImportedSkills(files)
          const names = new Set(inspected.candidates.map(candidate => candidate.name))
          const requested = requestedCategories(body.categories, names)
          const categories = categoriesForImport(inspected.candidates, requested, review.candidates)
          const results = new Map(review.candidates.map(candidate => [candidate.name, candidate]))
          const root = (stringField(body, 'root') ?? 'user') as 'user' | 'project'
          const cwd = bodyWorkspace(ctx, body, root)
          const result = await importSkills({
            root,
            cwd: cwd ?? process.cwd(),
            ...review.source,
            categories,
            onImported: async (skill) => {
              const outcome = reviewRecord(results.get(skill.name), review.error)
              await setSkillEnabled({ cwd: skill.cwd, path: skill.path, enabled: outcome.approved })
              const digest = await digestSkillAt(skill.path)
              await reviewStates.set(skill.path, {
                ...outcome.record,
                digest,
                reviewedAt: new Date().toISOString(),
              })
            },
          })
          importReviews.discard(id)
          json(res, 200, { ok: true, ...result })
        } catch (error) { json(res, 400, { error: error instanceof Error ? error.message : 'reviewed import failed' }) }
      },
    },
    {
      kind: 'exact', path: REVIEW_SKIP_PATH,
      handler: async (req, res) => {
        if (!admitted(ctx.connection, req, res)) return
        if (req.method !== 'POST') { res.writeHead(405).end(); return }
        try {
          const body = await jsonBody(req)
          const source = importInput(body)
          const root = (stringField(body, 'root') ?? 'user') as 'user' | 'project'
          const cwd = bodyWorkspace(ctx, body, root)
          const result = await importSkippedSource({
            source,
            root,
            cwd: cwd ?? process.cwd(),
            reviewStates,
          })
          json(res, 200, { ok: true, ...result })
        } catch (error) { json(res, 400, { error: error instanceof Error ? error.message : 'import failed' }) }
      },
    },
    {
      kind: 'exact', path: REVIEW_SKILL_PATH,
      handler: async (req, res) => {
        if (!admitted(ctx.connection, req, res)) return
        if (req.method !== 'POST') { res.writeHead(405).end(); return }
        try {
          const body = await jsonBody(req)
          const name = requiredField(body, 'name')
          const path = requiredField(body, 'path')
          const requestedCwd = bodyWorkspace(ctx, body)
          const cwd = await trustedSkill(ctx, name, path, requestedCwd)
          const workdir = cwd ?? process.cwd()
          const target = assertWritableSkillPath({ cwd: workdir, path })
          let review: ReviewedImportCandidate
          try {
            review = await importReviews.reviewInstalled({ name, path: target })
          } catch (error) {
            json(res, 502, { error: error instanceof Error ? error.message : 'AI review failed' })
            return
          }
          const approved = reviewApproved(review.verdict)
          const digest = await digestSkillAt(target)
          await reviewStates.set(target, {
            status: approved ? 'approved' : 'rejected',
            verdict: review.verdict,
            summary: review.summary,
            findings: review.findings,
            digest,
            reviewedAt: new Date().toISOString(),
          })
          if (review.reviewSource !== 'local') {
            await setSkillCategory({ cwd: workdir, path: target, category: review.category })
          }
          await setSkillEnabled({ cwd: workdir, path: target, enabled: approved })
          json(res, 200, { ok: true, approved, review })
        } catch (error) { json(res, 400, { error: error instanceof Error ? error.message : 'AI review failed' }) }
      },
    },
  ]
}

/** Runtime controls for asynchronous import review. */
export interface Config {
  /** End-to-end deadline for one review task. */
  reviewTimeoutMs: number
  /** Time a completed or failed review remains available for import. */
  reviewTtlMs: number
  /** Maximum reviewable skills in one import payload. */
  maxCandidates: number
  /** Maximum files whose headers or text enter one model request. */
  maxReviewFiles: number
  /** Maximum text bytes from all files in one model request. */
  maxReviewBytes: number
  /** Maximum bytes read from one text file. */
  maxFileBytes: number
  /** Output-token cap for one review response. */
  maxOutputTokens: number
  /** End-to-end deadline for one skill-creator generation task. */
  createTimeoutMs: number
  /** Time a generated create job remains available for polling. */
  createTtlMs: number
  /** Maximum bytes of creator instructions and request data sent to the model. */
  createMaxInputBytes: number
  /** Output-token cap for one generated draft. */
  createMaxOutputTokens: number
  /** Maximum bytes in one generated SKILL.md body. */
  createMaxContentBytes: number
  /** Deadline for one skill marketplace JSON request. */
  marketRequestTimeoutMs: number
  /** Deadline for one skill marketplace archive download or share upload. */
  marketTransferTimeoutMs: number
  /** Optional provider override; requires model. */
  provider?: string
  /** Optional model override; requires provider. */
  model?: string
}

/** Loader schema for review controls and optional route overrides. */
export const Config = z.object({
  reviewTimeoutMs: z.number().step(1).min(1).default(120_000),
  reviewTtlMs: z.number().step(1).min(1).default(600_000),
  maxCandidates: z.number().step(1).min(1).max(50).default(20),
  maxReviewFiles: z.number().step(1).min(1).max(300).default(80),
  maxReviewBytes: z.number().step(1).min(1).default(256 * 1024),
  maxFileBytes: z.number().step(1).min(1).default(64 * 1024),
  maxOutputTokens: z.number().step(1).min(1).default(4_096),
  createTimeoutMs: z.number().step(1).min(1).default(120_000),
  createTtlMs: z.number().step(1).min(1).default(600_000),
  createMaxInputBytes: z.number().step(1).min(1).default(32 * 1024),
  createMaxOutputTokens: z.number().step(1).min(1).default(4_096),
  createMaxContentBytes: z.number().step(1).min(1).default(256 * 1024),
  marketRequestTimeoutMs: z.number().step(1).min(1).max(120_000).default(15_000),
  marketTransferTimeoutMs: z.number().step(1).min(1).max(600_000).default(120_000),
  provider: z.string(),
  model: z.string(),
})

/** Validate one runtime review configuration. */
function reviewConfig(config: Config): ImportReviewConfig {
  if ((config.provider === undefined) !== (config.model === undefined)) {
    throw new Error('lepal-skill-explorer: provider and model must be supplied together')
  }
  const positive = [
    ['reviewTimeoutMs', config.reviewTimeoutMs],
    ['reviewTtlMs', config.reviewTtlMs],
    ['maxCandidates', config.maxCandidates],
    ['maxReviewFiles', config.maxReviewFiles],
    ['maxReviewBytes', config.maxReviewBytes],
    ['maxFileBytes', config.maxFileBytes],
    ['maxOutputTokens', config.maxOutputTokens],
  ] as const
  for (const [name, value] of positive) {
    if (!Number.isInteger(value) || value <= 0) throw new Error(`lepal-skill-explorer: ${name} must be a positive integer`)
  }
  if (config.reviewTimeoutMs > config.reviewTtlMs) {
    throw new Error('lepal-skill-explorer: reviewTimeoutMs must not exceed reviewTtlMs')
  }
  return {
    timeoutMs: config.reviewTimeoutMs,
    ttlMs: config.reviewTtlMs,
    maxCandidates: config.maxCandidates,
    maxReviewFiles: config.maxReviewFiles,
    maxReviewBytes: config.maxReviewBytes,
    maxFileBytes: config.maxFileBytes,
    maxOutputTokens: config.maxOutputTokens,
  }
}

/** Validate one runtime create-generation configuration. */
function createConfig(config: Config): CreateGenerationConfig {
  const positive = [
    ['createTimeoutMs', config.createTimeoutMs],
    ['createTtlMs', config.createTtlMs],
    ['createMaxInputBytes', config.createMaxInputBytes],
    ['createMaxOutputTokens', config.createMaxOutputTokens],
    ['createMaxContentBytes', config.createMaxContentBytes],
  ] as const
  for (const [name, value] of positive) {
    if (!Number.isInteger(value) || value <= 0) throw new Error(`lepal-skill-explorer: ${name} must be a positive integer`)
  }
  if (config.createTimeoutMs > config.createTtlMs) {
    throw new Error('lepal-skill-explorer: createTimeoutMs must not exceed createTtlMs')
  }
  return {
    timeoutMs: config.createTimeoutMs,
    ttlMs: config.createTtlMs,
    maxInputBytes: config.createMaxInputBytes,
    maxOutputTokens: config.createMaxOutputTokens,
    maxContentBytes: config.createMaxContentBytes,
  }
}

/** Resolve the explicit review route or the current default model. */
function reviewRoute(ctx: Context, config: Config): { provider: string; model: string; reasoningEffort?: ReasoningEffortId } | undefined {
  if (config.provider !== undefined && config.model !== undefined) {
    return { provider: config.provider, model: config.model }
  }
  const selection = ctx.get('agentDefaultModel')?.currentSelection()
  return selection === undefined
    ? undefined
    : {
      provider: selection.provider,
      model: selection.model,
      ...(selection.reasoningEffort === undefined ? {} : { reasoningEffort: selection.reasoningEffort }),
    }
}

/** Register the bundled skill and the Skill Explorer routes. */
export function apply(ctx: Context, config: Config): void {
  ctx.skills.registerProvider(() => creatorProvider)
  ctx.skills.registerProvider(() => reviewerProvider)
  const categories = new SkillCategoryOverrides()
  const reviewStates = new SkillReviewStates()
  const importReviews = new ImportReviewService({
    config: reviewConfig(config),
    llm: () => ctx.get('llm'),
    route: () => reviewRoute(ctx, config),
    instructions: async () => stripFrontmatter(await readFile(REVIEWER_BODY_URL, 'utf8')),
  })
  const createService = new SkillCreateService({
    config: createConfig(config),
    llm: () => ctx.get('llm'),
    route: () => reviewRoute(ctx, config),
    instructions: async () => stripFrontmatter(await readFile(SKILL_BODY_URL, 'utf8')),
  })
  ctx.effect(() => () => { importReviews.dispose() }, 'lepal-skill-explorer: import reviews')
  ctx.effect(() => () => { createService.dispose() }, 'lepal-skill-explorer: create generations')
  const marketPortal = new SkillMarketPortal({
    requestTimeoutMs: config.marketRequestTimeoutMs,
    transferTimeoutMs: config.marketTransferTimeoutMs,
  })
  ctx.inject(['webServer', 'connection', 'connection.authentication'], (scope) => {
    for (const route of routes(scope, categories, importReviews, reviewStates, createService, config.reviewTtlMs, marketPortal)) {
      scope.effect(() => scope.webServer.register(route), `lepal-skill-explorer: ${route.path}`)
    }
  })
}
