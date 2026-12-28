/** Grouped skill cards with search, facets, collapsible sources, and row actions. */
import { useCallback, useEffect, useRef, useState, type ChangeEvent, type KeyboardEvent } from 'react'
import {
  Button,
  IconCheckOutlineRegular,
  IconChevronDownOutlineRegular,
  IconDownloadOutlineRegular,
  IconEditOutlineRegular,
  IconEllipsisOutlineRegular,
  IconInfoOutlineRegular,
  IconRefreshOutlineRegular,
  IconSearchOutlineRegular,
  IconShareOutlineRegular,
  IconSkillOutlineMedium,
  IconSlidersTwoOutlineRegular,
  IconTrashOutlineRegular,
  Input,
  HoverCard,
  Menu,
  MenuItemButton,
  Switch,
  Tag,
  Tooltip,
  type MenuEntry,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import {
  downloadSkill, listSkills, removeSkill, reviewInstalledSkill, setSkillCategory, setSkillEnabled,
  type SkillEntry, type SkillGroup, type SkillList, type WorkspaceItem,
} from './api.ts'
import {
  categoryChoices,
  categoryTitle,
} from './categories.ts'
import { ResultNotice, writeResultView, type WriteResult } from './feedback.tsx'
import type { SkillExplorerKey } from './locales.ts'
import { skillCanShare } from './ShareSkillDialog.tsx'
import css from './panel.module.css'

type Translate = (key: SkillExplorerKey) => string
type Status = 'all' | 'enabled' | 'disabled'

interface Props {
  readonly t: Translate
  readonly cwd?: string | undefined
  readonly all: boolean
  readonly workspaces: readonly WorkspaceItem[]
  readonly onEdit: (skill: SkillEntry) => void
  readonly onShare: (skill: SkillEntry, cwd?: string) => void
  readonly onWorkspace: (workspace: string) => void
  readonly onLoaded: (list: SkillList) => void
  readonly notice: WriteResult | undefined
  readonly onDismissNotice: () => void
  readonly refreshKey: number
}

const SKELETON_CARDS = [0, 1, 2, 3] as const

/** Localize the built-in usage categories; a custom category keeps its label. */
function groupTitle(group: SkillGroup, t: Translate): string {
  return categoryTitle(group.key, t)
}

/** A card source uses the same localized names as its enclosing group. */
function sourceTitle(skill: SkillEntry, t: Translate): string {
  const key = `panel.group.${skill.source}` as SkillExplorerKey
  const localized = t(key)
  return localized === key ? (skill.provider ?? skill.source) : localized
}

/** Source plus the Workspace identity when an aggregate view combines Workspaces. */
function sourceDetail(skill: SkillEntry, t: Translate): string {
  const source = sourceTitle(skill, t)
  return skill.workspaceName === undefined ? source : `${source} · ${skill.workspaceName}`
}

type SkillReview = NonNullable<SkillEntry['review']>

/** Localized label for one persisted review result. */
function reviewLabel(review: SkillReview, t: Translate): string {
  if (review.status === 'approved') {
    return review.verdict === 'allow-with-warnings'
      ? t('review.status.approvedWarnings')
      : t('review.status.approved')
  }
  return t(`review.status.${review.status}`)
}

/** Badge tone for one persisted review result. */
function reviewTone(review: SkillReview): 'success' | 'warning' | 'danger' | 'info' {
  if (review.status === 'approved') return review.verdict === 'allow-with-warnings' ? 'warning' : 'success'
  if (review.status === 'rejected' || review.status === 'error') return 'danger'
  return 'info'
}

function matches(skill: SkillEntry, needle: string): 0 | 1 | undefined {
  if (needle === '') return 0
  if (skill.name.toLowerCase().includes(needle)) return 0
  if (skill.description.toLowerCase().includes(needle)) return 1
  return undefined
}

/** One card with its own expansion, busy, and confirmation state. */
function SkillRow({ skill, t, cwd, categories, onChanged, onEdit, onShare }: {
  readonly skill: SkillEntry
  readonly t: Translate
  readonly cwd?: string | undefined
  readonly categories: readonly string[]
  readonly onChanged: () => void
  readonly onEdit: (skill: SkillEntry) => void
  readonly onShare: (skill: SkillEntry, cwd?: string) => void
}) {
  const [busy, setBusy] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [detailsPinned, setDetailsPinned] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const [reviewing, setReviewing] = useState(false)
  const [error, setError] = useState('')
  const guard = useRef(false)
  const path = skill.path

  const toggle = useCallback(async (): Promise<void> => {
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
  }, [cwd, onChanged, path, skill.modelInvocable, skill.name, skill.writable, t])

  const remove = useCallback(async (): Promise<void> => {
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
  }, [confirmDelete, cwd, onChanged, path, skill.name, skill.writable, t])

  const download = useCallback(async (): Promise<void> => {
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
  }, [cwd, path, skill.name, t])

  const review = useCallback(async (): Promise<void> => {
    if (path === undefined || !skill.writable || guard.current) return
    guard.current = true
    setReviewing(true)
    setError('')
    try {
      await reviewInstalledSkill(skill.name, path, cwd)
      onChanged()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : t('panel.error'))
    } finally {
      guard.current = false
      setReviewing(false)
    }
  }, [cwd, onChanged, path, skill.name, skill.writable, t])

  const chooseCategory = useCallback(async (value: string): Promise<void> => {
    if (guard.current) return
    guard.current = true
    setBusy(true)
    setError('')
    try {
      await setSkillCategory(skill.name, value, cwd)
      onChanged()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : t('form.error'))
    } finally {
      guard.current = false
      setBusy(false)
    }
  }, [cwd, onChanged, skill.name, t])

  const toggleDetails = useCallback((): void => { setDetailsPinned(value => !value) }, [])
  const closeMenu = useCallback((): void => { setMenuOpen(false); setConfirmDelete(false) }, [])
  const toggleMenu = useCallback((): void => { setMenuOpen(value => !value) }, [])
  const onToggle = useCallback((): void => { void toggle() }, [toggle])
  const onReview = useCallback((): void => { void review() }, [review])
  const onEditClick = useCallback((): void => { onEdit(skill) }, [onEdit, skill])
  const onShareClick = useCallback((): void => { onShare(skill, cwd) }, [cwd, onShare, skill])
  const selectDelete = useCallback((): void => {
    if (!confirmDelete) { setConfirmDelete(true); return }
    setMenuOpen(false)
    void remove()
  }, [confirmDelete, remove])

  const onMenuSelect = useCallback((id: string): void => {
    if (id === 'export') {
      closeMenu()
      void download()
      return
    }
    if (!id.startsWith('category:')) return
    closeMenu()
    void chooseCategory(id.slice('category:'.length))
  }, [chooseCategory, closeMenu, download])

  const marks: string[] = []
  if (skill.modelInvocable) marks.push(t('list.mark.model'))
  if (skill.userInvocable) marks.push(t('list.mark.user'))

  const reviewBlocked = skill.review !== undefined && skill.review.status !== 'approved'
  const details = <div className={css.skillDetailsContent}>
    <p className={css.skillWhen}>{skill.description}</p>
    {skill.whenToUse === undefined || skill.whenToUse === '' ? null
      : <p className={css.skillWhen}>{t('list.when').replace('{when}', skill.whenToUse)}</p>}
    {skill.review?.summary === undefined || skill.review.summary === ''
      ? null
      : <p className={css.skillWhen}><strong>{t('review.summary')}:</strong> {skill.review.summary}</p>}
    {skill.review?.message === undefined || skill.review.message === ''
      ? null
      : <p className={css.skillWhen}>{skill.review.message}</p>}
    <p className={css.skillSource}>{t('list.source').replace('{source}', sourceDetail(skill, t))}</p>
    {path === undefined ? <p className={css.skillWhen}>{t('list.noFileHint')}</p> : <code className={css.skillPath}>{path}</code>}
  </div>

  const categoryItems: MenuEntry[] = [
    ...categoryChoices([...categories, skill.category]).map((category): MenuEntry => ({
      id: `category:${category}`,
      label: categoryTitle(category, t),
      ...(category === skill.category
        ? { icon: <IconCheckOutlineRegular size={14} /> }
        : {}),
    })),
  ]
  const menuItems: MenuEntry[] = [
    { id: 'export', label: t('action.export'), icon: <IconDownloadOutlineRegular size={14} /> },
    { id: 'category', label: t('list.category'), submenu: categoryItems },
  ]

  return <article className={css.skillCard} data-dsh-part="skill-row"
    data-disabled={!skill.modelInvocable || undefined}
    data-review-status={skill.review?.status}>
    <header className={css.skillHeader}>
      <span className={css.skillIcon} aria-hidden="true"><IconSkillOutlineMedium size={20} /></span>
      <div className={css.skillHeading}>
        <h3 className={css.skillName}>{skill.name}</h3>
      </div>
      {path !== undefined && skill.writable ? <Switch className={css.cardSwitch} checked={skill.modelInvocable}
        label={skill.modelInvocable ? t('list.enabled') : t('list.disabled')}
        title={reviewBlocked ? t('review.enableBlocked') : skill.modelInvocable ? t('list.enabled') : t('list.disabled')}
        disabled={busy || reviewing || reviewBlocked}
        onChange={onToggle} /> : null}
    </header>
    <div className={css.cardTags}>
      {skill.workspaceName === undefined ? null : <Tag tone="neutral">{skill.workspaceName}</Tag>}
      {!skill.writable ? <Tag tone="outline">{t('list.readonly')}</Tag> : null}
      {marks.length === 0 ? null : <Tag tone="info">{marks.join(' / ')}</Tag>}
      {skill.review === undefined ? null : <Tag tone={reviewTone(skill.review)}>{reviewLabel(skill.review, t)}</Tag>}
    </div>
    <p className={css.skillDesc}>{skill.description}</p>
    {detailsPinned ? <div className={css.skillDetails}>{details}</div> : null}
    {error === '' ? null : <p className={css.banner} data-kind="error" role="alert">{error}</p>}
    <footer className={css.cardFooter}>
      <HoverCard inline openDelayMs={200} disabled={detailsPinned} content={details} anchor={<button type="button"
        className={css.infoButton} aria-label={detailsPinned ? t('list.hideDetails') : t('list.details')}
        aria-expanded={detailsPinned} onClick={toggleDetails}>
        <IconInfoOutlineRegular size={14} />
      </button>} />
      {path === undefined ? null : <span className={css.skillActions}>
        {skill.writable ? <Button size="sm" variant="ghost" icon={<IconRefreshOutlineRegular size={14} />}
          disabled={busy || reviewing} onClick={onReview}>
          {reviewing ? t('review.actionBusy') : t('review.action')}
        </Button> : null}
        {skill.writable ? <Button size="sm" variant="ghost" icon={<IconEditOutlineRegular size={14} />} disabled={busy || reviewing}
          onClick={onEditClick}>{t('action.edit')}</Button> : null}
        {skill.writable ? <Button size="sm" variant="ghost" icon={<IconShareOutlineRegular size={14} />}
          disabled={busy || reviewing || !skillCanShare(skill)}
          title={skillCanShare(skill) ? t('action.share') : t('share.reviewRequired')}
          onClick={onShareClick}>{t('action.share')}</Button> : null}
        <Menu open={menuOpen} onClose={closeMenu} items={menuItems} onSelect={onMenuSelect}
          submenuBackLabel={t('action.more')}
          align="end" portal compact autoFocus anchor={<Tooltip label={t('action.more')} portal><span>
            <Button size="sm" variant="ghost" className={css.moreButton} aria-label={t('action.more')}
              aria-haspopup="menu" aria-expanded={menuOpen} disabled={busy || reviewing}
              onClick={toggleMenu}>
              <IconEllipsisOutlineRegular size={15} />
            </Button>
          </span></Tooltip>}>
          {skill.writable ? <MenuItemButton danger icon={<IconTrashOutlineRegular size={14} />} disabled={busy || reviewing}
            onSelect={selectDelete}>
            {confirmDelete ? t('action.confirmDelete') : t('action.delete')}
          </MenuItemButton> : null}
        </Menu>
      </span>}
    </footer>
  </article>
}

/** Placeholder cards share the loaded grid's dimensions. */
function LoadingCards({ label }: { readonly label: string }) {
  return <div className={css.cardGrid} role="status" aria-label={label}>
    {SKELETON_CARDS.map(card => <div className={css.skeletonCard} key={card} aria-hidden="true">
      <span className={css.skeletonTitle} />
      <span className={css.skeletonLine} />
      <span className={css.skeletonLineShort} />
      <span className={css.skeletonFooter} />
    </div>)}
  </div>
}

/** The skills tab body. */
export function SkillsTab({ t, cwd, all, workspaces, onEdit, onShare, onWorkspace, onLoaded, notice, onDismissNotice, refreshKey }: Props) {
  const [list, setList] = useState<SkillList>()
  const [query, setQuery] = useState('')
  const [levels, setLevels] = useState<readonly string[]>([])
  const [status, setStatus] = useState<Status>('all')
  const [showReadonly, setShowReadonly] = useState(false)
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

  const refresh = useCallback((): void => { void load() }, [load])
  const onQueryChange = useCallback((event: ChangeEvent<HTMLInputElement>): void => {
    setQuery(event.target.value)
  }, [])
  const onQueryKeyDown = useCallback((event: KeyboardEvent<HTMLInputElement>): void => {
    if (event.key === 'Escape') setQuery('')
  }, [])
  const onWorkspaceChange = useCallback((event: ChangeEvent<HTMLSelectElement>): void => {
    onWorkspace(event.target.value)
  }, [onWorkspace])
  const toggleFilters = useCallback((): void => { setFiltersOpen(value => !value) }, [])

  const allWorkspaces = async (): Promise<SkillList> => {
    if (workspaces.length === 0) throw new Error(t('filter.workspace.empty'))
    const lists = await Promise.all(workspaces.map(workspace => listSkills(workspace.path)))
    const first = lists[0]
    if (first === undefined) throw new Error(t('filter.workspace.empty'))
    const projectKeys = new Set(['project-dsh', 'project-agents'])
    const grouped = new Map<string, { key: string; title: string; skills: SkillEntry[] }>()
    for (const [index, workspace] of workspaces.entries()) {
      const list = lists[index]
      if (list === undefined) continue
      for (const group of list.groups) {
        const skills = group.skills
          .filter(skill => index === 0 || projectKeys.has(skill.source))
          .map(skill => projectKeys.has(skill.source)
            ? { ...skill, workspacePath: workspace.path, workspaceName: workspace.title }
            : skill)
        if (skills.length === 0) continue
        const existing = grouped.get(group.key)
        if (existing === undefined) grouped.set(group.key, { key: group.key, title: group.title, skills: [...skills] })
        else existing.skills.push(...skills)
      }
    }
    const groups = categoryChoices([...grouped.keys()])
      .flatMap(category => grouped.get(category) ?? [])
    return { ...first, cwd: 'all', groups }
  }

  const workspaceKey = workspaces.map(workspace => `${workspace.path}\u0000${workspace.title}`).join('\n')
  useEffect(() => { void load() }, [cwd, all, workspaceKey, refreshKey])

  const sourceSelected = (key: string): boolean => levels.length === 0 || levels.includes(key)
  const sourceHasSkills = (group: SkillGroup): boolean => group.skills.some((skill) => {
    if (status === 'enabled' && !skill.modelInvocable) return false
    if (status === 'disabled' && skill.modelInvocable) return false
    if (!showReadonly && !skill.writable) return false
    return true
  })
  const needle = query.trim().toLowerCase()
  const visible = (list?.groups ?? [])
    .filter(group => sourceSelected(group.key) && sourceHasSkills(group))
    .map(group => ({
      ...group,
      skills: group.skills
        .filter(skill => status === 'all' || (status === 'enabled' ? skill.modelInvocable : !skill.modelInvocable))
        .filter(skill => showReadonly || skill.writable)
        .map(skill => ({ skill, rank: matches(skill, needle) }))
        .filter((entry): entry is { skill: SkillEntry; rank: 0 | 1 } => entry.rank !== undefined)
        .sort((left, right) => left.rank - right.rank || left.skill.name.localeCompare(right.skill.name))
        .map(entry => entry.skill),
    }))
    .filter(group => group.skills.length > 0)
  const count = visible.reduce((total, group) => total + group.skills.length, 0)
  const facetCount = levels.length + (status === 'all' ? 0 : 1) + (showReadonly ? 1 : 0)
  const narrowed = needle !== '' || levels.length > 0 || status !== 'all'
  const empty = needle !== '' ? t('list.emptyQuery').replace('{query}', query.trim()) : t('list.empty')
  const hiddenReadonly = (list?.groups ?? []).some(group => group.skills.some(skill => !skill.writable))
  const onlyReadonlyHidden = count === 0 && !showReadonly && !narrowed && hiddenReadonly
  const categories = categoryChoices((list?.groups ?? []).map(group => group.key))
  const noticeView = notice === undefined ? undefined : writeResultView(t, notice)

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
    setShowReadonly(false)
    setQuery('')
  }

  return <div className={css.fillBody}>
    {noticeView === undefined ? null : <ResultNotice tone={noticeView.tone} title={noticeView.title}
      description={noticeView.description} items={noticeView.items}
      onDismiss={onDismissNotice} dismissLabel={t('result.dismiss')} />}
    <div className={css.toolbar}>
      <Input className={css.search ?? ''} icon={<IconSearchOutlineRegular size={16} />} type="search" value={query} spellCheck={false}
        aria-label={t('panel.search')} placeholder={t('panel.search')} onChange={onQueryChange}
        onKeyDown={onQueryKeyDown} />
      {(list?.workspaces.length ?? 0) > 0 ? <select className={css.workspaceSelect}
        aria-label={t('filter.workspace')} value={all ? 'all' : (cwd ?? '')}
        onChange={onWorkspaceChange}>
        <option value="all">{t('filter.workspaceAll')}</option>
        {(list?.workspaces ?? []).map(workspace => <option key={workspace.path} value={workspace.path}>
          {workspace.title} — {workspace.path}
        </option>)}
      </select> : null}
      <Button size="sm" variant="outline" className={css.toolbarButton} aria-expanded={filtersOpen}
        data-active={facetCount > 0 ? '' : undefined} icon={<IconSlidersTwoOutlineRegular size={14} />}
        onClick={toggleFilters}>
        {t('filter.toggle')}{facetCount > 0 ? ` (${facetCount})` : ''}
      </Button>
      <span className={css.toolbarSpacer} />
      {loading && list === undefined ? null : <Button size="sm" variant="ghost" className={css.toolbarButton}
        icon={<IconRefreshOutlineRegular size={14} />} disabled={loading} onClick={refresh}>
        {loading ? t('list.refreshing') : t('refresh')}
      </Button>}
      <span className={css.count}>{t('panel.count').replace('{count}', String(count))}</span>
    </div>
    {filtersOpen ? <div className={css.facetBar}>
      <div className={css.facetRow}><span className={css.facetLabel}>{t('filter.status')}</span>
        {(['all', 'enabled', 'disabled'] as const).map(value => <button key={value} type="button" className={css.facetChip}
          aria-pressed={status === value} data-active={status === value ? '' : undefined}
          onClick={() => { setStatus(value) }}>{t(`filter.status.${value}`)}</button>)}
      </div>
      <div className={css.facetRow}><span className={css.facetLabel}>{t('filter.mark')}</span>
        <button type="button" className={css.facetChip} aria-pressed={showReadonly}
          data-active={showReadonly ? '' : undefined}
          onClick={() => { setShowReadonly(value => !value) }}>
          {t('filter.mark.readonly')}
        </button>
        {facetCount > 0 ? <button type="button" className={css.linkButton} onClick={clear}>{t('filter.clear')}</button> : null}
      </div>
    </div> : null}
    {list === undefined ? null : <div className={css.categoryBar} role="group" aria-label={t('filter.category')}>
      <button type="button" className={css.categoryChip} aria-pressed={levels.length === 0}
        data-category="all" data-active={levels.length === 0 ? '' : undefined} onClick={() => { setLevels([]) }}>
        {t('filter.category.all')}
      </button>
      {categories.map((category) => {
        const count = list.groups
          .filter(group => group.key === category)
          .reduce((total, group) => total + group.skills.filter(skill => showReadonly || skill.writable).length, 0)
        if (count === 0 && !levels.includes(category)) return null
        return <button key={category} type="button" className={css.categoryChip}
          aria-pressed={levels.includes(category)} data-category={category} data-count={count}
          data-active={levels.includes(category) ? '' : undefined} onClick={() => { toggleLevel(category) }}>
          {categoryTitle(category, t)}
          <span className={css.facetCount}>{count}</span>
        </button>
      })}
    </div>}
    {error === '' ? null : <ResultNotice tone="error"
      title={notice === undefined ? t('list.refreshFailed') : t('result.refreshFailed')}
      description={error}
      action={<Button size="sm" variant="outline" disabled={loading} onClick={refresh}>{t('refresh')}</Button>} />}
    {list === undefined && loading ? <div className={css.list}><LoadingCards label={t('panel.loading')} /></div> : null}
    {list === undefined && !loading && error === '' ? <p className={css.empty}>{t('panel.error')}</p> : null}
    {list !== undefined && count === 0 ? <div className={css.emptyState}>
      <span className={css.emptyIcon} aria-hidden="true"><IconSkillOutlineMedium size={24} /></span>
      <p className={css.empty}>{narrowed ? empty : onlyReadonlyHidden ? t('list.emptyReadonly') : t('list.empty')}</p>
    </div> : null}
    {count > 0 ? <div className={css.list} data-dsh-part="skill-list">
      {visible.map((group) => {
        const expanded = !collapsed.has(group.key)
        return <section className={css.group} key={group.key}>
          <div className={css.groupHeader}>
            <button type="button" className={css.groupToggle} aria-expanded={expanded} onClick={() => { toggleGroup(group.key) }}>
              <IconChevronDownOutlineRegular className={css.groupCaret} size={12} />
              <span className={css.groupTitleText}>{groupTitle(group, t)}</span>
              <span className={css.count}>{t('list.count').replace('{count}', String(group.skills.length))}</span>
            </button>
          </div>
          {expanded ? <div className={css.cardGrid}>
            {group.skills.map(skill => <SkillRow key={`${skill.workspacePath ?? cwd ?? ''}:${skill.name}`} skill={skill} t={t} cwd={skill.workspacePath ?? cwd}
              categories={categories} onChanged={refresh} onEdit={onEdit} onShare={onShare} />)}
          </div> : null}
        </section>
      })}
    </div> : null}
  </div>
}
