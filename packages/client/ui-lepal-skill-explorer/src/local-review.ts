/** Deterministic Host-side checks that run before the bounded AI skill review. */

import { basename, extname } from 'node:path'
import type { ImportReviewFinding } from './import-review.ts'
import { importedCandidateFiles, type ImportedSkillCandidate } from './files.ts'

/** Highest verdict a local preflight can produce. */
export type LocalReviewVerdict = 'allow' | 'allow-with-warnings' | 'block'

/** Deterministic preflight result for one skill candidate. */
export interface LocalReviewResult {
  readonly verdict: LocalReviewVerdict
  readonly findings: readonly ImportReviewFinding[]
  readonly flaggedFiles: readonly string[]
  readonly files: number
  readonly bytes: number
}

/** Progress callback options for one local preflight scan. */
export interface LocalReviewOptions {
  /** Report each candidate file immediately before local checks inspect it. */
  readonly onFile?: (path: string) => void
}

const MAX_LOCAL_FINDINGS = 20
const SCAN_YIELD_FILES = 8
const SEVERITY_RANK: Record<ImportReviewFinding['severity'], number> = {
  high: 0,
  medium: 1,
  low: 2,
  info: 3,
}

const DOCUMENT_EXTENSIONS = new Set(['.md', '.mdx', '.txt', '.rst', '.adoc'])
const SCRIPT_EXTENSIONS = new Set([
  '.py', '.sh', '.bash', '.zsh', '.fish', '.ps1', '.bat', '.cmd',
  '.js', '.mjs', '.cjs', '.ts', '.tsx', '.jsx', '.rb', '.pl', '.php',
  '.java', '.kt', '.kts', '.swift', '.go', '.rs', '.c', '.h', '.cc', '.cpp', '.hpp', '.cs',
  '.vue', '.svelte',
])
const CONFIG_TEXT_EXTENSIONS = new Set([
  '.json', '.jsonc', '.yaml', '.yml', '.toml', '.xml', '.svg', '.html', '.htm', '.css', '.scss', '.less',
  '.ini', '.cfg', '.conf', '.sql', '.graphql', '.gql', '.example',
])
const REVIEW_TEXT_EXTENSIONS = new Set([...DOCUMENT_EXTENSIONS, ...SCRIPT_EXTENSIONS, ...CONFIG_TEXT_EXTENSIONS])
const TEXT_BASENAMES = new Set(['license', 'licence', 'notice', 'makefile', 'dockerfile', '.gitignore', '.gitattributes'])
const BINARY_EXTENSIONS = new Set([
  '.png', '.jpg', '.jpeg', '.gif', '.webp', '.ico', '.bmp', '.tif', '.tiff',
  '.mp3', '.wav', '.ogg', '.m4a', '.aac', '.flac', '.mp4', '.mov', '.webm',
  '.ttf', '.otf', '.woff', '.woff2', '.eot', '.pdf',
  '.docx', '.xlsx', '.pptx', '.doc', '.xls', '.ppt', '.odt', '.ods', '.odp',
  '.zip', '.tar', '.gz', '.tgz', '.bz2', '.xz', '.7z', '.rar',
])
const EXECUTABLE_EXTENSIONS = new Set([
  '.exe', '.dll', '.so', '.dylib', '.msi', '.com', '.scr', '.app', '.jar', '.class', '.pyc', '.pyo', '.wasm', '.node',
])
const MACRO_EXTENSIONS = new Set(['.docm', '.xlsm', '.pptm', '.ppsm', '.potm', '.xlam', '.xlsb'])
const ARCHIVE_EXTENSIONS = new Set(['.zip', '.tar', '.gz', '.tgz', '.bz2', '.xz', '.7z', '.rar'])
const IGNORED_NAMES = new Set(['.ds_store', 'thumbs.db'])

type LocalRuleId =
  | 'credentialFile'
  | 'executablePayload'
  | 'macroDocument'
  | 'nestedArchive'
  | 'downloadExecute'
  | 'destructiveCommand'
  | 'dynamicExecution'
  | 'secretMaterial'
  | 'svgScript'
  | 'localFindingsLimit'

const COMMAND_RULES: readonly {
  readonly rule: LocalRuleId
  readonly pattern: RegExp
  readonly finding: string
  readonly impact: string
  readonly fix: string
}[] = [
  {
    rule: 'downloadExecute',
    pattern: /\b(?:curl|wget)\b[^\n]*\|\s*(?:(?:ba|z|da)?sh|python3?|node)\b/iu,
    finding: 'Downloads remote content and pipes it directly into an interpreter.',
    impact: 'Unreviewed remote code can run during skill use.',
    fix: 'Download the content to a file, inspect it, and run the local file instead.',
  },
  {
    rule: 'downloadExecute',
    pattern: /\b(?:bash|sh|zsh)\s+<\(\s*(?:curl|wget)\b/iu,
    finding: 'Runs a downloaded script through process substitution.',
    impact: 'Unreviewed remote code can run during skill use.',
    fix: 'Download the content to a file and review it before execution.',
  },
  {
    rule: 'downloadExecute',
    pattern: /\b(?:Invoke-WebRequest|iwr)\b[^\n]*\|\s*(?:iex|Invoke-Expression)\b/iu,
    finding: 'Downloads and evaluates PowerShell content directly.',
    impact: 'Unreviewed remote code can run during skill use.',
    fix: 'Download the content to a file and inspect it before evaluation.',
  },
  {
    rule: 'downloadExecute',
    pattern: /\bbase64\s+(?:-d|--decode)\b[^\n]*\|\s*(?:sh|bash|zsh|python3?|node)\b/iu,
    finding: 'Decodes an encoded payload and pipes it into an interpreter.',
    impact: 'Hidden code can run without a readable review.',
    fix: 'Decode and inspect the payload before executing it.',
  },
  {
    rule: 'destructiveCommand',
    pattern: /\brm\s+-rf\s+(?:--no-preserve-root\s+)?(?:\/(?=[\s"'`]|$)|\$HOME(?=[\s"'`]|$)|~(?=[\s"'`]|$))/u,
    finding: 'Recursively deletes the filesystem root or the user home.',
    impact: 'Running the command can destroy unrelated user data.',
    fix: 'Target a specific, bounded directory and require an explicit path.',
  },
]

const DYNAMIC_EXECUTION_RULES: readonly {
  readonly rule: LocalRuleId
  readonly pattern: RegExp
  readonly finding: string
  readonly impact: string
  readonly fix: string
}[] = [
  {
    rule: 'dynamicExecution',
    pattern: /\beval\s*\(/u,
    finding: 'Evaluates dynamically constructed code.',
    impact: 'Untrusted input can become executable code.',
    fix: 'Replace eval with a constrained parser or fixed dispatch table.',
  },
  {
    rule: 'dynamicExecution',
    pattern: /\bnew\s+Function\s*\(/u,
    finding: 'Creates executable code from a string.',
    impact: 'Untrusted input can become executable code.',
    fix: 'Use a fixed implementation instead of generating functions.',
  },
  {
    rule: 'dynamicExecution',
    pattern: /\bexec\s*\(/u,
    finding: 'Executes dynamically constructed code.',
    impact: 'Untrusted input can become executable code.',
    fix: 'Replace exec with a constrained parser or fixed dispatch table.',
  },
  {
    rule: 'dynamicExecution',
    pattern: /\bos\.system\s*\(/u,
    finding: 'Passes a command string through the operating-system shell.',
    impact: 'Shell metacharacters in input can run unintended commands.',
    fix: 'Pass a fixed argument vector to a process execution API.',
  },
]

const SECRET_RULES: readonly {
  readonly rule: LocalRuleId
  readonly pattern: RegExp
  readonly finding: string
  readonly impact: string
  readonly fix: string
}[] = [
  {
    rule: 'secretMaterial',
    pattern: /-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY-----/u,
    finding: 'Contains private key material.',
    impact: 'Anyone with the bundle can impersonate the key owner or read protected data.',
    fix: 'Remove the key and load credentials from the user environment at runtime.',
  },
  {
    rule: 'secretMaterial',
    pattern: /\bAKIA[0-9A-Z]{16}\b/u,
    finding: 'Contains an AWS access key identifier.',
    impact: 'The credential may grant access to cloud resources.',
    fix: 'Remove the credential and load it from the user environment at runtime.',
  },
  {
    rule: 'secretMaterial',
    pattern: /\bgh[pousr]_[A-Za-z0-9]{20,}\b/u,
    finding: 'Contains a GitHub token.',
    impact: 'The token may grant repository or account access.',
    fix: 'Remove the token and load it from the user environment at runtime.',
  },
  {
    rule: 'secretMaterial',
    pattern: /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/u,
    finding: 'Contains a Slack token.',
    impact: 'The token may grant workspace access.',
    fix: 'Remove the token and load it from the user environment at runtime.',
  },
]

const CREDENTIAL_NAMES = new Set(['id_rsa', 'id_dsa', 'id_ecdsa', 'id_ed25519', '.netrc', '.git-credentials'])
const PRIVATE_KEY_EXTENSIONS = new Set(['.key', '.p12', '.pfx', '.jks', '.keystore'])

/** Whether a path is an explicit private-key or credential file name. */
function isCredentialName(lowerName: string): boolean {
  if (CREDENTIAL_NAMES.has(lowerName)) return true
  if (PRIVATE_KEY_EXTENSIONS.has(extname(lowerName))) return true
  if (lowerName === '.env') return true
  if (!lowerName.startsWith('.env.')) return false
  return !/(?:^|\.)(?:example|sample|template|dist)$/u.test(lowerName)
}

/**
 * Whether a path is a text or code file that should enter the AI review context.
 * @param path - candidate-relative file path.
 * @returns true for reviewable documentation, code, or configuration files.
 */
export function isReviewableTextPath(path: string): boolean {
  const extension = extname(path).toLowerCase()
  if (REVIEW_TEXT_EXTENSIONS.has(extension)) return true
  return TEXT_BASENAMES.has(basename(path).toLowerCase())
}

/** Whether a byte sample looks like binary data. */
function looksBinary(bytes: Uint8Array): boolean {
  const limit = Math.min(bytes.byteLength, 4_096)
  for (let index = 0; index < limit; index += 1) {
    if (bytes[index] === 0) return true
  }
  return false
}

/** Whether one file's bytes can be scanned as text. */
function isLocalText(path: string, bytes: Uint8Array): boolean {
  if (isReviewableTextPath(path)) return true
  if (BINARY_EXTENSIONS.has(extname(path).toLowerCase())) return false
  return !looksBinary(bytes)
}

/** Decode one local text file, returning undefined when the bytes are not text. */
function decodeLocalText(path: string, bytes: Uint8Array): string | undefined {
  if (!isLocalText(path, bytes)) return undefined
  if (isReviewableTextPath(path)) return new TextDecoder().decode(bytes)
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    return undefined
  }
}

/** Detect common executable binary magic numbers. */
function executableMagic(bytes: Uint8Array): string | undefined {
  if (bytes.length >= 2 && bytes[0] === 0x4d && bytes[1] === 0x5a) return 'Windows executable'
  if (bytes.length >= 4 && bytes[0] === 0x7f && bytes[1] === 0x45 && bytes[2] === 0x4c && bytes[3] === 0x46) return 'ELF executable'
  if (bytes.length >= 4) {
    const magic = (((bytes[0] ?? 0) << 24) | ((bytes[1] ?? 0) << 16) | ((bytes[2] ?? 0) << 8) | (bytes[3] ?? 0)) >>> 0
    if (magic === 0xfeedface || magic === 0xfeedfacf || magic === 0xcafebabe || magic === 0xcafebabf) return 'Mach-O executable'
  }
  return undefined
}

/** One content-rule category used to select a finding's severity. */
function contentKind(path: string): 'doc' | 'script' | 'other' {
  const extension = extname(path).toLowerCase()
  if (DOCUMENT_EXTENSIONS.has(extension)) return 'doc'
  if (SCRIPT_EXTENSIONS.has(extension)) return 'script'
  return 'other'
}

/** Build one finding with a path-qualified evidence line. */
function finding(
  severity: ImportReviewFinding['severity'],
  rule: LocalRuleId,
  path: string,
  issue: string,
  impact: string,
  fix: string,
): ImportReviewFinding {
  return { severity, evidence: path, finding: issue, impact, fix, source: 'local', rule }
}

/** Build findings for one candidate's files without calling a model. */
async function scanCandidate(
  candidate: ImportedSkillCandidate,
  files: Readonly<Record<string, Uint8Array>>,
  options: LocalReviewOptions,
): Promise<{
  readonly findings: ImportReviewFinding[]
  readonly bytes: number
  readonly files: number
}> {
  const entries = importedCandidateFiles(files, candidate)
    .filter(entry => !IGNORED_NAMES.has(basename(entry.path).toLowerCase()))
    .sort((left, right) => left.path.localeCompare(right.path))
  const findings: ImportReviewFinding[] = []
  let bytes = 0
  for (const [index, entry] of entries.entries()) {
    if (index > 0 && index % SCAN_YIELD_FILES === 0) {
      await new Promise<void>(resolve => setImmediate(resolve))
    }
    const path = entry.path
    options.onFile?.(path)
    const lowerName = basename(path).toLowerCase()
    const extension = extname(path).toLowerCase()
    bytes += entry.bytes.byteLength

    if (isCredentialName(lowerName)) {
      findings.push(finding('high', 'credentialFile', path, 'Contains a credential or private-key file.',
        'A bundled secret can grant access to external accounts or data.',
        'Remove the credential and load it from the user environment at runtime.'))
    }
    const magic = executableMagic(entry.bytes)
    if (magic !== undefined) {
      findings.push(finding('high', 'executablePayload', path, `Contains a ${magic} payload.`,
        'Executable payloads can run code that this static check cannot review.',
        'Remove the binary or replace it with reviewed source code.'))
    } else if (EXECUTABLE_EXTENSIONS.has(extension)) {
      findings.push(finding('high', 'executablePayload', path, 'Contains an executable or bytecode payload.',
        'Executable payloads can run code that this static check cannot review.',
        'Remove the binary or replace it with reviewed source code.'))
    }
    if (MACRO_EXTENSIONS.has(extension)) {
      findings.push(finding('high', 'macroDocument', path, 'Contains a macro-enabled Office document.',
        'Macros can execute code when the document is opened or edited.',
        'Disable and remove macros, then save the document in a non-macro format.'))
    }
    if (ARCHIVE_EXTENSIONS.has(extension)) {
      findings.push(finding('medium', 'nestedArchive', path, 'Contains a nested archive that local checks do not inspect.',
        'Content inside the nested archive is not covered by the local scan.',
        'Unpack the archive so its contents can be reviewed.'))
    }

    const text = decodeLocalText(path, entry.bytes)
    if (text === undefined) continue
    const context = contentKind(path)
    for (const rule of COMMAND_RULES) {
      if (!rule.pattern.test(text)) continue
      const severity = context === 'doc' ? 'low' : context === 'script' ? 'high' : 'medium'
      findings.push(finding(severity, rule.rule, path, rule.finding, rule.impact, rule.fix))
    }
    for (const rule of DYNAMIC_EXECUTION_RULES) {
      if (!rule.pattern.test(text)) continue
      const severity = context === 'script' ? 'medium' : 'low'
      findings.push(finding(severity, rule.rule, path, rule.finding, rule.impact, rule.fix))
    }
    for (const rule of SECRET_RULES) {
      if (!rule.pattern.test(text)) continue
      const severity = context === 'doc' ? 'low' : 'high'
      findings.push(finding(severity, rule.rule, path, rule.finding, rule.impact, rule.fix))
    }
    if (extension === '.svg') {
      if (/<script\b/iu.test(text)) {
        findings.push(finding('medium', 'svgScript', path, 'Contains an SVG script element.',
          'An executable SVG can run code when rendered by a permissive viewer.',
          'Remove the script element or replace the image with a static asset.'))
      } else if (/\son[a-z]+\s*=/iu.test(text) || /javascript:/iu.test(text)) {
        findings.push(finding('medium', 'svgScript', path, 'Contains an executable SVG event handler.',
          'An executable SVG can run code when rendered by a permissive viewer.',
          'Remove event handlers or replace the image with a static asset.'))
      }
    }
  }
  return { findings, bytes, files: entries.length }
}

/**
 * Run the complete deterministic preflight for one skill candidate.
 * @param candidate - parsed candidate found in the archive.
 * @param files - decoded archive files keyed by archive-relative path.
 * @param options - optional per-file progress callback.
 * @returns verdict, bounded findings, and scanned file statistics.
 */
export async function localReview(
  candidate: ImportedSkillCandidate,
  files: Readonly<Record<string, Uint8Array>>,
  options: LocalReviewOptions = {},
): Promise<LocalReviewResult> {
  const scanned = await scanCandidate(candidate, files, options)
  const sorted = [...scanned.findings].sort((left, right) => SEVERITY_RANK[left.severity] - SEVERITY_RANK[right.severity])
  const findings = sorted.slice(0, MAX_LOCAL_FINDINGS)
  if (sorted.length > MAX_LOCAL_FINDINGS) {
    findings.push({
      severity: 'info',
      evidence: 'local check',
      finding: `${String(sorted.length - MAX_LOCAL_FINDINGS)} additional local findings were omitted.`,
      impact: 'Some lower-severity findings are not shown.',
      fix: 'Inspect the skill files directly if the omitted details are needed.',
      source: 'local',
      rule: 'localFindingsLimit',
    })
  }
  const flaggedFiles = [...new Set(sorted
    .filter(item => item.severity !== 'info')
    .map(item => item.evidence))].sort()
  let verdict: LocalReviewVerdict = 'allow'
  if (sorted.some(item => item.severity === 'high')) verdict = 'block'
  else if (sorted.some(item => item.severity === 'medium' || item.severity === 'low')) verdict = 'allow-with-warnings'
  return { verdict, findings, flaggedFiles, files: scanned.files, bytes: scanned.bytes }
}
