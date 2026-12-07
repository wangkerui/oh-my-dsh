/** Read-only browser client for the LePal Skill Explorer routes. */

/** One skill row returned by the host. */
export interface SkillEntry {
  readonly name: string
  readonly description: string
  readonly whenToUse?: string
  readonly provider?: string
  readonly source: string
  readonly path?: string
  readonly modelInvocable: boolean
  readonly userInvocable: boolean
  readonly writable: boolean
  readonly workspacePath?: string
  readonly workspaceName?: string
}

/** One source group returned by the host. */
export interface SkillGroup {
  readonly key: string
  readonly title: string
  readonly hint?: string
  readonly skills: readonly SkillEntry[]
}

/** One registered Workspace available to project-level operations. */
export interface WorkspaceItem {
  readonly id: string
  readonly title: string
  readonly path: string
  readonly projectRoot: string
}

/** Grouped list returned by the host. */
export interface SkillList {
  readonly cwd: string
  readonly userRoot: string
  readonly workspaces: readonly WorkspaceItem[]
  readonly complete: boolean
  readonly groups: readonly SkillGroup[]
}

/** One ClawPartner candidate with a Host-verified instruction path. */
export interface ClawPartnerSkill extends SkillEntry {
  readonly path: string
}

/** Fixed source directory and its current candidates. */
export interface ClawPartnerList {
  readonly root: string
  readonly skills: readonly ClawPartnerSkill[]
}

/** One loaded skill body. */
export interface SkillDetail {
  readonly name: string
  readonly description: string
  readonly whenToUse?: string
  readonly content: string
  readonly path: string
  readonly modelInvocable: boolean
  readonly userInvocable: boolean
  readonly writable: boolean
}

/** Relative routes keep sub-path deployments working. */
const LIST = 'api/lepal-skill-explorer/list'
const READ = 'api/lepal-skill-explorer/read'

async function request<T>(path: string): Promise<T> {
  const response = await fetch(path, { headers: { accept: 'application/json' } })
  const body: unknown = await response.json().catch(() => undefined)
  if (!response.ok) {
    const message = typeof body === 'object' && body !== null && typeof (body as { error?: unknown }).error === 'string'
      ? (body as { error: string }).error
      : String(response.status)
    throw new Error(message)
  }
  return body as T
}

/** Fetch the grouped skill list for one Workspace, or the first registered Workspace. */
export function listSkills(cwd?: string): Promise<SkillList> {
  return request<SkillList>(cwd === undefined ? LIST : `${LIST}?cwd=${encodeURIComponent(cwd)}`)
}

/**
 * List candidates from the Host-owned ClawPartner directory.
 * @returns the fixed source path and valid candidates in display order.
 */
export function listClawPartnerSkills(): Promise<ClawPartnerList> {
  return request<ClawPartnerList>('api/lepal-skill-explorer/clawpartner/list')
}

/** Read one skill body by its current name and Workspace. */
export function readSkill(name: string, cwd?: string): Promise<SkillDetail> {
  const query = new URLSearchParams({ name })
  if (cwd !== undefined) query.set('cwd', cwd)
  return request<SkillDetail>(`${READ}?${query.toString()}`)
}

/** Create one skill under a writable root. */
export interface CreateSkillInput {
  readonly root: 'user' | 'project'
  readonly cwd?: string
  readonly name: string
  readonly description: string
  readonly whenToUse?: string
  readonly content: string
}

/** Update one scanned skill. */
export interface UpdateSkillInput {
  readonly name: string
  readonly path: string
  readonly cwd?: string
  readonly description: string
  readonly whenToUse?: string
  readonly content: string
}

/** One import result. */
export interface ImportResult {
  readonly imported: number
  readonly skipped: number
  readonly outcomes: readonly { readonly name: string; readonly status: 'imported' | 'skipped'; readonly reason?: string }[]
}

async function mutate<T>(path: string, body: unknown): Promise<T> {
  const response = await fetch(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify(body),
  })
  const value: unknown = await response.json().catch(() => undefined)
  if (!response.ok) {
    const message = typeof value === 'object' && value !== null && typeof (value as { error?: unknown }).error === 'string'
      ? (value as { error: string }).error
      : String(response.status)
    throw new Error(message)
  }
  return value as T
}

/** Create a skill under the chosen root. */
export function createSkill(input: CreateSkillInput): Promise<{ ok: true; path: string }> {
  return mutate('api/lepal-skill-explorer/create', input)
}

/** Update one scanned skill. */
export function updateSkill(input: UpdateSkillInput): Promise<{ ok: true; path: string }> {
  return mutate('api/lepal-skill-explorer/update', input)
}

/** Move one scanned skill into `.trash`. */
export function removeSkill(name: string, path: string, cwd?: string): Promise<{ ok: true; moved: string }> {
  return mutate('api/lepal-skill-explorer/delete', { name, path, ...(cwd === undefined ? {} : { cwd }) })
}

/** Toggle model visibility for one scanned skill. */
export function setSkillEnabled(name: string, path: string, enabled: boolean, cwd?: string): Promise<{ ok: true; enabled: boolean }> {
  return mutate('api/lepal-skill-explorer/set-enabled', { name, path, enabled, ...(cwd === undefined ? {} : { cwd }) })
}

/** Import a base64 zip into the chosen root. */
export type ImportSource = { readonly archive: string } | { readonly files: Readonly<Record<string, string>> }

/** Import a base64 zip or a directory file map into the chosen root. */
export function importSkills(root: 'user' | 'project', source: ImportSource, cwd?: string): Promise<ImportResult> {
  return mutate('api/lepal-skill-explorer/import', { root, ...(cwd === undefined ? {} : { cwd }), ...source })
}

/**
 * Import one freshly revalidated ClawPartner candidate into the chosen root.
 * @param root - user or project destination root.
 * @param skill - candidate name and Host-verified instruction path.
 * @param cwd - registered Workspace path required for a project root; omitted uses the default Workspace.
 * @returns the import count, skip count, and per-candidate outcome; rejects when validation or the route fails.
 */
export function importClawPartnerSkill(
  root: 'user' | 'project',
  skill: Pick<ClawPartnerSkill, 'name' | 'path'>,
  cwd?: string,
): Promise<ImportResult> {
  return mutate('api/lepal-skill-explorer/clawpartner/import', {
    root,
    name: skill.name,
    path: skill.path,
    ...(cwd === undefined ? {} : { cwd }),
  })
}

/** Encode bytes as base64 for the JSON import route. */
export function bytesToBase64(bytes: Uint8Array): string {
  let binary = ''
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000))
  }
  return btoa(binary)
}

/** Download one scanned skill as a zip through the browser. */
export async function downloadSkill(name: string, cwd?: string): Promise<void> {
  const query = new URLSearchParams({ name })
  if (cwd !== undefined) query.set('cwd', cwd)
  const response = await fetch(`api/lepal-skill-explorer/export?${query.toString()}`, {
    headers: { accept: 'application/zip' },
  })
  if (!response.ok) {
    const body: unknown = await response.json().catch(() => undefined)
    const message = typeof body === 'object' && body !== null && typeof (body as { error?: unknown }).error === 'string'
      ? (body as { error: string }).error
      : String(response.status)
    throw new Error(message)
  }
  const url = URL.createObjectURL(await response.blob())
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = `${name}.zip`
  anchor.click()
  setTimeout(() => { URL.revokeObjectURL(url) }, 0)
}
