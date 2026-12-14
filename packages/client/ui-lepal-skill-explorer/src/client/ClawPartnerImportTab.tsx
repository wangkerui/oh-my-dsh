/** Independent ClawPartner candidate list and create-only import actions. */
import { useCallback, useEffect, useRef, useState } from 'react'
import {
  importClawPartnerSkill,
  listClawPartnerSkills,
  type ClawPartnerList,
  type ClawPartnerSkill,
  type ImportResult,
  type WorkspaceItem,
} from './api.ts'
import { ImportTargetFields } from './forms.tsx'
import type { SkillExplorerKey } from './locales.ts'
import css from './panel.module.css'

type Translate = (key: SkillExplorerKey) => string
type ImportOutcome = ImportResult['outcomes'][number]

function operationKey(root: 'user' | 'project', cwd: string | undefined, skill: ClawPartnerSkill): string {
  return `${root}\0${cwd ?? ''}\0${skill.name}\0${skill.path}`
}

function batchKey(root: 'user' | 'project', cwd: string | undefined): string {
  return `batch\0${root}\0${cwd ?? ''}`
}

function outcomeLabel(outcome: ImportOutcome, t: Translate): string {
  switch (outcome.status) {
    case 'imported': return t('clawpartner.imported')
    case 'skipped': return outcome.reason === 'exists' ? t('clawpartner.exists') : t('clawpartner.skipped')
  }
}

/** One candidate row with its selection and destination-specific import result. */
function ClawPartnerRow({ skill, t, selected, outcome, error, busy, importing, onToggle, onImport }: {
  readonly skill: ClawPartnerSkill
  readonly t: Translate
  readonly selected: boolean
  readonly outcome?: ImportOutcome | undefined
  readonly error?: string | undefined
  readonly busy: boolean
  readonly importing: boolean
  readonly onToggle: () => void
  readonly onImport: () => void
}) {
  return <article className={css.skillRow} data-dsh-part="clawpartner-skill">
    <header className={css.skillHeader}>
      <input className={css.skillCheckbox} type="checkbox" checked={selected} disabled={busy}
        aria-label={t('clawpartner.selectNamed').replace('{name}', skill.name)} onChange={onToggle} />
      <span className={css.skillName}>{skill.name}</span>
      {outcome === undefined ? null : <span className={css.badge}>{outcomeLabel(outcome, t)}</span>}
      <span className={css.toolbarSpacer} />
      <button type="button" className={css.secondary} disabled={busy}
        aria-label={t('clawpartner.importNamed').replace('{name}', skill.name)} onClick={onImport}>
        {importing ? t('form.importing') : t('action.import')}
      </button>
    </header>
    <p className={css.skillDesc}>{skill.description}</p>
    {skill.whenToUse === undefined || skill.whenToUse === '' ? null
      : <p className={css.skillWhen}>{t('list.when').replace('{when}', skill.whenToUse)}</p>}
    <div className={css.skillPath}>{skill.path}</div>
    {error === undefined ? null : <p className={css.error} role="alert">{error}</p>}
  </article>
}

/** ClawPartner tab body; loading starts only when the tab is active. */
export function ClawPartnerImportTab({ t, active, cwd, workspaces, userRoot, onWorkspace }: {
  readonly t: Translate
  readonly active: boolean
  readonly cwd?: string | undefined
  readonly workspaces: readonly WorkspaceItem[]
  readonly userRoot: string
  readonly onWorkspace: (path: string) => void
}) {
  const [list, setList] = useState<ClawPartnerList>()
  const [root, setRoot] = useState<'user' | 'project'>('user')
  const [excluded, setExcluded] = useState<ReadonlySet<string>>(new Set())
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [batchError, setBatchError] = useState('')
  const [pending, setPending] = useState<string>()
  const [outcomes, setOutcomes] = useState<Readonly<Record<string, ImportOutcome>>>({})
  const [operationErrors, setOperationErrors] = useState<Readonly<Record<string, string>>>({})
  const sequence = useRef(0)
  const guard = useRef(false)

  const load = useCallback(async (): Promise<void> => {
    const current = ++sequence.current
    setLoading(true)
    try {
      const next = await listClawPartnerSkills()
      if (current !== sequence.current) return
      setList(next)
      setError('')
    } catch (reason) {
      if (current === sequence.current) setError(reason instanceof Error ? reason.message : t('clawpartner.error'))
    } finally {
      if (current === sequence.current) setLoading(false)
    }
  }, [t])

  useEffect(() => { if (active) void load() }, [active, load])

  const runImport = async (skills: readonly ClawPartnerSkill[], batch: boolean): Promise<void> => {
    if (guard.current) return
    const first = skills[0]
    if (first === undefined) return
    guard.current = true
    const key = batch ? batchKey(root, cwd) : operationKey(root, cwd, first)
    setPending(key)
    setBatchError('')
    let failures = 0
    // Sequential requests preserve target-name ordering and publish each outcome independently.
    for (const skill of skills) {
      const resultKey = operationKey(root, cwd, skill)
      try {
        const report = await importClawPartnerSkill(root, skill, cwd)
        const outcome = report.outcomes[0]
        if (outcome === undefined) throw new Error(t('clawpartner.importError'))
        setOutcomes(current => ({ ...current, [resultKey]: outcome }))
        setOperationErrors(current => Object.fromEntries(Object.entries(current).filter(([key]) => key !== resultKey)))
      } catch (reason) {
        failures += 1
        const message = reason instanceof Error ? reason.message : t('clawpartner.importError')
        setOperationErrors(current => ({ ...current, [resultKey]: message }))
      }
    }
    if (batch && failures > 0) setBatchError(t('clawpartner.batchFailed').replace('{count}', String(failures)))
    guard.current = false
    setPending(current => current === key ? undefined : current)
  }

  const busy = pending !== undefined
  const skills = list?.skills ?? []
  const selectedSkills = skills.filter(skill => !excluded.has(skill.path))
  const allSelected = skills.length > 0 && selectedSkills.length === skills.length
  const currentBatchKey = batchKey(root, cwd)

  const toggleAll = (): void => {
    setExcluded(allSelected ? new Set(skills.map(skill => skill.path)) : new Set())
  }
  const toggleSkill = (skill: ClawPartnerSkill): void => {
    setExcluded((current) => {
      const next = new Set(current)
      if (next.has(skill.path)) next.delete(skill.path)
      else next.add(skill.path)
      return next
    })
  }

  return <div className={css.fillBody} aria-busy={loading || busy}>
    <div className={css.toolbar}>
      <code className={css.sourcePath}>{list?.root ?? t('clawpartner.defaultRoot')}</code>
      <span className={css.toolbarSpacer} />
      <button type="button" className={css.ghostButton} disabled={loading || busy} onClick={() => { void load() }}>
        {t('refresh')}
      </button>
    </div>
    <p className={css.groupHint}>{t('clawpartner.installedOnly')}</p>
    <div className={css.clawPartnerFields}>
      <ImportTargetFields t={t} root={root} cwd={cwd} workspaces={workspaces} userRoot={userRoot} disabled={busy}
        onRoot={setRoot} onWorkspace={onWorkspace} />
    </div>
    {skills.length === 0 ? null : <div className={css.toolbar}>
      <button type="button" className={css.secondary} disabled={busy} onClick={toggleAll}>
        {allSelected ? t('clawpartner.clearSelection') : t('clawpartner.selectAll')}
      </button>
      <span className={css.count}>{t('clawpartner.selectedCount').replace('{count}', String(selectedSkills.length))}</span>
      <span className={css.toolbarSpacer} />
      <button type="button" className={css.primary} disabled={busy || selectedSkills.length === 0}
        onClick={() => { void runImport(selectedSkills, true) }}>
        {pending === currentBatchKey ? t('form.importing') : t('clawpartner.importSelected').replace('{count}', String(selectedSkills.length))}
      </button>
    </div>}
    {error === '' ? null : <p className={css.banner} data-kind="error" role="alert">{error}</p>}
    {batchError === '' ? null : <p className={css.banner} data-kind="error" role="alert">{batchError}</p>}
    {list === undefined && error === '' ? <p className={css.empty}>{t('panel.loading')}</p> : null}
    {list !== undefined && list.skills.length === 0
      ? <p className={css.empty}>{t('clawpartner.empty').replace('{path}', list.root)}</p> : null}
    {skills.length > 0 ? <div className={css.list}>
      {skills.map((skill) => {
        const key = operationKey(root, cwd, skill)
        return <ClawPartnerRow key={skill.path} skill={skill} t={t} selected={!excluded.has(skill.path)}
          outcome={outcomes[key]} error={operationErrors[key]} busy={busy} importing={pending === key}
          onToggle={() => { toggleSkill(skill) }} onImport={() => { void runImport([skill], false) }} />
      })}
    </div> : null}
  </div>
}
