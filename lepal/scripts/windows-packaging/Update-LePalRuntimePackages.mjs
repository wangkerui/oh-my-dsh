/**
 * 把已重新打包的工作区包同步进当前工作树的 win-x64 已准备运行时，并重写完整性清单。
 * 只更新原运行时中已存在的包文件；新增/删除包或运行时本身缺失时仍应运行完整打包。
 * 用法：node --import tsx/esm Update-LePalRuntimePackages.mjs --root <worktree> --package packages/client/ui-lepal-auth [--package ...]
 */
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { spawnSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'

const argv = process.argv.slice(2)
let root = process.cwd()
const packageDirs = []
for (let index = 0; index < argv.length; index += 1) {
  if (argv[index] === '--root' && index + 1 < argv.length) { root = argv[++index]; continue }
  if (argv[index] === '--package' && index + 1 < argv.length) { packageDirs.push(argv[++index]); continue }
  throw new Error(`Unknown or incomplete argument: ${argv[index]}`)
}
root = resolve(root)
if (packageDirs.length === 0) throw new Error('At least one --package <repo-relative-dir> is required')

const target = join(root, 'apps', 'desktop', '.desktop-build', 'targets', 'win-x64')
const dshRoot = join(target, 'dsh')
const packedDsh = join(target, 'packed', 'dsh')
const descriptorPath = join(dshRoot, 'desktop-runtime.json')
if (!existsSync(descriptorPath)) throw new Error(`Prepared runtime descriptor missing: ${descriptorPath}`)
const descriptor = JSON.parse(readFileSync(descriptorPath, 'utf8'))
const { writeDesktopRuntimeAsync } = await import(pathToFileURL(join(root, 'apps', 'desktop', 'src', 'runtime-tree.ts')).href)
const tar = existsSync(join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe'))
  ? join(process.env.SystemRoot, 'System32', 'tar.exe')
  : 'tar.exe'

const pending = []
try {
  for (const packageDir of packageDirs) {
    const absolutePackage = resolve(root, packageDir)
    const manifest = JSON.parse(readFileSync(join(absolutePackage, 'package.json'), 'utf8'))
    if (typeof manifest.name !== 'string' || typeof manifest.version !== 'string') {
      throw new Error(`Invalid package manifest: ${absolutePackage}`)
    }
    const archiveName = `${manifest.name.replace(/^@/u, '').replaceAll('/', '-')}-${manifest.version}.tgz`
    const archive = join(packedDsh, archiveName)
    if (!existsSync(archive)) throw new Error(`Updated package tarball missing: ${archive}`)
    const temp = mkdtempSync(join(tmpdir(), 'lepal-fast-runtime-'))
    pending.push(temp)
    const extracted = spawnSync(tar, ['-xzf', archive, '-C', temp], { encoding: 'utf8' })
    if (extracted.status !== 0) throw new Error(`tar failed for ${archive}: ${extracted.stderr ?? extracted.error}`)
    const packagePrefix = `node_modules/${manifest.name}/`
    const entries = descriptor.files.filter((entry) => entry.path.startsWith(packagePrefix))
    if (entries.length === 0) {
      throw new Error(`Package is not present in the prepared runtime; run the full packaging flow first: ${manifest.name}`)
    }
    const installed = join(dshRoot, 'node_modules', ...manifest.name.split('/'))
    for (const entry of entries) {
      const relative = entry.path.slice(packagePrefix.length)
      const source = join(temp, 'package', ...relative.split('/'))
      if (!existsSync(source)) throw new Error(`File from prepared runtime is absent from new tarball: ${manifest.name}/${relative}`)
      const destination = join(installed, ...relative.split('/'))
      mkdirSync(dirname(destination), { recursive: true })
      copyFileSync(source, destination)
    }
    console.log(`LePal runtime package refreshed: ${manifest.name} (${entries.length} existing runtime files)`)
  }

  const next = await writeDesktopRuntimeAsync(
    dshRoot,
    descriptor.release,
    descriptor.sharedPackages.map((entry) => entry.name),
    { platform: 'win32', arch: 'x64' },
  )
  console.log(`LePal runtime descriptor rewritten: files=${next.files.length}`)
  for (const packageDir of packageDirs) {
    const manifest = JSON.parse(readFileSync(join(resolve(root, packageDir), 'package.json'), 'utf8'))
    const prefix = `node_modules/${manifest.name}/`
    for (const suffix of ['lib/client.js', 'lib/index.js']) {
      const entry = next.files.find((item) => item.path === prefix + suffix)
      if (entry) console.log(`${manifest.name}/${suffix}: bytes=${entry.bytes} sha256=${entry.sha256}`)
    }
  }
} finally {
  for (const temp of pending) rmSync(temp, { recursive: true, force: true })
}
