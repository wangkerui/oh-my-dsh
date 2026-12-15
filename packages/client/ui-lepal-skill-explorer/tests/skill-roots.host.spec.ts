/** Skill roots keep discovery and guarded writes on one definition. */
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it } from 'vitest'
import { agentRoots, isWritableSkillPath, projectDirectory, scannedSkillRoots, skillRoots } from '../src/skill-roots.ts'

const saved = {
  DSH_HOME: process.env.DSH_HOME,
  DSH_AGENTS_HOME: process.env.DSH_AGENTS_HOME,
}
const directories: string[] = []

afterEach(async () => {
  if (saved.DSH_HOME === undefined) delete process.env.DSH_HOME
  else process.env.DSH_HOME = saved.DSH_HOME
  if (saved.DSH_AGENTS_HOME === undefined) delete process.env.DSH_AGENTS_HOME
  else process.env.DSH_AGENTS_HOME = saved.DSH_AGENTS_HOME
  await Promise.all(directories.map(directory => rm(directory, { recursive: true, force: true })))
  directories.length = 0
})

async function workspaceRoot(): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), 'lepal-skill-roots-'))
  directories.push(directory)
  await writeFile(join(directory, '.git'), '')
  return directory
}

it('defaults to the OS home roots and scans user roots without a workspace', async () => {
  delete process.env.DSH_HOME
  process.env.DSH_AGENTS_HOME = '   '
  const cwd = await workspaceRoot()
  expect(skillRoots(cwd).user).toBe(join(homedir(), '.lepal', 'skills'))
  expect(agentRoots(cwd).user).toBe(join(homedir(), '.agents', 'skills'))
  expect(scannedSkillRoots(cwd).map(root => root.key))
    .toEqual(['project-dsh', 'project-agents', 'user-dsh', 'user-agents'])
  expect(scannedSkillRoots().map(root => root.key)).toEqual(['user-dsh', 'user-agents'])
})

it('resolves Harness and shared agent homes from the environment', async () => {
  const cwd = await workspaceRoot()
  process.env.DSH_HOME = '~/custom-home'
  process.env.DSH_AGENTS_HOME = '~\\agents-home'
  expect(skillRoots(cwd)).toEqual({
    user: join(homedir(), 'custom-home', 'skills'),
    project: join(cwd, '.dsh', 'skills'),
  })
  expect(agentRoots(cwd)).toEqual({
    user: join(homedir(), 'agents-home', 'skills'),
    project: join(cwd, '.agents', 'skills'),
  })
  process.env.DSH_HOME = '~'
  expect(skillRoots(cwd).user).toBe(join(homedir(), 'skills'))
})

it('accepts writes only inside the four scanned roots', async () => {
  const cwd = await workspaceRoot()
  process.env.DSH_HOME = join(cwd, 'dsh-home')
  process.env.DSH_AGENTS_HOME = join(cwd, 'agents-home')
  for (const path of [
    join(cwd, '.dsh', 'skills', 'project-skill', 'SKILL.md'),
    join(cwd, '.agents', 'skills', 'shared-skill', 'SKILL.md'),
    join(cwd, 'dsh-home', 'skills', 'user-skill', 'SKILL.md'),
    join(cwd, 'agents-home', 'skills', 'shared-user-skill', 'SKILL.md'),
  ]) expect(isWritableSkillPath(path, cwd)).toBe(true)
  expect(isWritableSkillPath(join(cwd, 'bundled', 'SKILL.md'), cwd)).toBe(false)
})

it('falls back to the workspace when no Git root exists above it', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'lepal-skill-roots-plain-'))
  directories.push(directory)
  expect(projectDirectory(directory)).toBe(directory)
})
