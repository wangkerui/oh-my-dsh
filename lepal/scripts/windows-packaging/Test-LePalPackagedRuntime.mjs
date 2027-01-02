/**
 * 对当前工作树已生成的 win-unpacked 运行 packaged runtime smoke。
 * 用法：node --import tsx/esm Test-LePalPackagedRuntime.mjs --root <worktree> [--pnpm <pnpm.exe>]
 */
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

function option(name, fallback = undefined) {
  const index = process.argv.indexOf(`--${name}`)
  if (index >= 0 && index + 1 < process.argv.length) return process.argv[index + 1]
  return fallback
}

const root = resolve(option('root', process.cwd()))
const app = join(root, 'apps', 'desktop')
const dryRun = process.argv.includes('--dry-run')
const pnpm = option('pnpm', process.env.LEPAL_PNPM_EXE ?? join(process.env.APPDATA ?? '', 'npm', 'node_modules', 'pnpm', 'pnpm.exe'))
if (!existsSync(pnpm)) throw new Error(`pnpm executable not found: ${pnpm}`)
const importModule = async (relative) => import(pathToFileURL(join(root, relative)).href)
const { loadDesktopPackageEnvironment } = await importModule('apps/desktop/scripts/desktop-package-environment.mjs')
const { desktopElectronBuilderEnvironment } = await importModule('apps/desktop/scripts/package-target.ts')
const { desktopBuildCommitEnvironment, readDesktopBuildCommit } = await importModule('apps/desktop/scripts/desktop-build-commit.mjs')
const { DESKTOP_BUILD_VERSION_ENV } = await importModule('apps/desktop/scripts/desktop-build-version.mjs')

const environment = loadDesktopPackageEnvironment('win32', process.env, app, { unsigned: true, prepareOnly: false })
environment[DESKTOP_BUILD_VERSION_ENV] = JSON.parse(readFileSync(join(app, 'package.json'), 'utf8')).version
Object.assign(environment, desktopBuildCommitEnvironment(readDesktopBuildCommit(root)))
const targetEnv = {
  ...desktopElectronBuilderEnvironment(environment, true),
  DSH_DESKTOP_MACOS_SKIP_NOTARIZATION: '0',
  DSH_DESKTOP_TARGET_PLATFORM: 'win32',
  DSH_DESKTOP_TARGET_ARCH: 'x64',
}
console.log(`LePal packaged smoke root: ${root}`)
console.log(`LePal packaged smoke pnpm: ${pnpm}`)
if (dryRun) {
  console.log('LEPAL_SMOKE_DRY_RUN=1')
  process.exit(0)
}
const result = spawnSync(pnpm, ['exec', 'tsx', 'scripts/smoke-packaged-runtime.ts', '--unsigned'], {
  cwd: app, env: targetEnv, stdio: 'inherit',
})
if (result.error) console.error(result.error)
console.log(`LEPAL_SMOKE_EXIT=${result.status ?? 1}`)
process.exit(result.status ?? 1)
