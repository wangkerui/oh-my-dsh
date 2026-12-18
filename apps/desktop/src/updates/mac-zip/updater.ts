/** ZIP-based updater for unsigned macOS builds that replaces the application bundle after exit. */

import { spawn, execFile } from 'node:child_process'
import { constants } from 'node:fs'
import { access, mkdir, mkdtemp, readdir, writeFile } from 'node:fs/promises'
import { basename, dirname, join, posix } from 'node:path'
import { promisify } from 'node:util'
import { app } from 'electron'
import { AppUpdater, type UpdateDownloadedEvent } from 'electron-updater'
import type { DownloadUpdateOptions } from 'electron-updater/out/AppUpdater.js'
import { findFile } from 'electron-updater/out/providers/Provider.js'

const execFileAsync = promisify(execFile)

const UPDATE_HELPER = `#!/bin/sh
set -u
pid="$1"
target="$2"
staged="$3"
log="$4"
write_log() { printf '%s %s\\n' "$(date -u '+%Y-%m-%dT%H:%M:%SZ')" "$*" >> "$log"; }
launch_app() {
  if [ -n "\${DSH_DESKTOP_USER_DATA_DIR:-}" ]; then
    executable=$(/usr/bin/plutil -extract CFBundleExecutable raw -o - "$1/Contents/Info.plist" 2>/dev/null || true)
    if [ -n "$executable" ] && [ -x "$1/Contents/MacOS/$executable" ]; then
      nohup "$1/Contents/MacOS/$executable" >/dev/null 2>&1 &
      return $?
    fi
  fi
  open -n "$1"
}
write_log "waiting for process $pid"
count=0
while kill -0 "$pid" 2>/dev/null; do
  count=$((count + 1))
  if [ "$count" -ge 900 ]; then
    write_log "timed out waiting for process $pid"
    exit 1
  fi
  sleep 0.2
done
write_log "process exited; replacing $target"
backup="\${target}.update-backup"
rm -rf "$backup" 2>/dev/null || true
if ! mv "$target" "$backup"; then
  write_log "cannot move current application aside"
  launch_app "$target" 2>/dev/null || true
  exit 1
fi
if ! mv "$staged" "$target"; then
  write_log "cannot move staged application into place"
  mv "$backup" "$target" 2>/dev/null || true
  launch_app "$target" 2>/dev/null || true
  exit 1
fi
if ! launch_app "$target"; then
  write_log "cannot launch updated application; restoring previous application"
  rm -rf "$target" 2>/dev/null || true
  mv "$backup" "$target" 2>/dev/null || true
  launch_app "$target" 2>/dev/null || true
  exit 1
fi
write_log "update launched"
rm -rf "$backup" 2>/dev/null || true
exit 0
`

interface PreparedUpdate {
  readonly targetApp: string
  readonly stagedApp: string
  readonly helperPath: string
  readonly logPath: string
  readonly version: string
}

interface DownloadTransport {
  download(url: URL, destination: string, options: object): Promise<Array<string>>
}

/**
 * Resolve the application bundle containing an installed executable.
 * @param executable - Absolute path of the running executable.
 * @returns The enclosing `.app` bundle path.
 */
export function macAppBundlePath(executable: string): string {
  let current = posix.resolve(executable)
  while (current !== posix.dirname(current)) {
    if (current.endsWith('.app')) return current
    current = posix.dirname(current)
  }
  throw new Error(`desktop update: ${executable} is not inside a macOS application bundle`)
}

async function findAppBundle(root: string, name: string, depth = 0): Promise<string | undefined> {
  if (depth > 3) return undefined
  for (const entry of await readdir(root, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue
    const candidate = join(root, entry.name)
    if (entry.name === name) return candidate
    const nested = await findAppBundle(candidate, name, depth + 1)
    if (nested !== undefined) return nested
  }
  return undefined
}

async function ditto(...args: string[]): Promise<void> {
  await execFileAsync('/usr/bin/ditto', args, { encoding: 'utf8' })
}

async function removeTree(path: string): Promise<void> {
  await execFileAsync('/bin/rm', ['-rf', '--', path], { encoding: 'utf8', timeout: 30_000 })
}

async function plistValue(bundle: string, key: string): Promise<string> {
  const result = await execFileAsync('/usr/bin/plutil',
    ['-extract', key, 'raw', '-o', '-', join(bundle, 'Contents', 'Info.plist')], { encoding: 'utf8' })
  const value = result.stdout.trim()
  if (value === '') throw new Error(`desktop update: ${key} is empty in ${bundle}`)
  return value
}

function updateWorkspace(): string {
  return join(app.getPath('userData'), 'unsigned-updates')
}

/**
 * Install a verified macOS ZIP by replacing the application bundle after this process exits.
 * Squirrel.Mac requires a stable code-signing requirement, which unsigned builds do not have.
 */
export class MacZipUpdater extends AppUpdater {
  private prepared: PreparedUpdate | undefined
  private installStarted = false

  constructor() {
    super(undefined)
  }

  protected override async doDownloadUpdate(options: DownloadUpdateOptions): Promise<Array<string>> {
    const files = options.updateInfoAndProvider.provider.resolveFiles(options.updateInfoAndProvider.info)
    const zipFileInfo = findFile(files, 'zip', ['pkg', 'dmg'])
    if (zipFileInfo === undefined || zipFileInfo === null) {
      throw new Error('desktop update: the macOS feed does not contain a ZIP payload')
    }
    return this.executeDownload({
      fileExtension: 'zip',
      fileInfo: zipFileInfo,
      downloadUpdateOptions: options,
      task: async (destinationFile, downloadOptions) => {
        const transport = this as object as { httpExecutor: DownloadTransport }
        await transport.httpExecutor.download(zipFileInfo.url, destinationFile, downloadOptions)
      },
      done: async (event) => {
        await this.prepare(event)
        this.dispatchUpdateDownloaded(event)
      },
    })
  }

  private async prepare(event: UpdateDownloadedEvent): Promise<void> {
    const root = updateWorkspace()
    await mkdir(root, { recursive: true })
    const workspace = await mkdtemp(join(root, 'attempt-'))
    for (const entry of await readdir(root)) {
      const candidate = join(root, entry)
      if (candidate === workspace) continue
      await removeTree(candidate).catch((error: unknown) => {
        this._logger.warn(`desktop update: cannot remove stale macOS update directory ${candidate}: ${String(error)}`)
      })
    }
    const extracted = join(workspace, 'extracted')
    await mkdir(extracted, { recursive: true })
    await ditto('-x', '-k', event.downloadedFile, extracted)
    const targetApp = macAppBundlePath(app.getPath('exe'))
    const targetName = basename(targetApp)
    const sourceApp = await findAppBundle(extracted, targetName)
    if (sourceApp === undefined) {
      throw new Error(`desktop update: the ZIP does not contain ${targetName}`)
    }
    const [actualVersion, actualId, expectedId] = await Promise.all([
      plistValue(sourceApp, 'CFBundleShortVersionString'),
      plistValue(sourceApp, 'CFBundleIdentifier'),
      plistValue(targetApp, 'CFBundleIdentifier'),
    ])
    if (actualVersion !== event.version) {
      throw new Error(`desktop update: ZIP version ${actualVersion} does not match feed version ${event.version}`)
    }
    if (actualId !== expectedId) {
      throw new Error(`desktop update: ZIP bundle identifier ${actualId} does not match ${expectedId}`)
    }
    const targetParent = dirname(targetApp)
    await access(targetParent, constants.W_OK)
    const stagedApp = join(targetParent, `${targetName}.update-staged`)
    await removeTree(stagedApp)
    await ditto(sourceApp, stagedApp)
    const executable = basename(app.getPath('exe'))
    await access(join(stagedApp, 'Contents', 'MacOS', executable), constants.X_OK)
    const helperPath = join(workspace, 'apply-update.sh')
    const logPath = join(workspace, 'install.log')
    await writeFile(helperPath, UPDATE_HELPER, { mode: 0o700 })
    this.prepared = { targetApp, stagedApp, helperPath, logPath, version: event.version }
    await removeTree(extracted).catch((error: unknown) => {
      this._logger.warn(`desktop update: cannot remove extracted macOS update ${extracted}: ${String(error)}`)
    })
  }

  override quitAndInstall(): void {
    const prepared = this.prepared
    if (prepared === undefined) throw new Error('desktop update: macOS update is not prepared')
    if (this.installStarted) return
    this.installStarted = true
    const child = spawn('/bin/sh',
      [prepared.helperPath, String(process.pid), prepared.targetApp, prepared.stagedApp, prepared.logPath],
      { detached: true, stdio: 'ignore' })
    child.once('error', (error) => { console.error('desktop update: cannot launch macOS update helper', error) })
    child.unref()
    this.app.quit()
  }

  /** Remove a prepared ZIP target when the selected channel or update target is retired. */
  async discardPreparedUpdate(): Promise<void> {
    const prepared = this.prepared
    this.prepared = undefined
    if (prepared !== undefined) await removeTree(prepared.stagedApp)
    await removeTree(updateWorkspace())
  }
}
