/** LePal skill marketplace list, detail, subscription, and install entry. */
import { useCallback, useEffect, useMemo, useState, type ChangeEvent } from 'react'
import {
  Button,
  IconDownloadOutlineRegular,
  IconGlobeOutlineRegular,
  IconLikeOutlineRegular,
  IconRefreshOutlineRegular,
  IconSearchOutlineRegular,
  IconSkillOutlineMedium,
  Input,
  Tag,
  fileSizeText,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import {
  getMarketSkill,
  listMarketSkills,
  setMarketSubscription,
  SkillExplorerApiError,
  type MarketList,
  type MarketSkillDetail,
  type MarketSkillSummary,
} from './api.ts'
import { ResultNotice } from './feedback.tsx'
import type { SkillExplorerKey } from './locales.ts'
import { MarketSignInPanel, useMarketAccount } from './market-sign-in.tsx'
import type { MarketInstallTarget } from './MarketInstallTab.tsx'
import css from './panel.module.css'

type Translate = (key: SkillExplorerKey) => string
type Sort = 'recent' | 'subscribed' | 'downloaded'

function dateText(value: string): string {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString()
}

function messageOf(reason: unknown, fallback: string): string {
  return reason instanceof Error && reason.message !== '' ? reason.message : fallback
}

function matchesMarket(skill: MarketSkillSummary, needle: string): boolean {
  if (needle === '') return true
  return [skill.name, skill.title, skill.description, skill.createdBy.displayName, skill.latestPublisher.displayName]
    .some(value => value.toLowerCase().includes(needle))
}

function sortedSkills(items: readonly MarketSkillSummary[], sort: Sort): MarketSkillSummary[] {
  return [...items].sort((left, right) => {
    if (sort === 'subscribed') {
      return right.subscriberCount - left.subscriberCount
        || right.downloadCount - left.downloadCount
        || left.name.localeCompare(right.name)
    }
    if (sort === 'downloaded') {
      return right.downloadCount - left.downloadCount
        || right.subscriberCount - left.subscriberCount
        || left.name.localeCompare(right.name)
    }
    return right.updatedAt.localeCompare(left.updatedAt) || left.name.localeCompare(right.name)
  })
}

function MarketCard({ t, skill, busy, selected, onSelectSkill, onSubscribeSkill, onInstallLatest }: {
  readonly t: Translate
  readonly skill: MarketSkillSummary
  readonly busy: boolean
  readonly selected: boolean
  readonly onSelectSkill: (skill: MarketSkillSummary) => void
  readonly onSubscribeSkill: (skill: MarketSkillSummary) => void
  readonly onInstallLatest: (skill: MarketSkillSummary) => void
}) {
  const onSelect = useCallback((): void => { onSelectSkill(skill) }, [onSelectSkill, skill])
  const onSubscribe = useCallback((): void => { onSubscribeSkill(skill) }, [onSubscribeSkill, skill])
  const onInstall = useCallback((): void => { onInstallLatest(skill) }, [onInstallLatest, skill])
  return <article className={css.marketItem} data-active={selected || undefined} data-dsh-part="skill-market-card">
    <button type="button" className={css.candidatePreview} aria-pressed={selected} onClick={onSelect}>
      <span className={css.skillIcon} aria-hidden="true"><IconSkillOutlineMedium size={18} /></span>
      <span className={css.candidateText}>
        <span className={css.marketItemTitle}>{skill.title}</span>
        <span className={css.candidateName}>
          {`${skill.name} · ${t('market.versionLabel').replace('{version}', skill.latestVersion)}`}
        </span>
        <span className={css.candidateDesc}>{skill.description}</span>
        <span className={css.marketItemMeta}>
          {t('market.by').replace('{name}', skill.latestPublisher.displayName)}
          {' · '}{t('market.updated').replace('{date}', dateText(skill.updatedAt))}
        </span>
      </span>
    </button>
    <div className={css.marketItemFooter}>
      <div className={css.cardTags}>
        <Tag tone="neutral">{t('market.subscribers').replace('{count}', String(skill.subscriberCount))}</Tag>
        <Tag tone="neutral">{t('market.downloads').replace('{count}', String(skill.downloadCount))}</Tag>
        {skill.subscribed ? <Tag tone="success">{t('market.subscribed')}</Tag> : null}
      </div>
      <span className={css.skillActions}>
        <Button size="sm" variant="outline" aria-pressed={skill.subscribed} disabled={busy}
          icon={<IconLikeOutlineRegular size={14} />} onClick={onSubscribe}>
          {skill.subscribed ? t('market.unsubscribe') : t('market.subscribe')}
        </Button>
        <Button size="sm" variant="primary" disabled={busy}
          icon={<IconDownloadOutlineRegular size={14} />} onClick={onInstall}>
          {t('market.install')}
        </Button>
      </span>
    </div>
  </article>
}

function SubscribeButton({ t, skill, busy, size = 'sm', onToggle }: {
  readonly t: Translate
  readonly skill: MarketSkillSummary
  readonly busy: boolean
  readonly size?: 'sm' | 'md'
  readonly onToggle: (skill: MarketSkillSummary) => void
}) {
  const toggle = useCallback((): void => { onToggle(skill) }, [onToggle, skill])
  return <Button size={size} variant="outline" aria-pressed={skill.subscribed} disabled={busy}
    icon={<IconLikeOutlineRegular size={14} />} onClick={toggle}>
    {skill.subscribed ? t('market.unsubscribe') : t('market.subscribe')}
  </Button>
}

function VersionRow({ t, name, title, version, onInstall }: {
  readonly t: Translate
  readonly name: string
  readonly title: string
  readonly version: MarketSkillDetail['versions'][number]
  readonly onInstall: (target: MarketInstallTarget) => void
}) {
  const install = useCallback((): void => {
    onInstall({ name, title, version: version.version })
  }, [name, onInstall, title, version.version])
  return <li data-dsh-part="skill-market-version">
    <div className={css.marketVersionText}>
      <div className={css.marketVersionHead}>
        <strong>{version.version}</strong>
        <span>{dateText(version.createdAt)}</span>
      </div>
      {version.changelog === '' ? null : <p>{version.changelog}</p>}
      <span className={css.marketItemMeta}>
        {t('market.by').replace('{name}', version.createdBy.displayName)}
        {' · '}{t('market.files').replace('{count}', String(version.fileCount))}
        {' · '}{t('market.downloads').replace('{count}', String(version.downloadCount))}
        {' · '}{fileSizeText(version.size)}
      </span>
    </div>
    <Button size="sm" variant="outline" icon={<IconDownloadOutlineRegular size={14} />} onClick={install}>
      {t('market.install')}
    </Button>
  </li>
}

/**
 * Skill marketplace page. It requires local LePal login before loading or
 * changing marketplace state, and every install enters the shared import wizard.
 */
export function SkillMarketTab({ t, active, onInstall }: {
  readonly t: Translate
  readonly active: boolean
  readonly onInstall: (target: MarketInstallTarget) => void
}) {
  const account = useMarketAccount(t, active)
  const refreshAccount = account.refresh
  const [market, setMarket] = useState<MarketList>()
  const [selectedName, setSelectedName] = useState<string>()
  const [detail, setDetail] = useState<MarketSkillDetail>()
  const [loading, setLoading] = useState(false)
  const [detailLoading, setDetailLoading] = useState(false)
  const [error, setError] = useState('')
  const [detailError, setDetailError] = useState('')
  const [actionError, setActionError] = useState('')
  const [subscribing, setSubscribing] = useState<string>()
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState<Sort>('recent')
  const signedIn = account.state?.signedIn === true

  const load = useCallback(async (): Promise<void> => {
    if (!signedIn) return
    setLoading(true)
    try {
      const next = await listMarketSkills()
      setMarket(next)
      setError('')
      setSelectedName(current => current !== undefined && next.items.some(item => item.name === current)
        ? current
        : next.items[0]?.name)
    } catch (reason) {
      if (reason instanceof SkillExplorerApiError && reason.status === 401) {
        refreshAccount()
        setError(t('market.loginAgain'))
      } else {
        setError(messageOf(reason, t('market.error')))
      }
    } finally {
      setLoading(false)
    }
  }, [refreshAccount, signedIn, t])

  useEffect(() => {
    if (active && signedIn) void load()
  }, [active, signedIn, load])

  const loadDetail = useCallback(async (name: string): Promise<void> => {
    setDetailLoading(true)
    setDetailError('')
    try {
      const next = await getMarketSkill(name)
      setDetail(next)
    } catch (reason) {
      setDetailError(messageOf(reason, t('market.detailError')))
    } finally {
      setDetailLoading(false)
    }
  }, [t])

  useEffect(() => {
    if (!active || !signedIn || selectedName === undefined) return
    if (detail?.name === selectedName) return
    setDetail(undefined)
    void loadDetail(selectedName)
  }, [active, detail?.name, loadDetail, selectedName, signedIn])

  const subscribe = useCallback(async (name: string, next: boolean): Promise<void> => {
    if (subscribing !== undefined) return
    setSubscribing(name)
    setActionError('')
    try {
      const result = await setMarketSubscription(name, next)
      setMarket((current) => {
        if (current === undefined) return current
        const previous = current.items.find(item => item.name === name)?.subscribed ?? false
        const delta = Number(result.subscribed) - Number(previous)
        return {
          ...current,
          items: current.items.map(item => item.name === name
            ? { ...item, subscribed: result.subscribed, subscriberCount: result.subscriberCount, downloadCount: result.downloadCount }
            : item),
          stats: {
            ...current.stats,
            totalSubscriptions: Math.max(0, current.stats.totalSubscriptions + delta),
            mySubscriptions: Math.max(0, current.stats.mySubscriptions + delta),
          },
        }
      })
      setDetail(current => current?.name === name
        ? { ...current, subscribed: result.subscribed, subscriberCount: result.subscriberCount, downloadCount: result.downloadCount }
        : current)
    } catch (reason) {
      if (reason instanceof SkillExplorerApiError && reason.status === 401) {
        refreshAccount()
        setActionError(t('market.loginAgain'))
      } else {
        setActionError(messageOf(reason, t('market.subscribeError')))
      }
    } finally {
      setSubscribing(undefined)
    }
  }, [refreshAccount, subscribing, t])

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase()
    return sortedSkills((market?.items ?? []).filter(item => matchesMarket(item, needle)), sort)
  }, [market, query, sort])
  const summary = filtered.find(item => item.name === selectedName)
    ?? market?.items.find(item => item.name === selectedName)
  const shownDetail = detail?.name === selectedName ? detail : undefined
  const onQueryChange = useCallback((event: ChangeEvent<HTMLInputElement>): void => {
    setQuery(event.target.value)
  }, [])
  const onSortChange = useCallback((event: ChangeEvent<HTMLSelectElement>): void => {
    setSort(event.target.value as Sort)
  }, [])
  const onRefresh = useCallback((): void => { void load() }, [load])
  const retryDetail = useCallback((): void => {
    if (selectedName !== undefined) void loadDetail(selectedName)
  }, [loadDetail, selectedName])
  const selectSkill = useCallback((skill: MarketSkillSummary): void => { setSelectedName(skill.name) }, [])
  const toggleSkillSubscription = useCallback((skill: MarketSkillSummary): void => {
    void subscribe(skill.name, !skill.subscribed)
  }, [subscribe])
  const installLatestForSkill = useCallback((skill: MarketSkillSummary): void => {
    onInstall({ name: skill.name, title: skill.title, version: skill.latestVersion })
  }, [onInstall])
  const installLatestForSummary = useCallback((): void => {
    if (summary === undefined) return
    onInstall({
      name: summary.name,
      title: shownDetail?.title ?? summary.title,
      version: shownDetail?.latestVersion ?? summary.latestVersion,
    })
  }, [onInstall, shownDetail, summary])

  if (!signedIn) return <div className={css.fillBody}>
    <MarketSignInPanel t={t} account={account} />
  </div>

  const latestNotes = summary === undefined ? '' : shownDetail?.latestChangelog ?? summary.latestChangelog

  return <div className={css.fillBody} data-dsh-part="skill-market">
    <div className={css.marketHeader}>
      <div>
        <h3 className={css.marketHeading}>{t('market.heading')}</h3>
        <p className={css.formSectionHint}>{t('market.intro')}</p>
      </div>
      <div className={css.marketStats} aria-label={t('market.stats')}>
        {market === undefined ? null : <>
          <Tag tone="outline">{t('market.stat.skills').replace('{count}', String(market.stats.skillCount))}</Tag>
          <Tag tone="outline">{t('market.stat.subscriptions').replace('{count}', String(market.stats.totalSubscriptions))}</Tag>
          <Tag tone="outline">{t('market.stat.downloads').replace('{count}', String(market.stats.totalDownloads))}</Tag>
          <Tag tone="info">{t('market.stat.mine').replace('{count}', String(market.stats.mySubscriptions))}</Tag>
        </>}
      </div>
    </div>
    <div className={css.marketToolbar}>
      <Input className={css.search ?? ''} icon={<IconSearchOutlineRegular size={16} />} type="search"
        value={query} spellCheck={false} aria-label={t('market.search')} placeholder={t('market.search')}
        onChange={onQueryChange} />
      <select className={css.workspaceSelect} aria-label={t('market.sort')} value={sort} onChange={onSortChange}>
        <option value="recent">{t('market.sort.recent')}</option>
        <option value="subscribed">{t('market.sort.subscribed')}</option>
        <option value="downloaded">{t('market.sort.downloaded')}</option>
      </select>
      <span className={css.toolbarSpacer} />
      <span className={css.marketUser}>{account.state?.user?.displayName ?? ''}</span>
      <Button size="sm" variant="ghost" icon={<IconRefreshOutlineRegular size={14} />}
        disabled={loading} onClick={onRefresh}>
        {loading ? t('list.refreshing') : t('refresh')}
      </Button>
    </div>
    {actionError === '' ? null : <p className={css.error} role="alert">{actionError}</p>}
    {error !== '' ? <ResultNotice tone="error" title={t('market.error')} description={error}
      action={<Button size="sm" variant="outline" disabled={loading} onClick={onRefresh}>{t('result.retry')}</Button>} /> : null}
    {market === undefined && loading ? <p className={css.empty} role="status">{t('market.loading')}</p> : null}
    {market !== undefined && market.items.length === 0 ? <div className={css.emptyState}>
      <span className={css.emptyIcon} aria-hidden="true"><IconGlobeOutlineRegular size={24} /></span>
      <p className={css.empty}>{t('market.empty')}</p>
    </div> : null}
    {market !== undefined && market.items.length > 0 && filtered.length === 0
      ? <p className={css.empty}>{t('market.emptyQuery').replace('{query}', query.trim())}</p>
      : null}
    {market !== undefined && market.items.length > 0 ? <div className={css.clawLayout}>
      <section className={css.candidatePanel} aria-label={t('market.listLabel')}>
        <div className={css.candidateToolbar}>
          <span className={css.count}>{t('market.count').replace('{count}', String(filtered.length))}</span>
        </div>
        <div className={css.candidateList}>
          {filtered.map(skill => <MarketCard key={skill.name} t={t} skill={skill}
            busy={subscribing === skill.name} selected={selectedName === skill.name}
            onSelectSkill={selectSkill} onSubscribeSkill={toggleSkillSubscription}
            onInstallLatest={installLatestForSkill} />)}
        </div>
      </section>
      <section className={css.previewBody} aria-label={t('market.detailLabel')}>
        {shownDetail === undefined && detailLoading ? <div className={css.previewEmpty} role="status">{t('market.detailLoading')}</div> : null}
        {detailError !== '' ? <div className={css.previewEmpty}>
          <p className={css.error} role="alert">{detailError}</p>
          <Button size="sm" variant="outline" onClick={retryDetail}>{t('result.retry')}</Button>
        </div> : null}
        {shownDetail === undefined && chosenSummaryOK(summary, detailLoading)
          ? <div className={css.previewEmpty}><p>{t('market.selectHint')}</p></div> : null}
        {summary === undefined ? null : <div className={css.previewPanel}>
          <header className={css.previewHeader}>
            <span className={css.skillIcon} aria-hidden="true"><IconSkillOutlineMedium size={20} /></span>
            <div className={css.skillHeading}>
              <h3 className={css.skillName}>{shownDetail?.title ?? summary.title}</h3>
              <p className={css.skillDesc}>
                {`${shownDetail?.name ?? summary.name} · ${t('market.versionLabel').replace('{version}', shownDetail?.latestVersion ?? summary.latestVersion)}`}
              </p>
              <p className={css.skillDesc}>{shownDetail?.description ?? summary.description}</p>
            </div>
          </header>
          <div className={css.cardTags}>
            <Tag tone="neutral">{t('market.by').replace('{name}', (shownDetail ?? summary).latestPublisher.displayName)}</Tag>
            <Tag tone="neutral">{t('market.subscribers').replace('{count}', String((shownDetail ?? summary).subscriberCount))}</Tag>
            <Tag tone="neutral">{t('market.downloads').replace('{count}', String((shownDetail ?? summary).downloadCount))}</Tag>
            <Tag tone="neutral">{t('market.files').replace('{count}', String((shownDetail ?? summary).fileCount))}</Tag>
            <Tag tone="neutral">{t('market.size').replace('{size}', fileSizeText((shownDetail ?? summary).archiveSize))}</Tag>
          </div>
          <div className={css.marketDetailActions}>
            <SubscribeButton t={t} skill={shownDetail ?? summary} size="md"
              busy={subscribing === summary.name} onToggle={toggleSkillSubscription} />
            <Button variant="primary" icon={<IconDownloadOutlineRegular size={14} />}
              onClick={installLatestForSummary}>
              {t('market.installLatest')}
            </Button>
          </div>
          {latestNotes === '' ? null : <section className={css.previewSection}>
            <h4>{t('market.latestChangelog')}</h4>
            <p className={css.marketChangelog}>{latestNotes}</p>
          </section>}
          <section className={css.previewSection}>
            <h4>{t('market.versions').replace('{count}', String((shownDetail ?? summary).versionCount))}</h4>
            {shownDetail === undefined ? <p className={css.empty} role="status">{t('market.detailLoading')}</p>
              : <ul className={css.marketVersions}>
                {shownDetail.versions.map(version => <VersionRow key={version.version} t={t}
                  name={shownDetail.name} title={shownDetail.title} version={version} onInstall={onInstall} />)}
              </ul>}
          </section>
        </div>}
      </section>
    </div> : null}
  </div>
}

function chosenSummaryOK(summary: MarketSkillSummary | undefined, loading: boolean): boolean {
  return summary === undefined && !loading
}
