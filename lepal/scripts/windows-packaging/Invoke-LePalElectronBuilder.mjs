/**
 * 直接运行 electron-builder，使用目标工作树自己的 .env.windows 与 Desktop 构建环境。
 * 用法：node --import tsx/esm Invoke-LePalElectronBuilder.mjs --root <worktree> [--compression 1]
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
const compressionText = option('compression', undefined)
if (compressionText !== undefined && !/^[0-9]$/u.test(compressionText)) {
  throw new Error('--compression must be an integer from 0 to 9')
}
const importModule = async (relative) => import(pathToFileURL(join(root, relative)).href)
const { loadDesktopPackageEnvironment } = await importModule('apps/desktop/scripts/desktop-package-environment.mjs')
const { desktopElectronBuilderEnvironment } = await importModule('apps/desktop/scripts/package-target.ts')
const { desktopBuildCommitEnvironment, readDesktopBuildCommit } = await importModule('apps/desktop/scripts/desktop-build-commit.mjs')
const { DESKTOP_BUILD_VERSION_ENV } = await importModule('apps/desktop/scripts/desktop-build-version.mjs')

const environment = loadDesktopPackageEnvironment('win32', process.env, app, { unsigned: true, prepareOnly: false })
const productVersion = JSON.parse(readFileSync(join(app, 'package.json'), 'utf8')).version
environment[DESKTOP_BUILD_VERSION_ENV] = productVersion
Object.assign(environment, desktopBuildCommitEnvironment(readDesktopBuildCommit(root)))
const builderEnvironment = desktopElectronBuilderEnvironment({
  ...environment,
  DSH_DESKTOP_TARGET_PLATFORM: 'win32',
  DSH_DESKTOP_TARGET_ARCH: 'x64',
}, true)
if (compressionText !== undefined) builderEnvironment.ELECTRON_BUILDER_COMPRESSION_LEVEL = compressionText

const cli = join(app, 'node_modules', 'electron-builder', 'out', 'cli', 'cli.js')
if (!existsSync(cli)) throw new Error(`electron-builder CLI not found in worktree: ${cli}`)
console.log(`LePal electron-builder root: ${root}`)
console.log(`LePal electron-builder compression: ${builderEnvironment.ELECTRON_BUILDER_COMPRESSION_LEVEL ?? '(config default)'}`)
console.log(`LePal electron-builder auto-update: disabled=${builderEnvironment.DSH_DESKTOP_UPDATES_DISABLED === '1'} portal=${builderEnvironment.LEPAL_PORTAL_URL ?? environment.LEPAL_PORTAL_URL ?? ''} releaseId=${builderEnvironment.DOWNLOAD_TEST_RELEASE_ID ?? ''} channel=${builderEnvironment.DSH_DESKTOP_UPDATE_CHANNEL ?? ''}`)
console.log(`LePal electron-builder feedback auth: ${builderEnvironment.LEPAL_FEEDBACK_SERVER_TOKEN ? 'WARNING static token configured' : 'LePal OAuth via lepal-auth (no static ingest token)'}`)
console.log(`LePal electron-builder CLI: ${cli}`)
if (dryRun) {
  console.log('LEPAL_BUILDER_DRY_RUN=1')
  process.exit(0)
}
const result = spawnSync(process.execPath, [
  cli, '--config', 'electron-builder.config.mjs', '--win', '--x64', '--publish', 'never',
], { cwd: app, env: builderEnvironment, stdio: 'inherit' })
if (result.error) console.error(result.error)
console.log(`LEPAL_BUILDER_EXIT=${result.status ?? 1}`)
process.exit(result.status ?? 1)
