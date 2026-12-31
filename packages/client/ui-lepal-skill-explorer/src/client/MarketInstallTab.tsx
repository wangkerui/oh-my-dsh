/** Marketplace install wizard that reuses the local import review and confirmation flow. */
/* jscpd:ignore-start -- the marketplace install wizard mirrors local import and ClawPartner review flows over its own source. */
import { useCallback, useEffect, useRef, useState, type SyntheticEvent } from 'react'
import { Button } from '@deepseek-ai/dsh-client-ui-primitives/client'
import {
  bytesToBase64,
  downloadMarketSkill,
  importReviewedSkills,
  importSkippedSkills,
  startImportReview,
  type ImportSource,
  type WorkspaceItem,
} from './api.ts'
import { ResultNotice, writeResultFromImport, type WriteResult } from './feedback.tsx'
import {
  GuidedFormHeading,
  ImportTargetFields,
  projectSkillRoot,
  ResultStep,
  ReviewRow,
  ReviewStep,
  reviewAllApproved,
  useReviewTask,
} from './forms.tsx'
import type { SkillExplorerKey } from './locales.ts'
import css from './panel.module.css'

type Translate = (key: SkillExplorerKey) => string

/** Marketplace skill selected for installation. */
export interface MarketInstallTarget {
  readonly name: string
  readonly title: string
  readonly version: string
}

/**
 * Install one marketplace version through the same destination, AI review,
 * unapproved confirmation, and result steps as local skill import.
 */
export function MarketInstallTab({ t, target, cwd: initialCwd, workspaces, userRoot, onWorkspace, onSaved, onCancel }: {
  readonly t: Translate
  readonly target: MarketInstallTarget
  readonly cwd?: string | undefined
  readonly workspaces: readonly WorkspaceItem[]
  readonly userRoot: string
  readonly onWorkspace: (path: string) => void
  readonly onSaved: (result: WriteResult) => void
  readonly onCancel: () => void
}) {
  const [step, setStep] = useState(0)
  const [cwd, setCwd] = useState(initialCwd)
  const [lastInitialCwd, setLastInitialCwd] = useState(initialCwd)
  if (lastInitialCwd !== initialCwd) {
    setLastInitialCwd(initialCwd)
    setCwd(initialCwd)
  }
  const [root, setRoot] = useState<'user' | 'project'>('user')
  const [source, setSource] = useState<ImportSource>()
  const [downloading, setDownloading] = useState(false)
  const [downloadError, setDownloadError] = useState('')
  const [skipConfirm, setSkipConfirm] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [result, setResult] = useState<WriteResult>()
  const [failedAction, setFailedAction] = useState<'commit' | 'skip'>('commit')
  const sequence = useRef(0)
  const { review, reviewError, categoryValues, setCategoryValues, clearReview, startReview } = useReviewTask(t)
  const sourceLabel = `${target.name}@${target.version}`
  const destinationPath = root === 'user' ? userRoot : projectSkillRoot(workspaces.find(workspace => workspace.path === cwd))
  const steps = [
    t('form.step.location'),
    t('form.step.review'),
    t('result.title'),
  ]
  const reviewStep = 1
  const resultStep = 2

  const loadArchive = useCallback(async (): Promise<void> => {
    const current = ++sequence.current
    setDownloading(true)
    setDownloadError('')
    try {
      const bytes = await downloadMarketSkill(target.name, target.version)
      if (current !== sequence.current) return
      setSource({ archive: bytesToBase64(bytes) })
    } catch (reason) {
      if (current === sequence.current) {
        setDownloadError(reason instanceof Error ? reason.message : t('market.install.downloadFailed'))
      }
    } finally {
      if (current === sequence.current) setDownloading(false)
    }
  }, [t, target.name, target.version])

  useEffect(() => { void loadArchive() }, [loadArchive])
  useEffect(() => () => { sequence.current += 1 }, [])
  const retryDownload = useCallback((): void => { void loadArchive() }, [loadArchive])

  const beginReview = async (): Promise<void> => {
    if (source === undefined || busy) return
    setBusy(true)
    setSkipConfirm(false)
    setResult(undefined)
    try { await startReview(() => startImportReview(source)) } finally { setBusy(false) }
  }

  useEffect(() => {
    if (step !== reviewStep || result !== undefined || review !== undefined || reviewError !== '' || busy || source === undefined) return
    void beginReview()
  }, [busy, result, review, reviewError, reviewStep, source, step])

  const resetInstall = (): void => {
    clearReview()
    setSkipConfirm(false)
    setResult(undefined)
    setError('')
    setStep(0)
  }

  const close = useCallback((): void => {
    resetInstall()
    onCancel()
  }, [onCancel])

  const performSkipImport = async (): Promise<void> => {
    if (source === undefined || busy) return
    clearReview()
    setSkipConfirm(false)
    setBusy(true)
    setError('')
    try {
      setResult(writeResultFromImport('import', await importSkippedSkills(root, cwd, source), undefined))
      setStep(resultStep)
    } catch (reason) {
      setFailedAction('skip')
      setError(reason instanceof Error ? reason.message : t('form.error'))
    } finally { setBusy(false) }
  }

  const requestSkipImport = useCallback((): void => {
    if (skipConfirm) { void performSkipImport(); return }
    setSkipConfirm(true)
  }, [performSkipImport, skipConfirm])

  const commitReviewed = async (): Promise<void> => {
    if (review === undefined || busy) return
    if (review.status === 'running') return
    if (review.status === 'cancelled') { await performSkipImport(); return }
    const imported = Object.fromEntries(review.candidates.flatMap((candidate) => {
      const selected = categoryValues[candidate.name] ?? candidate.category
      return [[candidate.name, selected]]
    }))
    setBusy(true)
    setError('')
    try {
      setResult(writeResultFromImport('import', await importReviewedSkills(review.id, root, cwd, imported), review))
      setStep(resultStep)
    } catch (reason) {
      setFailedAction('commit')
      setError(reason instanceof Error ? reason.message : t('form.error'))
    } finally { setBusy(false) }
  }

  const retryWrite = useCallback((): void => {
    if (failedAction === 'skip') void performSkipImport()
    else void commitReviewed()
  }, [commitReviewed, failedAction, performSkipImport])

  const finish = useCallback((): void => {
    const written = result
    if (written === undefined) return
    resetInstall()
    onSaved(written)
  }, [onSaved, result])

  const submit = useCallback(async (event: SyntheticEvent): Promise<void> => {
    event.preventDefault()
    if (result !== undefined) { finish(); return }
    if (step === 0) {
      if (source !== undefined) setStep(1)
      return
    }
    if (step === reviewStep) {
      if (review === undefined) { await performSkipImport(); return }
      await commitReviewed()
    }
  }, [commitReviewed, finish, performSkipImport, result, review, source, step])

  const approved = reviewAllApproved(review)
  const selectStep = useCallback((next: number): void => {
    if (next < step) {
      clearReview()
      setSkipConfirm(false)
      setResult(undefined)
      setError('')
      setFailedAction('commit')
    }
    setStep(next)
  }, [clearReview, step])
  const onWorkspaceChange = useCallback((path: string): void => {
    setCwd(path)
    onWorkspace(path)
  }, [onWorkspace])
  const onReviewCategory = useCallback((name: string, category: string): void => {
    setCategoryValues(current => ({ ...current, [name]: category }))
  }, [setCategoryValues])
  const onRetryReview = useCallback((): void => { void beginReview() }, [beginReview])
  const onPrevious = useCallback((): void => { selectStep(step - 1) }, [selectStep, step])
  const onSubmit = useCallback((event: SyntheticEvent): void => { void submit(event) }, [submit])
  let stepHint: string | undefined
  if (step === 0) stepHint = t('market.install.locationHint')
  else if (step === reviewStep) stepHint = t('form.reviewIntro')
  let primaryLabel: string
  if (step === 0) primaryLabel = t('form.next')
  else if (step === reviewStep) {
    if (review?.status === 'running') primaryLabel = t('form.reviewing')
    else if (busy) primaryLabel = review === undefined ? t('form.reviewStarting') : t('market.install.installing')
    else primaryLabel = approved ? t('market.install.install') : t('market.install.installUnapproved')
  } else primaryLabel = t('result.backToList')
  const primaryDisabled = downloading || busy
    || (step === 0 && source === undefined)
    || (step === reviewStep && review?.status === 'running')
  const renderStepContent = (): React.ReactNode => {
    if (step === 0) return <>
      <ImportTargetFields t={t} root={root} cwd={cwd} workspaces={workspaces} userRoot={userRoot} disabled={busy}
        onRoot={setRoot} onWorkspace={onWorkspaceChange} />
      <dl className={css.review}>
        <ReviewRow label={t('market.source')} value={sourceLabel} />
        <ReviewRow label={t('form.destination')} value={destinationPath} />
      </dl>
    </>
    if (step === resultStep) {
      if (result === undefined) return null
      return <ResultStep t={t} result={result} details={<>
        <ReviewRow label={t('market.source')} value={sourceLabel} />
        <ReviewRow label={t('form.destination')} value={destinationPath} />
      </>} />
    }
    return <ReviewStep t={t} review={review} reviewError={reviewError} starting={busy} busy={busy}
      skipConfirm={skipConfirm} action="import" categoryValues={categoryValues}
      onCategory={onReviewCategory}
      onRetry={onRetryReview} onSkip={requestSkipImport}
      details={<>
        <ReviewRow label={t('market.source')} value={sourceLabel} />
        <ReviewRow label={t('form.destination')} value={destinationPath} />
      </>} />
  }

  return <form className={css.form} onSubmit={onSubmit}>
    <div className={css.formScroll}>
      <GuidedFormHeading t={t} title={t('market.installTitle')} intro={t('market.installIntro')}
        guideLabel={t('market.installSteps')} steps={steps} current={step} onSelect={selectStep}
        onCancel={result === undefined ? close : finish} backDisabled={busy} backLabel={t('market.backToMarket')} />
      <section className={css.formCard}>
        <h4 className={css.formSectionTitle}>{steps[step]}</h4>
        {stepHint === undefined ? null : <p className={css.formSectionHint}>{stepHint}</p>}
        {downloading ? <p className={css.empty} role="status">{t('market.install.downloading')}</p> : null}
        {downloadError === '' ? null : <ResultNotice tone="error" title={t('market.install.downloadFailed')}
          description={downloadError}
          action={<Button type="button" size="sm" variant="outline" disabled={downloading}
            onClick={retryDownload}>{t('result.retry')}</Button>} />}
        {source === undefined ? null : renderStepContent()}
      </section>
      {error === '' ? null : <ResultNotice tone="error" title={t('form.error')} description={error}
        action={<Button type="button" size="sm" variant="outline" disabled={busy}
          onClick={retryWrite}>{t('result.retry')}</Button>} />}
    </div>
    <div className={css.formActions}>
      {result === undefined ? <Button variant="ghost" disabled={busy} onClick={close}>{t('form.cancel')}</Button> : null}
      <span className={css.actionSpacer} />
      {step === 0 ? null : <Button variant="outline" disabled={busy} onClick={onPrevious}>
        {t('form.previous')}
      </Button>}
      <Button type="submit" variant="primary" disabled={primaryDisabled}>
        {primaryLabel}
      </Button>
    </div>
  </form>
}
/* jscpd:ignore-end */
