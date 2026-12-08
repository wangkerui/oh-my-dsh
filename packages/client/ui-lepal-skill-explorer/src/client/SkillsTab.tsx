/** Grouped skill list with search, facets, collapsible sources, and row actions. */
import { useEffect, useRef, useState } from 'react'
import {
  downloadSkill, listSkills, removeSkill, setSkillEnabled,
  type SkillEntry, type SkillGroup, type SkillList, type WorkspaceItem,
} from './api.ts'
import type { SkillExplorerKey } from './locales.ts'
import css from './panel.module.css'

type Translate = (key: SkillExplorerKey) => string
type Status = 'all' | 'enabled' | 'disabled'
type Mark = 'readonly'

interface Props {
  readonly t: Translate
  readonly cwd?: string | undefined
  readonly all: boolean
  readonly workspaces: readonly WorkspaceItem[]
  readonly onEdit: (skill: SkillEntry) => void
  readonly onImport: () => void
  readonly onWorkspace: (workspace: string) => void
  readonly onLoaded: (list: SkillList) => void
}

/** Prefer the localized source name; a composed Workspace group keeps its host title. */
function groupTitle(group: SkillGroup, t: Translate): string {
  const key = `panel.group.${group.key}` as SkillExplorerKey
  const localized = t(key)
  return localized === key ? group.title : localized
}

/** A row's read-only marker: provider-owned or bundled entries cannot be edited here. */
function readonlyOf(skill: SkillEntry): boolean {
  return !skill.writable
}

function matches(skill: SkillEntry, needle: string): 0 | 1 | undefined {
  if (needle === '') return 0
  if (skill.name.toLowerCase().includes(needle)) return 0
  if (skill.description.toLowerCase().includes(needle)) return 1
  return undefined
}

/** One row with its own busy/confirmation state. */
function SkillRow({ skill, t, cwd, onChanged, onEdit }: {
  readonly skill: SkillEntry
  readonly t: Translate
  readonly cwd?: string | undefined
  readonly onChanged: () => void
  readonly onEdit: (skill: SkillEntry) => void
}) {
  const [busy, setBusy] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [error, setError] = useState('')
  const guard = useRef(false)
  const path = skill.path

  const toggle = async (): Promise<void> => {
    if (guard.current || path === undefined || !skill.writable) return
    guard.current = true
    setBusy(true)
    setError('')
    try {
      await setSkillEnabled(skill.name, path, !skill.modelInvocable, cwd)
      onChanged()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : t('panel.error'))
    } finally {
      guard.current = false
      setBusy(false)
    }
  }

  const remove = async (): Promise<void> => {
    if (path === undefined || !skill.writable) return
    if (!confirmDelete) { setConfirmDelete(true); return }
    if (guard.current) return
    guard.current = true
    setBusy(true)
    setError('')
    try {
      await removeSkill(skill.name, path, cwd)
      onChanged()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : t('panel.error'))
    } finally {
      guard.current = false
      setBusy(false)
    }
  }

  const download = async (): Promise<void> => {
    if (path === undefined || guard.current) return
    guard.current = true
    setBusy(true)
    setError('')
    try {
      await downloadSkill(skill.name, cwd)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : t('list.exportFailed'))
    } finally {
      guard.current = false
      setBusy(false)
    }
  }

  const marks: string[] = []
  if (skill.modelInvocable) marks.push(t('list.mark.model'))
  if (skill.userInvocable) marks.push(t('list.mark.user'))

  return <article className={css.skillRow} data-dsh-part="skill-row">
    <header className={css.skillHeader}>
      <span className={css.skillName}>{skill.name}</span>
      {skill.provider === undefined ? null : <span className={css.badge}>{skill.source === 'bundled' ? t('panel.group.bundled') : skill.provider}</span>}
      {readonlyOf(skill) ? <span className={css.badge}>{t('list.readonly')}</span> : null}
      {marks.length === 0 ? null : <span className={`${css.badge} ${css.badgeInvokable}`}>{marks.join(' / ')}</span>}
      {skill.writable && path !== undefined ? <button type="button" className={css.switch} role="switch"
        aria-checked={skill.modelInvocable} aria-label={skill.modelInvocable ? t('list.enabled') : t('list.disabled')}
        title={skill.modelInvocable ? t('list.enabled') : t('list.disabled')} disabled={busy}
        onClick={() => { void toggle() }}>
        <span className={css.switchTrack}><span className={css.switchThumb} /></span>
      </button> : null}
      {path === undefined ? null : <button type="button" className={css.linkButton} disabled={busy}
        onClick={() => { void download() }}>{t('action.export')}</button>}
      {skill.writable && path !== undefined ? <button type="button" className={css.linkButton} disabled={busy}
        onClick={() => { onEdit(skill) }}>{t('action.edit')}</button> : null}
      {skill.writable && path !== undefined ? <button type="button" className={`${css.linkButton} ${css.dangerLink}`}
        disabled={busy} onClick={() => { void remove() }}>
        {confirmDelete ? t('action.confirmDelete') : t('action.delete')}
      </button> : null}
    </header>
    <p className={css.skillDesc}>{skill.description}</p>
    {skill.whenToUse === undefined || skill.whenToUse === '' ? null
      : <p className={css.skillWhen}>{t('list.when').replace('{when}', skill.whenToUse)}</p>}
    {path === undefined ? <p className={css.skillWhen}>{t('list.noFileHint')}</p> : <div className={css.skillPath}>{path}</div>}
    {error === '' ? null : <p className={css.banner} data-kind="error">{error}</p>}
  </article>
}

/** The skills tab body. */
export function SkillsTab({ t, cwd, all, workspaces, onEdit, onImport, onWorkspace, onLoaded }: Props) {
  const [list, setList] = useState<SkillList>()
  const [query, setQuery] = useState('')
  const [levels, setLevels] = useState<readonly string[]>([])
  const [status, setStatus] = useState<Status>('all')
  const [marks, setMarks] = useState<readonly Mark[]>([])
  const [filtersOpen, setFiltersOpen] = useState(false)
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set())
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const sequence = useRef(0)

  const load = async (): Promise<void> => {
    const current = ++sequence.current
    setLoading(true)
    try {
      const next = all
        ? await allWorkspaces()
        : await listSkills(cwd)
      if (current !== sequence.current) return
      setList(next)
      onLoaded(next)
      setError('')
    } catch (reason) {
      if (current === sequence.current) setError(reason instanceof Error ? reason.message : t('panel.error'))
    } finally {
      if (current === sequence.current) setLoading(false)
    }
  }

  const allWorkspaces = async (): Promise<SkillList> => {
    if (workspaces.length === 0) throw new Error(t('filter.workspace.empty'))
    const lists = await Promise.all(workspaces.map(workspace => listSkills(workspace.path)))
    const first = lists[0]
    if (first === undefined) throw new Error(t('filter.workspace.empty'))
    const projectKeys = new Set(['project-dsh', 'project-agents'])
    const groups: SkillGroup[] = first.groups.filter(group => !projectKeys.has(group.key))
    for (const workspace of workspaces) {
      const list = lists[workspaces.indexOf(workspace)]
      if (list === undefined) continue
      for (const group of list.groups.filter(entry => projectKeys.has(entry.key))) {
        groups.push({
          ...group,
          key: `${group.key}:${workspace.path}`,
          title: `${workspace.title} — ${workspace.path}`,
          hint: workspace.path,
          skills: group.skills.map(skill => ({ ...skill, workspacePath: workspace.path, workspaceName: workspace.title })),
        })
      }
    }
    return { ...first, cwd: 'all', groups }
  }

  const workspaceKey = workspaces.map(workspace => `${workspace.path}\u0000${workspace.title}`).join('\n')
  useEffect(() => { void load() }, [cwd, all, workspaceKey])

  const sourceSelected = (key: string): boolean => levels.length === 0 || levels.includes(key)
  const sourceHasSkills = (group: SkillGroup): boolean => group.skills.some((skill) => {
    if (status === 'enabled' && !skill.modelInvocable) return false
    if (status === 'disabled' && skill.modelInvocable) return false
    if (marks.includes('readonly') && skill.writable) return false
    return true
  })
  const needle = query.trim().toLowerCase()
  const visible = (list?.groups ?? [])
    .filter(group => sourceSelected(group.key) && sourceHasSkills(group))
    .map(group => ({
      ...group,
      skills: group.skills
        .filter(skill => status === 'all' || (status === 'enabled' ? skill.modelInvocable : !skill.modelInvocable))
        .filter(skill => !marks.includes('readonly') || !skill.writable)
        .map(skill => ({ skill, rank: matches(skill, needle) }))
        .filter((entry): entry is { skill: SkillEntry; rank: 0 | 1 } => entry.rank !== undefined)
        .sort((left, right) => left.rank - right.rank || left.skill.name.localeCompare(right.skill.name))
        .map(entry => entry.skill),
    }))
    .filter(group => group.skills.length > 0)
  const count = visible.reduce((total, group) => total + group.skills.length, 0)
  const facetCount = levels.length + (status === 'all' ? 0 : 1) + marks.length
  const narrowed = needle !== '' || levels.length > 0 || status !== 'all' || marks.length > 0
  const empty = needle !== '' ? t('list.emptyQuery').replace('{query}', query.trim()) : t('list.empty')

  const toggleLevel = (key: string): void => {
    setLevels(current => current.includes(key) ? current.filter(value => value !== key) : [...current, key])
  }
  const toggleGroup = (key: string): void => {
    setCollapsed((current) => {
      const next = new Set(current)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }
  const clear = (): void => {
    setLevels([])
    setStatus('all')
    setMarks([])
    setQuery('')
  }

  return <div className={css.fillBody}>
    <div className={css.toolbar}>
      <input className={css.search} type="search" value={query} spellCheck={false}
        aria-label={t('panel.search')} placeholder={t('panel.search')} onChange={(event) => { setQuery(event.target.value) }}
        onKeyDown={(event) => { if (event.key === 'Escape') setQuery('') }} />
      {(list?.workspaces.length ?? 0) > 0 ? <select className={css.workspaceSelect}
        aria-label={t('filter.workspace')} value={all ? 'all' : (cwd ?? '')}
        onChange={(event) => { onWorkspace(event.target.value) }}>
        <option value="all">{t('filter.workspaceAll')}</option>
        {(list?.workspaces ?? []).map(workspace => <option key={workspace.path} value={workspace.path}>
          {workspace.title} — {workspace.path}
        </option>)}
      </select> : null}
      <button type="button" className={css.ghostButton} aria-expanded={filtersOpen}
        data-active={facetCount > 0 ? '' : undefined} onClick={() => { setFiltersOpen(value => !value) }}>
        {t('filter.toggle')}{facetCount > 0 ? ` (${facetCount})` : ''}
      </button>
      <button type="button" className={css.ghostButton} onClick={onImport}>{t('import.open')}</button>
      <span className={css.toolbarSpacer} />
      {loading ? null : <button type="button" className={css.ghostButton} onClick={() => { void load() }}>{t('refresh')}</button>}
      <span className={css.count}>{t('panel.count').replace('{count}', String(count))}</span>
    </div>
    {filtersOpen ? <div className={css.facetBar}>
      <div className={css.facetRow}><span className={css.facetLabel}>{t('filter.source')}</span>
        {(list?.groups ?? []).map(group => <button key={group.key} type="button" className={css.facetChip}
          aria-pressed={levels.includes(group.key)} data-active={levels.includes(group.key) ? '' : undefined}
          onClick={() => { toggleLevel(group.key) }}>
          {groupTitle(group, t)}<span className={css.facetCount}>{group.skills.length}</span>
        </button>)}
      </div>
      <div className={css.facetRow}><span className={css.facetLabel}>{t('filter.status')}</span>
        {(['all', 'enabled', 'disabled'] as const).map(value => <button key={value} type="button" className={css.facetChip}
          aria-pressed={status === value} data-active={status === value ? '' : undefined}
          onClick={() => { setStatus(value) }}>{t(`filter.status.${value}` as SkillExplorerKey)}</button>)}
      </div>
      <div className={css.facetRow}><span className={css.facetLabel}>{t('filter.mark')}</span>
        <button type="button" className={css.facetChip} aria-pressed={marks.includes('readonly')}
          data-active={marks.includes('readonly') ? '' : undefined}
          onClick={() => { setMarks(current => current.includes('readonly') ? [] : ['readonly']) }}>
          {t('filter.mark.readonly')}
        </button>
        {facetCount > 0 ? <button type="button" className={css.linkButton} onClick={clear}>{t('filter.clear')}</button> : null}
      </div>
    </div> : null}
    {error === '' ? null : <p className={css.banner} data-kind="error">{error}</p>}
    {list === undefined ? <p className={css.empty}>{loading ? t('panel.loading') : t('panel.error')}</p> : null}
    {list !== undefined && count === 0 ? <p className={css.empty}>{narrowed ? empty : t('list.empty')}</p> : null}
    {count > 0 ? <div className={css.list}>
      {visible.map((group) => {
        const expanded = !collapsed.has(group.key)
        return <section className={css.group} key={group.key}>
          <button type="button" className={css.groupToggle} aria-expanded={expanded} onClick={() => { toggleGroup(group.key) }}>
            <span className={css.groupCaret} aria-hidden="true" />
            <span className={css.groupTitleText}>{groupTitle(group, t)}</span>
            <span className={css.count}>{t('list.count').replace('{count}', String(group.skills.length))}</span>
          </button>
          {expanded ? <p className={css.groupHint}>{t(`panel.groupHint.${group.key}` as SkillExplorerKey)}</p> : null}
          {expanded ? group.skills.map(skill => <SkillRow key={`${skill.workspacePath ?? cwd ?? ''}:${skill.name}`} skill={skill} t={t} cwd={skill.workspacePath ?? cwd}
            onChanged={() => { void load() }} onEdit={onEdit} />) : null}
        </section>
      })}
    </div> : null}
  </div>
}
