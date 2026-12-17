/** Read-only browser client for the LePal Skill Explorer routes. */

/** One skill row returned by the host. */
export type SkillCategorySource = 'fixed' | 'explicit' | 'llm' | 'other' | 'unclassified'

/** One skill projected to the card library. */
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
  readonly category: string
  readonly categorySource: SkillCategorySource
  readonly review?: SkillReviewSummary
  readonly workspacePath?: string
  readonly workspaceName?: string
}

/** Durable AI-review state projected beside one writable skill. */
export type SkillReviewStatus = 'approved' | 'rejected' | 'error' | 'skipped' | 'pending'

/** Bounded persisted review result projected with a skill. */
export interface SkillReviewSummary {
  readonly status: SkillReviewStatus
  readonly reviewedAt: string
  readonly verdict?: ImportReviewVerdict
  readonly summary?: string
  readonly findings?: readonly ImportReviewFinding[]
  readonly message?: string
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

/** One bounded file entry in a ClawPartner preview. */
export interface ClawPartnerPreviewFile {
  readonly path: string
  readonly size: number
}

/** Read-only candidate detail shown before choosing an import destination. */
export interface ClawPartnerPreview {
  readonly name: string
  readonly description: string
  readonly whenToUse?: string
  readonly path: string
  readonly content: string
  readonly files: readonly ClawPartnerPreviewFile[]
  readonly truncated: boolean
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

/**
 * Fetch the grouped skill list.
 * @param cwd - Workspace path; omitted uses the first registered Workspace.
 * @returns groups, Workspace choices, and completeness.
 */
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

/**
 * Read one ClawPartner candidate through the Host's fresh-candidate check.
 * @param skill - candidate name and Host-verified instruction path.
 * @returns instruction body and bounded file metadata for the preview.
 */
export function readClawPartnerSkill(skill: Pick<ClawPartnerSkill, 'name' | 'path'>): Promise<ClawPartnerPreview> {
  const query = new URLSearchParams({ name: skill.name, path: skill.path })
  return request<ClawPartnerPreview>(`api/lepal-skill-explorer/clawpartner/read?${query.toString()}`)
}

/**
 * Read one skill body.
 * @param name - resolved skill name.
 * @param cwd - Workspace that disambiguates a project skill.
 * @returns the editable skill body and metadata.
 */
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
  readonly category?: string
}

/** Draft fields submitted for one refinement pass. */
export interface SkillDraftInput {
  readonly name: string
  readonly description: string
  readonly whenToUse?: string
  readonly content: string
  readonly category: string
}

/** Generated skill draft with category provenance. */
export interface SkillDraft extends SkillDraftInput {
  readonly categorySource: 'fixed' | 'llm' | 'other'
}

/** Input for one initial generation or refinement job. */
export type CreateGenerationInput =
  | { readonly prompt: string; readonly draft?: never; readonly instruction?: never }
  | { readonly draft: SkillDraftInput; readonly instruction: string; readonly prompt?: never }

/** Polled lifecycle of one skill-creator draft task. */
export interface CreateGenerationSnapshot {
  readonly id: string
  readonly status: 'running' | 'completed' | 'failed' | 'cancelled'
  readonly stage: 'analyzing' | 'generating' | 'validating' | 'completed'
  readonly draft?: SkillDraft
  readonly error?: string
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

/**
 * Create a skill under the chosen root.
 * @param input - destination and instruction fields.
 * @returns the accepted instruction path.
 */
export function createSkill(input: CreateSkillInput): Promise<{ ok: true; path: string }> {
  return mutate('api/lepal-skill-explorer/create', input)
}

/**
 * Create a skill-creator draft, review it, and enable it only when review passes.
 * @param input - destination and instruction fields from the confirmed draft.
 * @returns the created path and review outcome.
 */
export function createAiSkill(input: CreateSkillInput): Promise<{
  readonly ok: true
  readonly path: string
  readonly approved: boolean
  readonly review?: ReviewedImportCandidate
  readonly reviewError?: string
}> {
  return mutate('api/lepal-skill-explorer/create/ai', input)
}

/**
 * Start review for the exact source a create wizard will write.
 * @param input - instruction fields and initial category from the draft.
 * @returns the initial review snapshot.
 */
export function startCreateReview(input: Omit<CreateSkillInput, 'root' | 'cwd'>): Promise<ImportReviewSnapshot> {
  return mutate('api/lepal-skill-explorer/create/review/start', input)
}

/**
 * Create the current draft without review, leaving it disabled.
 * @param input - destination and instruction fields.
 * @returns imported and skipped outcomes.
 */
export function createSkippedSkill(input: CreateSkillInput): Promise<ImportResult> {
  return mutate('api/lepal-skill-explorer/create/review/skip', input)
}

/**
 * Start one skill-creator generation or refinement task.
 * @param input - natural-language prompt, or current draft plus refinement instruction.
 * @returns the initial job snapshot.
 */
export function startCreateGeneration(input: CreateGenerationInput): Promise<CreateGenerationSnapshot> {
  return mutate('api/lepal-skill-explorer/create/generate/start', input)
}

/**
 * Poll one create-generation task.
 * @param id - generation identifier.
 * @returns current stage and draft.
 */
export function getCreateGeneration(id: string): Promise<CreateGenerationSnapshot> {
  return request<CreateGenerationSnapshot>(`api/lepal-skill-explorer/create/generate/status?id=${encodeURIComponent(id)}`)
}

/**
 * Cancel one running create-generation task.
 * @param id - generation identifier.
 * @returns acknowledgement after the Host forgets the task.
 */
export function cancelCreateGeneration(id: string): Promise<{ ok: true }> {
  return mutate('api/lepal-skill-explorer/create/generate/cancel', { id })
}

/**
 * Update one scanned skill.
 * @param input - resolved path and replacement fields.
 * @returns the updated instruction path.
 */
export function updateSkill(input: UpdateSkillInput): Promise<{ ok: true; path: string }> {
  return mutate('api/lepal-skill-explorer/update', input)
}

/**
 * Start review for edited instructions plus the installed skill's resources.
 * @param input - current target and replacement instruction fields.
 * @returns the initial review snapshot.
 */
export function startUpdateReview(input: UpdateSkillInput): Promise<ImportReviewSnapshot> {
  return mutate('api/lepal-skill-explorer/update/review/start', input)
}

/**
 * Save the retained edited source after review and persist its enable gate.
 * @param id - completed or failed review identifier.
 * @param input - current target revalidated by the Host.
 * @param categories - confirmed categories keyed by skill name.
 * @returns the saved path and review outcome.
 */
export function updateReviewedSkill(
  id: string,
  input: Pick<UpdateSkillInput, 'name' | 'path' | 'cwd'>,
  categories: Readonly<Record<string, string>>,
): Promise<{ readonly ok: true; readonly path: string; readonly approved: boolean }> {
  return mutate('api/lepal-skill-explorer/update/review/commit', { id, ...input, categories })
}

/**
 * Save edited instructions without review and force the skill disabled.
 * @param input - current target and replacement instruction fields.
 * @returns the saved disabled path.
 */
export function updateSkippedSkill(input: UpdateSkillInput): Promise<{
  readonly ok: true
  readonly path: string
  readonly approved: false
}> {
  return mutate('api/lepal-skill-explorer/update/review/skip', input)
}

/**
 * Move one scanned skill into `.trash`.
 * @param name - resolved skill name.
 * @param path - current instruction path.
 * @param cwd - Workspace that disambiguates a project skill.
 * @returns the trash destination.
 */
export function removeSkill(name: string, path: string, cwd?: string): Promise<{ ok: true; moved: string }> {
  return mutate('api/lepal-skill-explorer/delete', { name, path, ...(cwd === undefined ? {} : { cwd }) })
}

/**
 * Toggle model visibility for one scanned skill.
 * @param name - resolved skill name.
 * @param path - current instruction path.
 * @param enabled - next model visibility.
 * @param cwd - Workspace that disambiguates a project skill.
 * @returns the accepted visibility.
 */
export function setSkillEnabled(name: string, path: string, enabled: boolean, cwd?: string): Promise<{ ok: true; enabled: boolean }> {
  return mutate('api/lepal-skill-explorer/set-enabled', { name, path, enabled, ...(cwd === undefined ? {} : { cwd }) })
}

/**
 * Set or clear one skill's usage category.
 * @param name - resolved skill name.
 * @param category - explicit category, or null to restore automatic classification.
 * @param cwd - Workspace that disambiguates a project skill.
 * @returns the accepted category value.
 */
export function setSkillCategory(
  name: string,
  category: string | null,
  cwd?: string,
): Promise<{ ok: true; category: string | null }> {
  return mutate('api/lepal-skill-explorer/set-category', { name, category, ...(cwd === undefined ? {} : { cwd }) })
}

/** Import a base64 zip into the chosen root. */
export type ImportSource = { readonly archive: string } | { readonly files: Readonly<Record<string, string>> }

/** Verdict returned by the Host-side skill-reviewer run. */
export type ImportReviewVerdict = 'allow' | 'allow-with-warnings' | 'block' | 'needs-human-review'

/** One review finding shown before import. */
export interface ImportReviewFinding {
  readonly severity: 'high' | 'medium' | 'low' | 'info'
  readonly evidence: string
  readonly finding: string
  readonly impact: string
  readonly fix: string
  readonly source?: 'local' | 'ai'
  readonly rule?: string
}

/** One candidate after skill-reviewer and purpose classification. */
export interface ReviewedImportCandidate {
  readonly name: string
  readonly description: string
  readonly whenToUse?: string
  readonly files: readonly string[]
  readonly verdict: ImportReviewVerdict
  readonly summary: string
  readonly findings: readonly ImportReviewFinding[]
  readonly residualRisk: string
  readonly category: string
  readonly categorySource: 'fixed' | 'llm' | 'other'
  readonly reviewSource?: 'ai' | 'local'
}

/** Current file-level progress reported by a running review task. */
export interface ReviewActivity {
  readonly file: string
  readonly kind: 'local' | 'ai'
}

/** Polled state of one Host review task. */
export interface ImportReviewSnapshot {
  readonly id: string
  readonly status: 'running' | 'completed' | 'failed' | 'cancelled'
  readonly completed: number
  readonly total: number
  readonly filesCompleted?: number
  readonly filesTotal?: number
  readonly candidates: readonly ReviewedImportCandidate[]
  readonly error?: string
  readonly activity?: ReviewActivity
}

/**
 * Start the Host-side review for one local import payload.
 * @param source - archive or browser-packed directory source.
 * @returns the initial review snapshot.
 */
export function startImportReview(source: ImportSource): Promise<ImportReviewSnapshot> {
  return mutate('api/lepal-skill-explorer/import/review/start', source)
}

/**
 * Poll one review task.
 * @param id - review identifier.
 * @returns current status, progress, and settled candidates.
 */
export function getImportReview(id: string): Promise<ImportReviewSnapshot> {
  return request<ImportReviewSnapshot>(`api/lepal-skill-explorer/import/review/status?id=${encodeURIComponent(id)}`)
}

/**
 * Cancel one running review task.
 * @param id - review identifier.
 * @returns acknowledgement after the Host forgets the task.
 */
export function cancelImportReview(id: string): Promise<{ ok: true }> {
  return mutate('api/lepal-skill-explorer/import/review/cancel', { id })
}

/**
 * Import a reviewed payload after the user confirms categories.
 * @param id - completed review identifier.
 * @param root - user or project destination root.
 * @param cwd - Workspace path for a project destination.
 * @param categories - explicit categories keyed by reviewed skill name.
 * @returns imported and skipped outcomes.
 */
export function importReviewedSkills(
  id: string,
  root: 'user' | 'project',
  cwd: string | undefined,
  categories: Readonly<Record<string, string>>,
): Promise<ImportResult> {
  return mutate('api/lepal-skill-explorer/import/review/commit', {
    id,
    root,
    ...(cwd === undefined ? {} : { cwd }),
    categories,
  })
}

/**
 * Import an unreviewed payload. Every imported skill is disabled until a later review passes.
 * @param root - user or project destination root.
 * @param cwd - Workspace path for a project destination.
 * @param source - archive or browser-packed directory source.
 * @returns imported and skipped outcomes.
 */
export function importSkippedSkills(
  root: 'user' | 'project',
  cwd: string | undefined,
  source: ImportSource,
): Promise<ImportResult> {
  return mutate('api/lepal-skill-explorer/import/review/skip', {
    root,
    ...(cwd === undefined ? {} : { cwd }),
    ...source,
  })
}

/**
 * Re-review one installed writable skill and persist its enable gate.
 * @param name - resolved skill name.
 * @param path - instruction path revalidated by the Host.
 * @param cwd - Workspace path for a project skill.
 * @returns approval and the review result.
 */
export function reviewInstalledSkill(
  name: string,
  path: string,
  cwd?: string,
): Promise<{ readonly ok: true; readonly approved: boolean; readonly review: ReviewedImportCandidate }> {
  return mutate('api/lepal-skill-explorer/review-skill', { name, path, ...(cwd === undefined ? {} : { cwd }) })
}

/** Selected ClawPartner candidate identity. */
export type ClawPartnerSelection = Pick<ClawPartnerSkill, 'name' | 'path'>

/**
 * Start the Host review for one selected ClawPartner batch.
 * @param selections - selected candidate names and Host-verified paths.
 * @returns the initial review snapshot.
 */
export function startClawPartnerReview(selections: readonly ClawPartnerSelection[]): Promise<ImportReviewSnapshot> {
  return mutate('api/lepal-skill-explorer/clawpartner/review/start', { selections })
}

/**
 * Import a selected ClawPartner batch without review.
 * @param root - user or project destination root.
 * @param cwd - registered Workspace path for a project root.
 * @param selections - selected candidate names and Host-verified paths.
 * @returns the import count, skip count, and per-candidate outcomes.
 */
export function importClawPartnerSkipped(
  root: 'user' | 'project',
  cwd: string | undefined,
  selections: readonly ClawPartnerSelection[],
): Promise<ImportResult> {
  return mutate('api/lepal-skill-explorer/clawpartner/skip', {
    root,
    selections,
    ...(cwd === undefined ? {} : { cwd }),
  })
}

/**
 * Encode bytes as base64 for the JSON import route.
 * @param bytes - raw file bytes.
 * @returns base64 text.
 */
export function bytesToBase64(bytes: Uint8Array): string {
  let binary = ''
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000))
  }
  return btoa(binary)
}

/**
 * Download one scanned skill as a zip through the browser.
 * @param name - resolved skill name.
 * @param cwd - Workspace that disambiguates a project skill.
 */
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
