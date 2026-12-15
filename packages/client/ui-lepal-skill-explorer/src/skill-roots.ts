/** Skill root discovery shared by filesystem scanning and guarded writes. */

import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, relative, resolve, sep } from 'node:path'

/** Destination roots offered by create and import. */
export type SkillRootName = 'user' | 'project'

/** One scannable skill root. */
export interface SkillRoot {
  readonly key: string
  readonly path: string
  readonly rank: number
  readonly writable: boolean
}

/**
 * Resolve one user-data root: explicit `~` handling, then its environment override, then the default.
 * @param envName - environment variable that overrides the default root.
 * @param directory - default directory name under the OS home.
 * @returns the normalized absolute root.
 */
function homeRoot(envName: string, directory: string): string {
  const configured = process.env[envName]?.trim()
  if (configured === undefined || configured === '') return join(homedir(), directory)
  const expanded = configured === '~' ? homedir()
    : configured.startsWith('~/') || configured.startsWith('~\\') ? join(homedir(), configured.slice(2))
      : configured
  return resolve(expanded)
}

/**
 * Resolve the DeepSeek Harness user-data root used by durable Explorer state.
 * @returns the normalized absolute `$DSH_HOME`, or `~/.lepal` when it is unset.
 */
export function dshHomePath(): string {
  return homeRoot('DSH_HOME', '.lepal')
}

/**
 * Nearest Git project root, or the Workspace itself when no `.git` exists.
 * @param cwd - Workspace directory.
 * @returns the resolved project directory.
 */
export function projectDirectory(cwd: string): string {
  let current = resolve(cwd)
  while (true) {
    if (existsSync(join(current, '.git'))) return current
    const parent = dirname(current)
    if (parent === current) return resolve(cwd)
    current = parent
  }
}

/**
 * Root paths used by create and import.
 * @param cwd - Workspace directory.
 * @returns writable DeepSeek Harness user and project skill roots.
 */
export function skillRoots(cwd: string): Record<SkillRootName, string> {
  return {
    user: join(dshHomePath(), 'skills'),
    project: join(projectDirectory(cwd), '.dsh', 'skills'),
  }
}

/**
 * Root paths shared with other agent tooling.
 * @param cwd - Workspace directory.
 * @returns shared agent user and project skill roots.
 */
export function agentRoots(cwd: string): Record<SkillRootName, string> {
  return {
    user: join(homeRoot('DSH_AGENTS_HOME', '.agents'), 'skills'),
    project: join(projectDirectory(cwd), '.agents', 'skills'),
  }
}

/**
 * Skill roots the Explorer scans, in ascending rank order.
 * @param cwd - Workspace whose project roots should be scanned.
 * @returns shared agent and Harness roots in rank order.
 */
export function scannedSkillRoots(cwd?: string): SkillRoot[] {
  const roots: SkillRoot[] = []
  if (cwd !== undefined) {
    const project = projectDirectory(cwd)
    roots.push(
      { key: 'project-dsh', path: join(project, '.dsh', 'skills'), rank: 100, writable: true },
      { key: 'project-agents', path: join(project, '.agents', 'skills'), rank: 200, writable: true },
    )
  }
  roots.push(
    { key: 'user-dsh', path: join(dshHomePath(), 'skills'), rank: 400, writable: true },
    { key: 'user-agents', path: join(homeRoot('DSH_AGENTS_HOME', '.agents'), 'skills'), rank: 500, writable: true },
  )
  return roots
}

function isInside(path: string, root: string): boolean {
  const rel = relative(resolve(root), resolve(path))
  return rel !== '' && !rel.startsWith(`..${sep}`) && rel !== '..' && !rel.startsWith('/')
}

/**
 * Whether one path is a skill in a scanned writable root.
 * @param path - candidate instruction or skill directory path.
 * @param cwd - Workspace used to resolve its project roots.
 * @returns true when the path lies inside one of the four writable roots.
 */
export function isWritableSkillPath(path: string, cwd: string): boolean {
  return [
    skillRoots(cwd).project,
    skillRoots(cwd).user,
    agentRoots(cwd).project,
    agentRoots(cwd).user,
  ].some(root => isInside(path, root))
}
