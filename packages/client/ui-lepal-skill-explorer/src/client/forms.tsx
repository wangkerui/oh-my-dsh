/** Create, edit, and import forms for the read/write LePal Skill Explorer. */
import { useEffect, useRef, useState } from 'react'
import {
  bytesToBase64, createSkill, importSkills, updateSkill,
  type ImportResult, type SkillDetail, type WorkspaceItem,
} from './api.ts'
import type { SkillExplorerKey } from './locales.ts'
import css from './panel.module.css'

type Translate = (key: SkillExplorerKey) => string

interface FormProps {
  readonly t: Translate
  readonly cwd?: string | undefined
  readonly workspaces: readonly WorkspaceItem[]
  readonly userRoot: string
  readonly onWorkspace: (path: string) => void
  readonly onSaved: () => void
  readonly onCancel: () => void
}

interface ImportProps {
  readonly t: Translate
  readonly cwd?: string | undefined
  readonly workspaces: readonly WorkspaceItem[]
  readonly userRoot: string
  readonly onWorkspace: (path: string) => void
}

/** The project skill directory for the selected Workspace. */
function projectSkillRoot(workspace: WorkspaceItem | undefined): string {
  return workspace === undefined ? '' : `${workspace.projectRoot.replace(/[\\/]$/u, '')}/.dsh/skills`
}

/** One Workspace option with its real path. */
function WorkspaceOptions({ workspaces }: { workspaces: readonly WorkspaceItem[] }) {
  return <>{workspaces.map(workspace => <option key={workspace.path} value={workspace.path}>
    {workspace.title} — {workspace.path}
  </option>)}</>
}

/** The project Workspace selector shown only for project-level operations. */
function WorkspaceField({ t, cwd, workspaces, onChange, disabled }: {
  readonly t: Translate
  readonly cwd?: string | undefined
  readonly workspaces: readonly WorkspaceItem[]
  readonly onChange: (path: string) => void
  readonly disabled?: boolean | undefined
}) {
  return <Field label={t('form.workspace')}><select value={cwd ?? ''} disabled={disabled} onChange={(event) => { onChange(event.target.value) }}>
    {workspaces.length === 0 ? <option value="">{t('form.workspace.none')}</option> : <WorkspaceOptions workspaces={workspaces} />}
  </select></Field>
}

/** Shared text field wrapper. */
function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <label className={css.field}><span className={css.fieldLabel}>{label}</span>{children}</label>
}

/** The selected Workspace descriptor, if any. */
function selectedWorkspace(workspaces: readonly WorkspaceItem[], cwd: string | undefined): WorkspaceItem | undefined {
  return workspaces.find(workspace => workspace.path === cwd)
}

/** Create a new skill under the user or project root. */
export function CreateTab({ t, cwd: initialCwd, workspaces, userRoot, onWorkspace, onSaved, onCancel }: FormProps) {
  const [cwd, setCwd] = useState(initialCwd)
  const [root, setRoot] = useState<'user' | 'project'>('user')
  useEffect(() => { setCwd(initialCwd) }, [initialCwd])
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [whenToUse, setWhenToUse] = useState('')
  const [content, setContent] = useState('# New skill\n\n## Workflow\n\n1. ')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const submit = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      await createSkill({ root, ...(cwd === undefined ? {} : { cwd }), name, description, ...(whenToUse === '' ? {} : { whenToUse }), content })
      onSaved()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : t('form.error'))
    } finally { setBusy(false) }
  }

  return <form className={css.form} onSubmit={(event) => { void submit(event) }}>
    <Field label={t('form.root')}><select value={root} onChange={(event) => { setRoot(event.target.value as 'user' | 'project') }}>
      <option value="user">{t('form.root.user')} — {userRoot}</option>
      <option value="project" disabled={cwd === undefined}>{t('form.root.project')} — {projectSkillRoot(selectedWorkspace(workspaces, cwd))}</option>
    </select></Field>
    {root === 'project' ? <WorkspaceField t={t} cwd={cwd} workspaces={workspaces} onChange={(path) => { setCwd(path); onWorkspace(path) }} /> : null}
    <Field label={t('form.name')}><input value={name} onChange={(event) => { setName(event.target.value) }} required pattern="[a-z0-9]+(?:-[a-z0-9]+)*" /></Field>
    <Field label={t('form.description')}><textarea value={description} onChange={(event) => { setDescription(event.target.value) }} required rows={2} /></Field>
    <Field label={t('form.when')}><textarea value={whenToUse} onChange={(event) => { setWhenToUse(event.target.value) }} rows={2} /></Field>
    <Field label={t('form.content')}><textarea value={content} onChange={(event) => { setContent(event.target.value) }} required rows={12} /></Field>
    {error === '' ? null : <p className={css.error} role="alert">{error}</p>}
    <div className={css.formActions}>
      <button type="button" className={css.secondary} onClick={onCancel}>{t('form.cancel')}</button>
      <button type="submit" className={css.primary} disabled={busy}>{busy ? t('form.saving') : t('form.save')}</button>
    </div>
  </form>
}

/** Props for the in-place editor. */
interface EditProps {
  readonly t: Translate
  readonly cwd?: string | undefined
  readonly skill: SkillDetail
  readonly onSaved: () => void
  readonly onCancel: () => void
}

/** Edit one existing skill, preserving its disabled state on the host. */
export function EditTab({ t, cwd, skill, onSaved, onCancel }: EditProps) {
  const [description, setDescription] = useState(skill.description)
  const [whenToUse, setWhenToUse] = useState(skill.whenToUse ?? '')
  const [content, setContent] = useState(skill.content)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const submit = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      await updateSkill({ name: skill.name, path: skill.path, ...(cwd === undefined ? {} : { cwd }), description, ...(whenToUse === '' ? {} : { whenToUse }), content })
      onSaved()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : t('form.error'))
    } finally { setBusy(false) }
  }

  return <form className={css.form} onSubmit={(event) => { void submit(event) }}>
    <Field label={t('form.name')}><input value={skill.name} readOnly /></Field>
    <Field label={t('form.description')}><textarea value={description} onChange={(event) => { setDescription(event.target.value) }} required rows={2} /></Field>
    <Field label={t('form.when')}><textarea value={whenToUse} onChange={(event) => { setWhenToUse(event.target.value) }} rows={2} /></Field>
    <Field label={t('form.content')}><textarea value={content} onChange={(event) => { setContent(event.target.value) }} required rows={12} /></Field>
    {error === '' ? null : <p className={css.error} role="alert">{error}</p>}
    <div className={css.formActions}>
      <button type="button" className={css.secondary} onClick={onCancel}>{t('form.cancel')}</button>
      <button type="submit" className={css.primary} disabled={busy}>{busy ? t('form.saving') : t('form.save')}</button>
    </div>
  </form>
}

/** Shared destination controls for archive and ClawPartner imports. */
export function ImportTargetFields({ t, root, cwd, workspaces, userRoot, disabled, onRoot, onWorkspace }: {
  readonly t: Translate
  readonly root: 'user' | 'project'
  readonly cwd?: string | undefined
  readonly workspaces: readonly WorkspaceItem[]
  readonly userRoot: string
  readonly disabled: boolean
  readonly onRoot: (root: 'user' | 'project') => void
  readonly onWorkspace: (path: string) => void
}) {
  return <>
    <Field label={t('form.root')}><select value={root} disabled={disabled}
      onChange={(event) => { onRoot(event.target.value as 'user' | 'project') }}>
      <option value="user">{t('form.root.user')} — {userRoot}</option>
      <option value="project" disabled={cwd === undefined}>{t('form.root.project')} — {projectSkillRoot(selectedWorkspace(workspaces, cwd))}</option>
    </select></Field>
    {root === 'project' ? <WorkspaceField t={t} cwd={cwd} workspaces={workspaces} disabled={disabled} onChange={onWorkspace} /> : null}
  </>
}

/** Import a zip or directory and keep its result report visible. */
export function ImportTab({ t, cwd: initialCwd, workspaces, userRoot, onWorkspace }: ImportProps) {
  const [cwd, setCwd] = useState(initialCwd)
  const [root, setRoot] = useState<'user' | 'project'>('user')
  useEffect(() => { setCwd(initialCwd) }, [initialCwd])
  const [mode, setMode] = useState<'zip' | 'directory'>('zip')
  const [source, setSource] = useState<{ archive: string } | { files: Record<string, string> }>()
  const [report, setReport] = useState<ImportResult>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const directory = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const input = directory.current
    if (input === null) return
    input.setAttribute('webkitdirectory', '')
    input.setAttribute('directory', '')
    return () => {
      input.removeAttribute('webkitdirectory')
      input.removeAttribute('directory')
    }
  }, [mode])

  const readZip = async (file: File | undefined): Promise<void> => {
    if (file === undefined) return
    setSource({ archive: bytesToBase64(new Uint8Array(await file.arrayBuffer())) })
    setReport(undefined)
  }

  const readDirectory = async (files: FileList | null): Promise<void> => {
    if (files === null || files.length === 0) return
    const selected: Record<string, string> = {}
    for (const file of [...files]) {
      const path = file.webkitRelativePath || file.name
      selected[path] = bytesToBase64(new Uint8Array(await file.arrayBuffer()))
    }
    setSource({ files: selected })
    setReport(undefined)
  }

  const submit = async (): Promise<void> => {
    setBusy(true)
    setError('')
    try {
      if (source === undefined) return
      setReport(await importSkills(root, source, cwd))
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : t('form.error'))
    } finally { setBusy(false) }
  }

  return <div className={css.form}>
    <ImportTargetFields t={t} root={root} cwd={cwd} workspaces={workspaces} userRoot={userRoot} disabled={busy}
      onRoot={setRoot} onWorkspace={(path) => { setCwd(path); onWorkspace(path) }} />
    <div className={css.modeBar} role="tablist">
      <button type="button" role="tab" aria-selected={mode === 'zip'} onClick={() => { setMode('zip') }}>{t('form.mode.zip')}</button>
      <button type="button" role="tab" aria-selected={mode === 'directory'} onClick={() => { setMode('directory') }}>{t('form.mode.directory')}</button>
    </div>
    {mode === 'zip'
      ? <Field label={t('form.chooseZip')}><input type="file" accept=".zip,application/zip" onChange={(event) => { void readZip(event.target.files?.[0]) }} /></Field>
      : <Field label={t('form.chooseDirectory')}><input ref={directory} type="file" multiple onChange={(event) => { void readDirectory(event.target.files) }} /></Field>}
    {error === '' ? null : <p className={css.error} role="alert">{error}</p>}
    <div className={css.formActions}>
      <button type="button" className={css.primary} disabled={busy || source === undefined} onClick={() => { void submit() }}>
        {busy ? t('form.importing') : t('form.import')}
      </button>
    </div>
    {report === undefined ? null : <section className={css.report}>
      <h3>{t('form.report')}</h3>
      <p>{t('form.imported').replace('{count}', String(report.imported))} · {t('form.skipped').replace('{count}', String(report.skipped))}</p>
      <ul>{report.outcomes.map(outcome => <li key={`${outcome.name}-${outcome.status}`}>
        {outcome.name}: {outcome.status}{outcome.reason === undefined ? '' : ` (${outcome.reason})`}
      </li>)}</ul>
    </section>}
  </div>
}
