/**
 * Bundled LePal skill provider.
 *
 * @module @deepseek-ai/dsh-client-ui-lepal-skill-explorer
 */

import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { WebRoute } from '@deepseek-ai/dsh-host-webserver'
import type { HostConnectionHandle } from '@deepseek-ai/dsh-client-connection'
import type { Context } from '@deepseek-ai/cordis'
import { collectSkills, readExplorerSkill } from './collect.ts'
import { clawPartnerSkillsRoot, importClawPartnerSkill, listClawPartnerSkills } from './claw-partner.ts'
import { createSkill, exportSkillArchive, importSkills, parseSkillSource, projectDirectory, setSkillEnabled, SkillFileError, skillRoots, trashSkill, updateSkill } from './files.ts'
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
const IMPORT_PATH = '/api/lepal-skill-explorer/import'
const CLAWPARTNER_LIST_PATH = '/api/lepal-skill-explorer/clawpartner/list'
const CLAWPARTNER_IMPORT_PATH = '/api/lepal-skill-explorer/clawpartner/import'
const SKILL_BODY_URL = new URL('../skills/skill-creator/SKILL.md', import.meta.url)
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
    if (size > 12 * 1024 * 1024) throw new SkillFileError('request body is too large')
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

/** Build the read-only route family used by the C2 panel. */
function routes(ctx: Context): WebRoute[] {
  return [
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
          const collected = await collectSkills(ctx.skills, cwd)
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
      path: CLAWPARTNER_IMPORT_PATH,
      handler: async (req, res) => {
        if (!admitted(ctx.connection, req, res)) return
        if (req.method !== 'POST') { res.writeHead(405).end(); return }
        try {
          const body = await jsonBody(req)
          const root = (stringField(body, 'root') ?? 'user') as 'user' | 'project'
          const cwd = bodyWorkspace(ctx, body, root)
          const result = await importClawPartnerSkill({
            sourceRoot: clawPartnerSkillsRoot(),
            root,
            cwd: cwd ?? process.cwd(),
            name: requiredField(body, 'name'),
            path: requiredField(body, 'path'),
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
          })
          json(res, 200, { ok: true, path })
        } catch (error) { json(res, 400, { error: error instanceof Error ? error.message : 'create failed' }) }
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
          json(res, 200, { ok: true, path })
        } catch (error) { json(res, 400, { error: error instanceof Error ? error.message : 'update failed' }) }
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
          await setSkillEnabled({ cwd: cwd ?? process.cwd(), path, enabled: body.enabled })
          json(res, 200, { ok: true, enabled: body.enabled })
        } catch (error) { json(res, 400, { error: error instanceof Error ? error.message : 'update failed' }) }
      },
    },
    {
      kind: 'exact', path: IMPORT_PATH,
      handler: async (req, res) => {
        if (!admitted(ctx.connection, req, res)) return
        if (req.method !== 'POST') { res.writeHead(405).end(); return }
        try {
          const body = await jsonBody(req)
          const root = (stringField(body, 'root') ?? 'user') as 'user' | 'project'
          const cwd = bodyWorkspace(ctx, body, root)
          const result = await importSkills({
            root,
            cwd: cwd ?? process.cwd(),
            archive: stringField(body, 'archive', true),
            files: typeof body.files === 'object' && body.files !== null && !Array.isArray(body.files)
              ? body.files as Record<string, string> : undefined,
          })
          json(res, 200, { ok: true, ...result })
        } catch (error) { json(res, 400, { error: error instanceof Error ? error.message : 'import failed' }) }
      },
    },
  ]
}

/** Register the bundled skill and the Skill Explorer routes. */
export function apply(ctx: Context): void {
  ctx.skills.registerProvider(() => creatorProvider)
  ctx.skills.registerProvider(() => reviewerProvider)
  ctx.inject(['webServer', 'connection', 'connection.authentication'], (scope) => {
    for (const route of routes(scope)) scope.effect(() => scope.webServer.register(route), `lepal-skill-explorer: ${route.path}`)
  })
}
