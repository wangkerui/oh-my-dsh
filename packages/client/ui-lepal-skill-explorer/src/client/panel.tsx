/** LePal Skill Explorer panel with list, create, import, and ClawPartner tabs. */
import { useState } from 'react'
import { readSkill, type SkillDetail, type SkillEntry, type WorkspaceItem } from './api.ts'
import { ClawPartnerImportTab } from './ClawPartnerImportTab.tsx'
import { CreateTab, EditTab, ImportTab } from './forms.tsx'
import { SkillsTab } from './SkillsTab.tsx'
import type { SkillExplorerKey } from './locales.ts'
import css from './panel.module.css'

type Translate = (key: SkillExplorerKey) => string
type Tab = 'skills' | 'create' | 'import' | 'clawpartner' | 'edit'

/** Full panel: the grouped list plus create, edit, and import tabs. */
export function SkillExplorerPanel({ t }: { t: Translate }) {
  const [tab, setTab] = useState<Tab>('skills')
  const [editing, setEditing] = useState<SkillDetail>()
  const [loadingEdit, setLoadingEdit] = useState(false)
  const [error, setError] = useState('')
  const [workspaces, setWorkspaces] = useState<readonly WorkspaceItem[]>([])
  const [workspace, setWorkspace] = useState<string | undefined>()
  const [editCwd, setEditCwd] = useState<string>()
  const [userRoot, setUserRoot] = useState('')

  const loaded = (list: { readonly workspaces: readonly WorkspaceItem[]; readonly cwd: string; readonly userRoot: string }): void => {
    setWorkspaces(list.workspaces)
    setUserRoot(list.userRoot)
    setWorkspace(current => current === 'all' || (current !== undefined && list.workspaces.some(item => item.path === current))
      ? current
      : (list.cwd === '' ? undefined : list.cwd))
  }

  const openEditor = (skill: SkillEntry): void => {
    setLoadingEdit(true)
    setError('')
    const cwd = skill.workspacePath ?? (workspace === 'all' ? undefined : workspace)
    setEditCwd(cwd)
    readSkill(skill.name, cwd).then((detail) => { setEditing(detail); setTab('edit') }).catch((reason: unknown) => {
      setError(reason instanceof Error ? reason.message : t('panel.error'))
    }).finally(() => { setLoadingEdit(false) })
  }

  const done = (): void => {
    setEditing(undefined)
    setEditCwd(undefined)
    setTab('skills')
  }

  const closeEditor = done

  return <div className={css.panel} data-dsh-plugin="lepal-skill-explorer">
    <div className={css.panelHeader}>
      <h2 className={css.panelTitle}>{t('panel.title')}</h2>
    </div>
    <div className={css.tabBar} role="tablist">
      {(['skills', 'create', 'import', 'clawpartner'] as const).map(id => <button key={id} type="button" role="tab" className={css.tab}
        aria-selected={tab === id} data-active={tab === id ? '' : undefined} onClick={() => { setTab(id) }}>
        {t(`tab.${id}`)}
      </button>)}
      {editing === undefined ? null : <button type="button" role="tab" className={css.tab}
        aria-selected={tab === 'edit'} data-active={tab === 'edit' ? '' : undefined} onClick={() => { setTab('edit') }}>
        {t('tab.edit')}
      </button>}
    </div>
    <div className={css.panelContent}>
      {error === '' ? null : <p className={css.error} role="alert">{error}</p>}
      {loadingEdit ? <p className={css.empty}>{t('panel.loading')}</p> : null}
      <div className={css.tabPanel} hidden={tab !== 'skills'}>
        <SkillsTab t={t} cwd={workspace === 'all' ? undefined : workspace} all={workspace === 'all'} workspaces={workspaces}
          onEdit={openEditor} onImport={() => { setTab('import') }} onWorkspace={setWorkspace} onLoaded={loaded} />
      </div>
      <div className={css.tabPanel} hidden={tab !== 'create'}>
        <CreateTab t={t} cwd={workspace === 'all' ? workspaces[0]?.path : workspace} workspaces={workspaces} userRoot={userRoot}
          onWorkspace={workspace === 'all' ? () => {} : setWorkspace} onSaved={done} onCancel={closeEditor} />
      </div>
      <div className={css.tabPanel} hidden={tab !== 'import'}>
        <ImportTab t={t} cwd={workspace === 'all' ? workspaces[0]?.path : workspace} workspaces={workspaces} userRoot={userRoot}
          onWorkspace={workspace === 'all' ? () => {} : setWorkspace} />
      </div>
      <div className={css.tabPanel} hidden={tab !== 'clawpartner'}>
        <ClawPartnerImportTab t={t} active={tab === 'clawpartner'} cwd={workspace === 'all' ? workspaces[0]?.path : workspace}
          workspaces={workspaces} userRoot={userRoot} onWorkspace={workspace === 'all' ? () => {} : setWorkspace} />
      </div>
      {editing === undefined ? null : <div className={css.tabPanel} hidden={tab !== 'edit'}>
        <EditTab key={editing.path} t={t} skill={editing} {...(editCwd === undefined ? {} : { cwd: editCwd })}
          onSaved={done} onCancel={closeEditor} />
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
