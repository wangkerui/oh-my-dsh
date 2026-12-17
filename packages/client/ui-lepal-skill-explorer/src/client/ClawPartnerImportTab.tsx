/** ClawPartner candidate preview and reviewed, create-only batch import. */
import { useCallback, useEffect, useRef, useState, type SyntheticEvent } from 'react'
import {
  Button,
  IconRefreshOutlineRegular,
  IconSkillOutlineMedium,
  IconUploadOutlineRegular,
  fileSizeText,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import {
  cancelImportReview,
  getImportReview,
  importClawPartnerSkipped,
  importReviewedSkills,
  listClawPartnerSkills,
  readClawPartnerSkill,
  startClawPartnerReview,
  type ClawPartnerList,
  type ClawPartnerPreview,
  type ClawPartnerSkill,
  type ImportReviewSnapshot,
  type WorkspaceItem,
} from './api.ts'
import { aiCategoryChoices } from './categories.ts'
import { ResultNotice, writeResultFromImport, type WriteResult } from './feedback.tsx'
import {
  GuidedFormHeading,
  ImportTargetFields,
  ResultStep,
  ReviewActivityLine,
  ReviewCandidateItem,
  ReviewProgressCounts,
  ReviewRow,
} from './forms.tsx'
import type { SkillExplorerKey } from './locales.ts'
import css from './panel.module.css'

type Translate = (key: SkillExplorerKey) => string
const REVIEW_POLL_MS = 250

/** One selectable candidate; previewing never changes the selection. */
function CandidateRow({ skill, t, selected, active, onToggle, onPreview }: {
  readonly skill: ClawPartnerSkill
  readonly t: Translate
  readonly selected: boolean
  readonly active: boolean
  readonly onToggle: (skill: ClawPartnerSkill) => void
  readonly onPreview: (skill: ClawPartnerSkill) => Promise<void>
}) {
  const toggle = useCallback((): void => { onToggle(skill) }, [onToggle, skill])
  const preview = useCallback((): void => { void onPreview(skill) }, [onPreview, skill])
  return <article className={css.candidate} data-active={active || undefined}>
    <input className={css.skillCheckbox} type="checkbox" checked={selected}
      aria-label={t('clawpartner.selectNamed').replace('{name}', skill.name)} onChange={toggle} />
    <button type="button" className={css.candidatePreview} aria-label={t('clawpartner.previewNamed').replace('{name}', skill.name)}
      onClick={preview}>
      <span className={css.skillIcon} aria-hidden="true"><IconSkillOutlineMedium size={18} /></span>
      <span className={css.candidateText}>
        <span className={css.candidateName}>{skill.name}</span>
        <span className={css.candidateDesc}>{skill.description}</span>
      </span>
    </button>
  </article>
}

/** Read-only instructions and bundle files for the previewed candidate. */
function CandidatePreview({ t, skill, preview, loading, error, onRetry }: {
  readonly t: Translate
  readonly skill: ClawPartnerSkill | undefined
  readonly preview: ClawPartnerPreview | undefined
  readonly loading: boolean
  readonly error: string
  readonly onRetry: () => void
}) {
  if (skill === undefined) return <div className={css.previewEmpty}>
    <span className={css.emptyIcon} aria-hidden="true"><IconSkillOutlineMedium size={24} /></span>
    <p>{t('clawpartner.previewEmpty')}</p>
  </div>
  if (loading) return <div className={css.previewEmpty} role="status">{t('clawpartner.previewLoading')}</div>
  if (error !== '') return <div className={css.previewEmpty}>
    <p className={css.error} role="alert">{error}</p>
    <Button size="sm" variant="outline" onClick={onRetry}>{t('clawpartner.retryPreview')}</Button>
  </div>
  if (preview === undefined) return <div className={css.previewEmpty}>{t('clawpartner.previewError')}</div>
  return <div className={css.previewPanel}>
    <header className={css.previewHeader}>
      <span className={css.skillIcon} aria-hidden="true"><IconSkillOutlineMedium size={20} /></span>
      <div className={css.skillHeading}>
        <h3 className={css.skillName}>{preview.name}</h3>
        <p className={css.skillDesc}>{preview.description}</p>
      </div>
    </header>
    {preview.whenToUse === undefined || preview.whenToUse === ''
      ? null
      : <p className={css.skillWhen}>{t('list.when').replace('{when}', preview.whenToUse)}</p>}
    <code className={css.skillPath}>{preview.path}</code>
    <section className={css.previewSection}>
      <h4>{t('clawpartner.instructions')}</h4>
      <pre className={css.previewCode}>{preview.content}</pre>
    </section>
    <section className={css.previewSection}>
      <h4>{t('clawpartner.files')} · {preview.files.length}</h4>
      <ul className={css.previewFiles}>
        {preview.files.map(file => <li key={file.path}><code>{file.path}</code><span>{fileSizeText(file.size)}</span></li>)}
      </ul>
      {preview.truncated ? <p className={css.fieldHint}>{t('clawpartner.filesTruncated')}</p> : null}
    </section>
  </div>
}

/** ClawPartner import body; candidate loading starts only when the page becomes active. */
export function ClawPartnerImportTab({ t, active, cwd, workspaces, userRoot, onWorkspace, onSaved, onCancel }: {
  readonly t: Translate
  readonly active: boolean
  readonly cwd?: string | undefined
  readonly workspaces: readonly WorkspaceItem[]
  readonly userRoot: string
  readonly onWorkspace: (path: string) => void
  readonly onSaved: (result: WriteResult) => void
  readonly onCancel: () => void
}) {
  const [step, setStep] = useState(0)
  const [list, setList] = useState<ClawPartnerList>()
  const [root, setRoot] = useState<'user' | 'project'>('user')
  const [excluded, setExcluded] = useState<ReadonlySet<string>>(new Set())
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [review, setReview] = useState<ImportReviewSnapshot>()
  const [reviewError, setReviewError] = useState('')
  const [categoryValues, setCategoryValues] = useState<Record<string, string>>({})
  const [skipConfirm, setSkipConfirm] = useState(false)
  const [result, setResult] = useState<WriteResult>()
  const [failedAction, setFailedAction] = useState<'commit' | 'skip'>('commit')
  const [previewing, setPreviewing] = useState<ClawPartnerSkill>()
  const [preview, setPreview] = useState<ClawPartnerPreview>()
  const [previewLoading, setPreviewLoading] = useState(false)
  const [previewError, setPreviewError] = useState('')
  const sequence = useRef(0)
  const previewSequence = useRef(0)
  const steps = [
    t('clawpartner.step.select'),
    t('clawpartner.step.destination'),
    t('clawpartner.step.review'),
    t('result.title'),
  ]
  const resultStep = steps.length - 1
  const reviewStep = resultStep - 1
  const skills = list?.skills ?? []
  const selectedSkills = skills.filter(skill => !excluded.has(skill.path))
  const allSelected = skills.length > 0 && selectedSkills.length === skills.length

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

  useEffect(() => {
    if (review === undefined || review.status !== 'running') return
    let cancelled = false
    const timer = setTimeout(() => {
      void getImportReview(review.id).then((next) => {
        if (cancelled) return
        if (next.status === 'completed') {
          setCategoryValues(Object.fromEntries(next.candidates
            .filter(candidate => candidate.categorySource === 'llm' && candidate.category !== 'other')
            .map(candidate => [candidate.name, candidate.category])))
        }
        setReview(next)
      }).catch((reason: unknown) => {
        if (cancelled) return
        setReview({
          ...review,
          status: 'failed',
          error: reason instanceof Error ? reason.message : t('form.reviewFailed'),
        })
      })
    }, REVIEW_POLL_MS)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [review, t])

  const discardReview = (id: string): void => {
    void cancelImportReview(id).catch((_error: unknown) => {
      // The Host expires abandoned reviews; leaving this page must not block navigation.
    })
  }

  const startReview = async (): Promise<void> => {
    if (busy || selectedSkills.length === 0) return
    if (review !== undefined) discardReview(review.id)
    setBusy(true)
    setReviewError('')
    setReview(undefined)
    setCategoryValues({})
    setSkipConfirm(false)
    setResult(undefined)
    setError('')
    try {
      const started = await startClawPartnerReview(selectedSkills.map(skill => ({ name: skill.name, path: skill.path })))
      setReview(started)
    } catch (reason) {
      setReviewError(reason instanceof Error ? reason.message : t('form.reviewFailed'))
    } finally { setBusy(false) }
  }

  useEffect(() => {
    if (step !== reviewStep || result !== undefined || review !== undefined || reviewError !== '' || busy) return
    if (selectedSkills.length === 0) return
    void startReview()
  }, [busy, result, review, reviewError, reviewStep, selectedSkills.length, step])

  const resetReview = (): void => {
    if (review !== undefined) discardReview(review.id)
    setReview(undefined)
    setReviewError('')
    setCategoryValues({})
    setSkipConfirm(false)
    setResult(undefined)
    setError('')
  }

  const close = useCallback((): void => {
    resetReview()
    setStep(0)
    onCancel()
  }, [onCancel, resetReview])

  const openPreview = useCallback(async (skill: ClawPartnerSkill): Promise<void> => {
    const current = ++previewSequence.current
    setPreviewing(skill)
    setPreview(undefined)
    setPreviewError('')
    setPreviewLoading(true)
    try {
      const next = await readClawPartnerSkill(skill)
      if (current === previewSequence.current) setPreview(next)
    } catch (reason) {
      if (current === previewSequence.current) setPreviewError(reason instanceof Error ? reason.message : t('clawpartner.previewError'))
    } finally {
      if (current === previewSequence.current) setPreviewLoading(false)
    }
  }, [t])

  const retryPreview = useCallback((): void => {
    if (previewing !== undefined) void openPreview(previewing)
  }, [openPreview, previewing])

  const performSkipImport = async (): Promise<void> => {
    if (busy || selectedSkills.length === 0) return
    if (review !== undefined) discardReview(review.id)
    setReview(undefined)
    setReviewError('')
    setCategoryValues({})
    setSkipConfirm(false)
    setBusy(true)
    setError('')
    try {
      const skipped = await importClawPartnerSkipped(
        root,
        cwd,
        selectedSkills.map(skill => ({ name: skill.name, path: skill.path })),
      )
      setResult(writeResultFromImport('import', skipped, undefined))
      setStep(resultStep)
    } catch (reason) {
      setFailedAction('skip')
      setError(reason instanceof Error ? reason.message : t('clawpartner.importError'))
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
      if (candidate.categorySource === 'fixed' && selected === candidate.category) return []
      return [[candidate.name, selected]]
    }))
    setBusy(true)
    setError('')
    try {
      setResult(writeResultFromImport('import', await importReviewedSkills(review.id, root, cwd, imported), review))
      setStep(resultStep)
    } catch (reason) {
      setFailedAction('commit')
      setError(reason instanceof Error ? reason.message : t('clawpartner.importError'))
    } finally { setBusy(false) }
  }

  const retryWrite = useCallback((): void => {
    if (failedAction === 'skip') void performSkipImport()
    else void commitReviewed()
  }, [commitReviewed, failedAction, performSkipImport])

  const toggleAll = useCallback((): void => {
    setExcluded(allSelected ? new Set(skills.map(skill => skill.path)) : new Set())
  }, [allSelected, skills])
  const toggleSkill = useCallback((skill: ClawPartnerSkill): void => {
    setExcluded((current) => {
      const next = new Set(current)
      if (next.has(skill.path)) next.delete(skill.path)
      else next.add(skill.path)
      return next
    })
  }, [])

  const finish = useCallback((): void => {
    const written = result
    if (written === undefined) return
    resetReview()
    setStep(0)
    onSaved(written)
  }, [onSaved, resetReview, result])

  const submit = useCallback(async (event: SyntheticEvent): Promise<void> => {
    event.preventDefault()
    if (result !== undefined) { finish(); return }
    if (step === 0) {
      if (selectedSkills.length > 0) setStep(1)
      return
    }
    if (step === 1) {
      if (selectedSkills.length === 0) return
      setStep(2)
      await startReview()
      return
    }
    if (review === undefined) { await performSkipImport(); return }
    await commitReviewed()
  }, [commitReviewed, finish, performSkipImport, result, review, selectedSkills.length, startReview, step])

  const reviewChoices = aiCategoryChoices()
  const reviewAllApproved = review?.status === 'completed'
    && review.candidates.length === review.total
    && review.candidates.every(candidate =>
      candidate.verdict === 'allow' || candidate.verdict === 'allow-with-warnings')
  const reviewWarnings = review?.candidates.some(candidate => candidate.verdict === 'allow-with-warnings') ?? false
  let completedTone: 'success' | 'warning' = 'warning'
  let completedTitle = t('review.status.rejected')
  if (reviewAllApproved) {
    completedTone = reviewWarnings ? 'warning' : 'success'
    completedTitle = t(reviewWarnings ? 'review.status.approvedWarnings' : 'review.status.approved')
  }
  const reviewFailed = reviewError !== ''
    || review?.status === 'failed'
    || review?.status === 'cancelled'
  const showSkip = review === undefined || review.status === 'running' || reviewFailed
  const selectStep = useCallback((next: number): void => {
    if (next < step) resetReview()
    setStep(next)
  }, [step])
  const onRefresh = useCallback((): void => { void load() }, [load])
  const onReviewCategory = useCallback((name: string, category: string): void => {
    setCategoryValues(current => ({ ...current, [name]: category }))
  }, [])
  const onRetryReview = useCallback((): void => { void startReview() }, [startReview])
  const onPrevious = useCallback((): void => { selectStep(step - 1) }, [selectStep, step])
  const onSubmit = useCallback((event: SyntheticEvent): void => { void submit(event) }, [submit])
  let primaryLabel: string
  if (step < reviewStep) primaryLabel = t('form.next')
  else if (step === reviewStep) {
    if (review?.status === 'running') primaryLabel = t('form.reviewing')
    else if (busy) primaryLabel = review === undefined ? t('form.reviewStarting') : t('form.importing')
    else primaryLabel = reviewAllApproved ? t('form.import') : t('form.importUnapproved')
  } else primaryLabel = t('result.backToList')
  let primaryDisabled: boolean
  if (step < reviewStep) primaryDisabled = loading || busy || selectedSkills.length === 0
  else if (step === reviewStep) primaryDisabled = busy || review?.status === 'running' || selectedSkills.length === 0
  else primaryDisabled = busy
  const renderStepContent = (): React.ReactNode => {
    if (step === 0) return <div className={css.clawLayout}>
      <section className={css.candidatePanel}>
        <div className={css.candidateToolbar}>
          <Button size="sm" variant="ghost" disabled={busy || skills.length === 0} onClick={toggleAll}>
            {allSelected ? t('clawpartner.clearSelection') : t('clawpartner.selectAll')}
          </Button>
          <span className={css.count}>{t('clawpartner.selectedCount').replace('{count}', String(selectedSkills.length))}</span>
        </div>
        <div className={css.candidateList}>
          {skills.map(skill => <CandidateRow key={skill.path} skill={skill} t={t} selected={!excluded.has(skill.path)}
            active={previewing?.path === skill.path} onToggle={toggleSkill}
            onPreview={openPreview} />)}
        </div>
      </section>
      <section className={css.previewBody} aria-label={t('clawpartner.previewTitle')}>
        <CandidatePreview t={t} skill={previewing} preview={preview} loading={previewLoading}
          error={previewError} onRetry={retryPreview} />
      </section>
    </div>
    if (step === resultStep) {
      if (result === undefined) return null
      return <section className={css.formCard}>
        <h4 className={css.formSectionTitle}>{t('result.title')}</h4>
        <ResultStep t={t} result={result} details={<>
          <ReviewRow label={t('clawpartner.step.select')} value={selectedSkills.map(skill => skill.name).join(', ')} />
          <ReviewRow label={t('form.destination')} value={root === 'user' ? userRoot : cwd ?? ''} />
        </>} />
      </section>
    }
    if (step === reviewStep) return <section className={css.formCard}>
      <h4 className={css.formSectionTitle}>{t('clawpartner.step.review')}</h4>
      <p className={css.formSectionHint}>{t('form.reviewIntro')}</p>
      {busy && review === undefined && reviewError === '' ? <div className={css.reviewProgress} role="status" aria-live="polite">
        <span className={css.reviewSpinner} aria-hidden="true" />
        <div>
          <p className={css.reviewProgressTitle}>{t('form.reviewStarting')}</p>
          <p className={css.formSectionHint}>{t('form.reviewingHint')}</p>
        </div>
      </div> : null}
      {reviewError === '' && review?.status === 'running' ? <div className={css.reviewProgress} role="status" aria-live="polite">
        <span className={css.reviewSpinner} aria-hidden="true" />
        <div>
          <p className={css.reviewProgressTitle}>{t('form.reviewing')}</p>
          <p className={css.formSectionHint}>{t('form.reviewingHint')}</p>
          <ReviewActivityLine t={t} activity={review.activity} />
          <progress aria-label={t('form.reviewing')} max={review.total} value={review.completed} />
          <ReviewProgressCounts t={t} review={review} />
        </div>
      </div> : null}
      {reviewError !== '' || review?.status === 'failed' || review?.status === 'cancelled'
        ? <ResultNotice tone="error" title={t('review.status.error')}
          description={reviewError || review?.error || t('form.reviewFailed')}
          action={<Button type="button" size="sm" variant="outline" disabled={busy}
            onClick={onRetryReview}>{t('form.reviewRetry')}</Button>} />
        : null}
      {review?.status === 'completed' ? <>
        <ResultNotice
          tone={completedTone}
          title={completedTitle}
          description={reviewAllApproved ? t('form.reviewApproved') : t('form.reviewCannotEnable')}
          role={reviewAllApproved && !reviewWarnings ? 'status' : 'alert'} />
        <div className={css.reviewCandidates}>{review.candidates.map(candidate => <ReviewCandidateItem key={candidate.name}
          t={t} candidate={candidate} categories={reviewChoices}
          selected={categoryValues[candidate.name] ?? candidate.category}
          disabled={busy}
          onCategory={onReviewCategory} />)}</div>
      </> : null}
      <dl className={css.review}>
        <ReviewRow label={t('clawpartner.step.select')} value={selectedSkills.map(skill => skill.name).join(', ')} />
        <ReviewRow label={t('form.destination')} value={root === 'user' ? userRoot : cwd ?? ''} />
      </dl>
      {showSkip ? <div className={css.reviewSkip}>
        <p>{skipConfirm ? t('form.reviewSkipConfirmHint') : t('form.reviewSkipHint')}</p>
        <Button type="button" variant="outline" size="sm" disabled={busy}
          onClick={requestSkipImport}>
          {skipConfirm ? t('form.reviewSkipConfirm') : t('form.reviewSkip')}
        </Button>
      </div> : null}
    </section>
    return <section className={css.formCard}>
      <h4 className={css.formSectionTitle}>{t('clawpartner.destinationTitle')}</h4>
      <p className={css.formSectionHint}>{t('clawpartner.destinationHint')}</p>
      <ImportTargetFields t={t} root={root} cwd={cwd} workspaces={workspaces} userRoot={userRoot} disabled={busy}
        onRoot={setRoot} onWorkspace={onWorkspace} />
      <div className={css.importSelection}>
        <div className={css.importSelectionHead}>
          <span>{t('clawpartner.selectedCount').replace('{count}', String(selectedSkills.length))}</span>
        </div>
        <ul>{selectedSkills.map(skill => <li key={skill.path}>
          <span className={css.candidateName}>{skill.name}</span>
        </li>)}</ul>
      </div>
    </section>
  }

  return <form className={css.form} aria-busy={loading || busy || review?.status === 'running'} onSubmit={onSubmit}>
    <div className={css.formScroll}>
      <GuidedFormHeading t={t} title={t('clawpartner.title')} intro={t('clawpartner.pageIntro')}
        guideLabel={t('clawpartner.steps')} steps={steps} current={step}
        onSelect={selectStep} onCancel={result === undefined ? close : finish} backDisabled={busy} />
      {step === resultStep ? null : <>
        <div className={css.sourceBanner}>
          <code>{list?.root ?? t('clawpartner.defaultRoot')}</code>
          <span className={css.toolbarSpacer} />
          <Button size="sm" variant="ghost" icon={<IconRefreshOutlineRegular size={14} />}
            disabled={loading || busy} onClick={onRefresh}>{t('refresh')}</Button>
        </div>
        <p className={css.groupHint}>{t('clawpartner.installedOnly')}</p>
      </>}
      {error === '' ? null : <ResultNotice tone="error" title={t('clawpartner.importError')} description={error}
        action={<Button type="button" size="sm" variant="outline" disabled={busy}
          onClick={retryWrite}>{t('result.retry')}</Button>} />}
      {list === undefined && error === '' ? <p className={css.empty}>{t('panel.loading')}</p> : null}
      {list !== undefined && list.skills.length === 0
        ? <p className={css.empty}>{t('clawpartner.empty').replace('{path}', list.root)}</p>
        : null}
      {renderStepContent()}
    </div>
    <div className={css.formActions}>
      {result === undefined ? <Button variant="ghost" disabled={busy} onClick={close}>{t('form.cancel')}</Button> : null}
      <span className={css.actionSpacer} />
      {step === 0 ? null : <Button variant="outline" disabled={busy} onClick={onPrevious}>
        {t('form.previous')}
      </Button>}
      <Button type="submit" variant="primary"
        {...(step === reviewStep ? { icon: <IconUploadOutlineRegular size={14} /> } : {})}
        disabled={primaryDisabled}>
        {primaryLabel}
      </Button>
    </div>
  </form>
}
