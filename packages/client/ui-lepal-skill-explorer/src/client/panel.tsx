/** LePal Skill Explorer panel with a card library and guided subpages. */
import { useCallback, useState } from 'react'
import {
  Button,
  IconFolderOpenOutlineRegular,
  IconPlusOutlineRegular,
  IconUploadOutlineRegular,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import { readSkill, type SkillDetail, type SkillEntry, type SkillList, type WorkspaceItem } from './api.ts'
import { categoryChoices, META_CATEGORY, OFFICE_CATEGORY, UNCLASSIFIED_CATEGORY } from './categories.ts'
import { ClawPartnerImportTab } from './ClawPartnerImportTab.tsx'
import type { WriteResult } from './feedback.tsx'
import { CreateTab, EditTab, ImportTab } from './forms.tsx'
import { SkillsTab } from './SkillsTab.tsx'
import type { SkillExplorerKey } from './locales.ts'
import css from './panel.module.css'

type Translate = (key: SkillExplorerKey) => string
type Page = 'skills' | 'create' | 'import' | 'clawpartner' | 'edit'

/** Full panel: the card library, guided forms, and the ClawPartner preview. */
export function SkillExplorerPanel({ t }: { t: Translate }) {
  const [page, setPage] = useState<Page>('skills')
  const [editing, setEditing] = useState<SkillDetail>()
  const [loadingEdit, setLoadingEdit] = useState(false)
  const [error, setError] = useState('')
  const [workspaces, setWorkspaces] = useState<readonly WorkspaceItem[]>([])
  const [workspace, setWorkspace] = useState<string | undefined>()
  const [editCwd, setEditCwd] = useState<string>()
  const [userRoot, setUserRoot] = useState('')
  const [categories, setCategories] = useState<readonly string[]>([META_CATEGORY, OFFICE_CATEGORY, UNCLASSIFIED_CATEGORY])
  const [notice, setNotice] = useState<WriteResult>()
  const [refreshKey, setRefreshKey] = useState(0)

  const loaded = useCallback((list: SkillList): void => {
    setWorkspaces(list.workspaces)
    setUserRoot(list.userRoot)
    setCategories(categoryChoices(list.groups.map(group => group.key)))
    setWorkspace(current => current === 'all' || (current !== undefined && list.workspaces.some(item => item.path === current))
      ? current
      : (list.cwd === '' ? undefined : list.cwd))
  }, [])

  const openEditor = useCallback((skill: SkillEntry): void => {
    setLoadingEdit(true)
    setError('')
    setNotice(undefined)
    const cwd = skill.workspacePath ?? (workspace === 'all' ? undefined : workspace)
    setEditCwd(cwd)
    readSkill(skill.name, cwd).then((detail) => { setEditing(detail); setPage('edit') }).catch((reason: unknown) => {
      setError(reason instanceof Error ? reason.message : t('panel.error'))
    }).finally(() => { setLoadingEdit(false) })
  }, [t, workspace])

  const done = useCallback((): void => {
    setEditing(undefined)
    setEditCwd(undefined)
    setPage('skills')
    setRefreshKey(value => value + 1)
  }, [])

  const closeEditor = done
  const saved = useCallback((result: WriteResult): void => {
    setNotice(result)
    done()
  }, [done])
  const dismissNotice = useCallback((): void => { setNotice(undefined) }, [])
  const ignoreWorkspace = useCallback((): void => {}, [])
  const openImport = useCallback((): void => { setNotice(undefined); setPage('import') }, [])
  const openClawPartner = useCallback((): void => { setNotice(undefined); setPage('clawpartner') }, [])
  const openCreate = useCallback((): void => { setNotice(undefined); setPage('create') }, [])

  return <div className={css.panel} data-dsh-plugin="lepal-skill-explorer">
    <div className={css.panelHeader}>
      <div className={css.panelHeading}>
        <h2 className={css.panelTitle}>{t('panel.title')}</h2>
        <p className={css.panelSubtitle}>{t('panel.subtitle')}</p>
      </div>
      {page === 'skills' ? <div className={css.panelActions}>
        <Button variant="outline" icon={<IconUploadOutlineRegular size={14} />}
          onClick={openImport}>{t('action.importLocal')}</Button>
        <Button variant="outline" icon={<IconFolderOpenOutlineRegular size={14} />}
          onClick={openClawPartner}>{t('action.importClawPartner')}</Button>
        <Button variant="primary" icon={<IconPlusOutlineRegular size={14} />}
          onClick={openCreate}>{t('action.create')}</Button>
      </div> : null}
    </div>
    <div className={css.panelContent}>
      {error === '' ? null : <p className={css.error} role="alert">{error}</p>}
      {loadingEdit ? <div className={css.loadingOverlay} role="status">{t('panel.loading')}</div> : null}
      <div className={css.tabPanel} hidden={page !== 'skills'}>
        <SkillsTab t={t} cwd={workspace === 'all' ? undefined : workspace} all={workspace === 'all'} workspaces={workspaces}
          onEdit={openEditor} onWorkspace={setWorkspace} onLoaded={loaded}
          notice={notice} onDismissNotice={dismissNotice} refreshKey={refreshKey} />
      </div>
      <div className={css.tabPanel} hidden={page !== 'create'}>
        <CreateTab t={t} cwd={workspace === 'all' ? workspaces[0]?.path : workspace} workspaces={workspaces} userRoot={userRoot}
          categories={categories}
          onWorkspace={workspace === 'all' ? ignoreWorkspace : setWorkspace} onSaved={saved} onCancel={closeEditor} />
      </div>
      <div className={css.tabPanel} hidden={page !== 'import'}>
        <ImportTab t={t} cwd={workspace === 'all' ? workspaces[0]?.path : workspace} workspaces={workspaces} userRoot={userRoot}
          onWorkspace={workspace === 'all' ? ignoreWorkspace : setWorkspace} onSaved={saved} onCancel={closeEditor} />
      </div>
      <div className={css.tabPanel} hidden={page !== 'clawpartner'}>
        <ClawPartnerImportTab t={t} active={page === 'clawpartner'} cwd={workspace === 'all' ? workspaces[0]?.path : workspace}
          workspaces={workspaces} userRoot={userRoot} onWorkspace={workspace === 'all' ? ignoreWorkspace : setWorkspace}
          onSaved={saved} onCancel={closeEditor} />
      </div>
      {editing === undefined ? null : <div className={css.tabPanel} hidden={page !== 'edit'}>
        <EditTab key={editing.path} t={t} skill={editing} {...(editCwd === undefined ? {} : { cwd: editCwd })}
          onSaved={saved} onCancel={closeEditor} />
      </div>}
    </div>
  </div>
}

/** Sidebar glyph for the panel row. */
export function SkillExplorerIcon({ size }: { size: number; active: boolean }) {
  return <svg viewBox="0 0 16 16" width={size} height={size} fill="none" stroke="currentColor"
    strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M8 3.2C6.6 2 4.5 2 3 2v10.5c1.5 0 3.6 0 5 1.3 1.4-1.3 3.5-1.3 5-1.3V2c-1.5 0-3.6 0-5 1.2z" />
    <path d="M8 3.2v10.6" />
  </svg>
}
