/** Fixed-root ClawPartner discovery and create-only import through the archive pipeline. */

import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { scanRoot, type ExplorerSkill } from './collect.ts'
import {
  exportSkillArchive,
  importSkills,
  SkillFileError,
  type ImportResult,
  type SkillRootName,
} from './files.ts'

/** ClawPartner candidates and the Host directory that supplied them. */
export interface ClawPartnerList {
  readonly root: string
  readonly skills: ExplorerSkill[]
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

/**
 * Import one candidate after a fresh source scan, without overwriting a target skill.
 * @param input - Fixed source root, candidate identity, and writable target root.
 * @returns the shared import report; a candidate that no longer matches the scan is rejected before writing.
 */
export async function importClawPartnerSkill(input: {
  readonly sourceRoot: string
  readonly root: SkillRootName
  readonly cwd: string
  readonly name: string
  readonly path: string
}): Promise<ImportResult> {
  const { skills } = await listClawPartnerSkills(input.sourceRoot)
  const skill = skills.find(candidate => candidate.name === input.name && candidate.path === input.path)
  if (skill?.path !== input.path) throw new SkillFileError('ClawPartner skill is no longer current')
  const archive = await exportSkillArchive({ name: skill.name, path: skill.path })
  return importSkills({
    root: input.root,
    cwd: input.cwd,
    archive: Buffer.from(archive).toString('base64'),
  })
}
