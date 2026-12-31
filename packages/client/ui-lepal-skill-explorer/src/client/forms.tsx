/** Guided create, edit, and import forms for the LePal Skill Explorer. */
import { useCallback, useEffect, useRef, useState, type ChangeEvent, type SyntheticEvent } from 'react'
import {
  Button,
  IconCheckOutlineRegular,
  IconChevronLeftOutlineRegular,
  IconUploadOutlineRegular,
  SegmentedControl,
  Tag,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import {
  bytesToBase64, cancelCreateGeneration, cancelImportReview, createSkippedSkill,
  getCreateGeneration, getImportReview, importReviewedSkills, importSkippedSkills,
  startCreateGeneration, startCreateReview, startImportReview, startUpdateReview,
  updateReviewedSkill, updateSkippedSkill,
  type CreateGenerationInput, type CreateGenerationSnapshot, type ImportReviewSnapshot,
  type ReviewedImportCandidate, type SkillDetail, type SkillDraft,
  type SkillDraftInput, type WorkspaceItem,
} from './api.ts'
import { aiCategoryChoices, categorySourceLabel, categoryTitle } from './categories.ts'
import {
  ResultNotice,
  writeResultFromEdit,
  writeResultFromImport,
  writeResultView,
  type WriteResult,
} from './feedback.tsx'
import type { SkillExplorerKey } from './locales.ts'
import css from './panel.module.css'

type Translate = (key: SkillExplorerKey) => string

interface FormProps {
  readonly t: Translate
  readonly cwd?: string | undefined
  readonly workspaces: readonly WorkspaceItem[]
  readonly userRoot: string
  readonly categories: readonly string[]
  readonly onWorkspace: (path: string) => void
  readonly onSaved: (result: WriteResult) => void
  readonly onCancel: () => void
}

interface ImportProps {
  readonly t: Translate
  readonly cwd?: string | undefined
  readonly workspaces: readonly WorkspaceItem[]
  readonly userRoot: string
  readonly onWorkspace: (path: string) => void
  readonly onSaved: (result: WriteResult) => void
  readonly onCancel: () => void
}

/** The project skill directory for the selected Workspace. */
export function projectSkillRoot(workspace: WorkspaceItem | undefined): string {
  return workspace === undefined ? '' : `${workspace.projectRoot.replace(/[\\/]$/u, '')}/.dsh/skills`
}

/** One Workspace option with its real path. */
function WorkspaceOptions({ workspaces }: { workspaces: readonly WorkspaceItem[] }) {
  return <>{workspaces.map(workspace => <option key={workspace.path} value={workspace.path}>
    {workspace.title} — {workspace.path}
  </option>)}</>
}

/** The selected Workspace descriptor, if any. */
function selectedWorkspace(workspaces: readonly WorkspaceItem[], cwd: string | undefined): WorkspaceItem | undefined {
  return workspaces.find(workspace => workspace.path === cwd)
}

/** One labeled form control with optional guidance below it. */
function Field({ label, hint, children }: {
  readonly label: string
  readonly hint?: string | undefined
  readonly children: React.ReactNode
}) {
  return <div className={css.field}>
    <label className={css.fieldControl}>
      <span className={css.fieldLabel}>{label}</span>
      {children}
    </label>
    {hint === undefined ? null : <span className={css.fieldHint}>{hint}</span>}
  </div>
}

/** Localized stepper shared by every guided form. */
export function WizardSteps({ label, steps, current, onSelect }: {
  readonly label: string
  readonly steps: readonly string[]
  readonly current: number
  readonly onSelect: (step: number) => void
}) {
  return <ol className={css.stepList} aria-label={label}
    style={{ gridTemplateColumns: `repeat(${steps.length}, minmax(0, 1fr))` }}>
    {steps.map((step, index) => {
      const state = index < current ? 'done' : index === current ? 'current' : 'future'
      return <li className={css.stepItem} data-state={state} key={step}>
        {index === 0 ? null : <span className={css.stepConnector} aria-hidden="true" />}
        <button type="button" className={css.stepButton} aria-current={state === 'current' ? 'step' : undefined}
          disabled={index > current} onClick={() => { onSelect(index) }}>
          <span className={css.stepMarker} aria-hidden="true">
            {index < current ? <IconCheckOutlineRegular size={12} /> : index + 1}
          </span>
          <span className={css.stepLabel}>{step}</span>
        </button>
      </li>
    })}
  </ol>
}

/** The common form heading, back action, and stepper. */
export function GuidedFormHeading({ t, title, intro, guideLabel, steps, current, onSelect, onCancel, backDisabled, backLabel }: {
  readonly t: Translate
  readonly title: string
  readonly intro: string
  readonly guideLabel: string
  readonly steps: readonly string[]
  readonly current: number
  readonly onSelect: (step: number) => void
  readonly onCancel: () => void
  readonly backDisabled?: boolean | undefined
  readonly backLabel?: string | undefined
}) {
  return <div className={css.formHeading}>
    <Button size="sm" variant="ghost" className={css.backButton} disabled={backDisabled}
      icon={<IconChevronLeftOutlineRegular size={14} />} onClick={onCancel}>{backLabel ?? t('panel.back')}</Button>
    <h3 className={css.formTitle}>{title}</h3>
    <p className={css.formIntro}>{intro}</p>
    <WizardSteps label={guideLabel} steps={steps} current={current} onSelect={onSelect} />
  </div>
}

/** Result content shown in the final wizard step. */
export function ResultStep({ t, result, details }: {
  readonly t: Translate
  readonly result: WriteResult
  readonly details: React.ReactNode
}) {
  const view = writeResultView(t, result)
  return <>
    <ResultNotice tone={view.tone} title={view.title} description={view.description} items={view.items} />
    <dl className={css.review}>{details}</dl>
  </>
}

/** One definition row in a review section. */
export function ReviewRow({ label, value }: { readonly label: string; readonly value: string }) {
  return <div className={css.reviewRow}><dt>{label}</dt><dd>{value}</dd></div>
}

/** The project Workspace selector shown only for workspace-level operations. */
function WorkspaceField({ t, cwd, workspaces, onChange, disabled }: {
  readonly t: Translate
  readonly cwd?: string | undefined
  readonly workspaces: readonly WorkspaceItem[]
  readonly onChange: (path: string) => void
  readonly disabled?: boolean | undefined
}) {
  const changeWorkspace = useCallback((event: ChangeEvent<HTMLSelectElement>): void => {
    onChange(event.target.value)
  }, [onChange])
  return <Field label={t('form.workspace')} hint={t('form.workspaceHint')}><select value={cwd ?? ''} disabled={disabled} onChange={changeWorkspace}>
    {workspaces.length === 0 ? <option value="">{t('form.workspace.none')}</option> : <WorkspaceOptions workspaces={workspaces} />}
  </select></Field>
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
  const selectUser = useCallback((): void => { onRoot('user') }, [onRoot])
  const selectProject = useCallback((): void => { onRoot('project') }, [onRoot])
  return <>
    <fieldset className={css.destinationField} disabled={disabled}>
      <legend className={css.fieldLabel}>{t('form.root')}</legend>
      <p className={css.fieldHint}>{t('form.rootHint')}</p>
      <div className={css.destinationChoices}>
        <label className={css.destinationChoice} data-selected={root === 'user' ? '' : undefined}>
          <input type="radio" name="skill-root" value="user" aria-label={t('form.root.user')}
            checked={root === 'user'} onChange={selectUser} />
          <span className={css.destinationChoiceText}>
            <strong>{t('form.root.user')}</strong>
            <code>{userRoot}</code>
            <small>{t('form.root.userHint')}</small>
          </span>
        </label>
        <label className={css.destinationChoice} data-selected={root === 'project' ? '' : undefined}
          data-disabled={cwd === undefined ? '' : undefined}>
          <input type="radio" name="skill-root" value="project" aria-label={t('form.root.project')}
            checked={root === 'project'} disabled={cwd === undefined} onChange={selectProject} />
          <span className={css.destinationChoiceText}>
            <strong>{t('form.root.project')}</strong>
            <code>{projectSkillRoot(selectedWorkspace(workspaces, cwd))}</code>
            <small>{t('form.root.projectHint')}</small>
          </span>
        </label>
      </div>
    </fieldset>
    {root === 'project' ? <div className={css.workspaceGuide}>
      <WorkspaceField t={t} cwd={cwd} workspaces={workspaces} disabled={disabled} onChange={onWorkspace} />
      <code className={css.workspaceDestination}>{projectSkillRoot(selectedWorkspace(workspaces, cwd))}</code>
    </div> : null}
  </>
}

const SKILL_NAME_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/u
const DEFAULT_CREATE_CONTENT = '# New skill\n\n## Workflow\n\n1. '
const GENERATION_STAGES = ['analyzing', 'generating', 'validating'] as const
const REVIEW_FILE_ROWS = 200
const REVIEW_POLL_MS = 250

/* jscpd:ignore-start -- the shared review-task hook and its ClawPartner twin keep separate state updates. */
/** Shared review job state, polling, classification choices, and cleanup. */
export function useReviewTask(t: Translate) {
  const [review, setReview] = useState<ImportReviewSnapshot>()
  const [reviewError, setReviewError] = useState('')
  const [categoryValues, setCategoryValues] = useState<Record<string, string>>({})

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
      // The Host expires abandoned reviews; leaving this page must not be blocked by cleanup.
    })
  }

  const forgetReview = (): void => {
    setReview(undefined)
    setReviewError('')
    setCategoryValues({})
  }

  const clearReview = (): void => {
    if (review !== undefined) discardReview(review.id)
    forgetReview()
  }

  const startReview = async (operation: () => Promise<ImportReviewSnapshot>): Promise<ImportReviewSnapshot | undefined> => {
    clearReview()
    try {
      const started = await operation()
      setReview(started)
      return started
    } catch (reason) {
      setReviewError(reason instanceof Error ? reason.message : t('form.reviewFailed'))
      return undefined
    }
  }

  return {
    review,
    reviewError,
    categoryValues,
    setCategoryValues,
    clearReview,
    forgetReview,
    startReview,
  }
}
/* jscpd:ignore-end */

/** Whether every reviewed candidate can be enabled after saving. */
export function reviewAllApproved(review: ImportReviewSnapshot | undefined): boolean {
  return review?.status === 'completed'
    && review.candidates.length === review.total
    && review.candidates.every(candidate =>
      candidate.verdict === 'allow' || candidate.verdict === 'allow-with-warnings')
}

/* jscpd:ignore-start -- create and import forms reset workspace state alike over their own fields. */
/** Create a new skill under the global or workspace root. */
export function CreateTab({ t, cwd: initialCwd, workspaces, userRoot, onWorkspace, onSaved, onCancel }: FormProps) {
  const [step, setStep] = useState(0)
  const [cwd, setCwd] = useState(initialCwd)
  const [root, setRoot] = useState<'user' | 'project'>('user')
  const [lastInitialCwd, setLastInitialCwd] = useState(initialCwd)
  if (lastInitialCwd !== initialCwd) {
    setLastInitialCwd(initialCwd)
    setCwd(initialCwd)
  }
  const [prompt, setPrompt] = useState('')
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [whenToUse, setWhenToUse] = useState('')
  const [category, setCategory] = useState('')
  const [content, setContent] = useState(DEFAULT_CREATE_CONTENT)
  const [mode, setMode] = useState<'manual' | 'generate'>('manual')
  const [draftOrigin, setDraftOrigin] = useState<'manual' | 'skill-creator'>('manual')
  const [generation, setGeneration] = useState<CreateGenerationSnapshot>()
  const [generationKind, setGenerationKind] = useState<'generate' | 'refine'>('generate')
  const [lastInstruction, setLastInstruction] = useState('')
  const [generationError, setGenerationError] = useState('')
  const [refineInstruction, setRefineInstruction] = useState('')
  const [starting, setStarting] = useState(false)
  const [skipConfirm, setSkipConfirm] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [result, setResult] = useState<WriteResult>()
  const [failedAction, setFailedAction] = useState<'save' | 'skip'>('save')
  const { review, reviewError, categoryValues, setCategoryValues, clearReview, startReview } = useReviewTask(t)
  const startSequence = useRef(0)
  /* jscpd:ignore-end */
  const jobRef = useRef<string | undefined>(undefined)
  const steps = [
    t('form.step.describe'),
    t('form.step.generate'),
    t('form.step.confirm'),
    t('form.step.review'),
    t('result.title'),
  ]
  const resultStep = steps.length - 1
  const reviewStep = resultStep - 1
  const destination = root === 'user'
    ? userRoot
    : projectSkillRoot(selectedWorkspace(workspaces, cwd))
  const generationRunning = generation?.status === 'running'
  const working = busy || starting || generationRunning
  const draftReady = !working
    && name.trim() !== ''
    && name.length <= 64
    && SKILL_NAME_PATTERN.test(name)
    && description.trim() !== ''
    && content.trim() !== ''

  const applyDraft = (draft: SkillDraft): void => {
    setName(draft.name)
    setDescription(draft.description)
    setWhenToUse(draft.whenToUse ?? '')
    setCategory(draft.category)
    setContent(draft.content)
    setDraftOrigin('skill-creator')
  }

  useEffect(() => {
    if (generation?.status !== 'running') return
    let cancelled = false
    const timer = setTimeout(() => {
      void getCreateGeneration(generation.id).then((next) => {
        if (cancelled) return
        if (next.status === 'completed' && next.draft !== undefined) {
          applyDraft(next.draft)
        }
        if (next.status !== 'running') jobRef.current = undefined
        setGeneration(next)
      }).catch((reason: unknown) => {
        if (cancelled) return
        jobRef.current = undefined
        setGeneration({
          ...generation,
          status: 'failed',
          error: reason instanceof Error ? reason.message : t('form.generateFailed'),
        })
      })
    }, 600)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [generation, t])

  useEffect(() => () => {
    startSequence.current += 1
    const id = jobRef.current
    jobRef.current = undefined
    if (id !== undefined) {
      void cancelCreateGeneration(id).catch((_error: unknown) => {
        // The Host expires abandoned generations; unmounting must not block.
      })
    }
  }, [])

  const cancelRunningGeneration = (): void => {
    if (!starting && generation?.status !== 'running') return
    startSequence.current += 1
    const id = jobRef.current ?? (generation?.status === 'running' ? generation.id : undefined)
    if (id !== undefined) {
      void cancelCreateGeneration(id).catch((_error: unknown) => {
        // The Host expires abandoned generations; leaving the wizard must not block.
      })
    }
    jobRef.current = undefined
    setStarting(false)
    setGeneration(undefined)
    setGenerationError('')
  }

  const startJob = async (input: CreateGenerationInput, kind: 'generate' | 'refine', instruction: string): Promise<void> => {
    if (busy) return
    const previous = jobRef.current ?? (generation?.status === 'running' ? generation.id : undefined)
    if (previous !== undefined) {
      void cancelCreateGeneration(previous).catch((_error: unknown) => {
        // A superseded generation expires on its own.
      })
    }
    const token = ++startSequence.current
    jobRef.current = undefined
    setGeneration(undefined)
    setGenerationError('')
    setError('')
    setMode('generate')
    setStarting(true)
    setGenerationKind(kind)
    setLastInstruction(instruction)
    setStep(1)
    try {
      const next = await startCreateGeneration(input)
      if (token !== startSequence.current) {
        if (next.status === 'running') {
          void cancelCreateGeneration(next.id).catch((_error: unknown) => {
            // The superseded job is no longer observed by this wizard.
          })
        }
        return
      }
      if (next.draft !== undefined) applyDraft(next.draft)
      if (next.status === 'running') jobRef.current = next.id
      if (next.status === 'failed') setGenerationError(next.error ?? t('form.generateFailed'))
      setGeneration(next)
    } catch (reason) {
      if (token === startSequence.current) {
        setGenerationError(reason instanceof Error ? reason.message : t('form.generateFailed'))
      }
    } finally {
      if (token === startSequence.current) setStarting(false)
    }
  }

  const beginGenerate = async (): Promise<void> => {
    if (prompt.trim() === '' || working) return
    await startJob({ prompt: prompt.trim() }, 'generate', '')
  }

  const beginManual = useCallback((): void => {
    cancelRunningGeneration()
    setMode('manual')
    setDraftOrigin('manual')
    setGeneration(undefined)
    setGenerationError('')
    setStep(1)
  }, [cancelRunningGeneration])

  const startRefine = async (instruction: string): Promise<void> => {
    if (!draftReady || instruction.trim() === '') return
    const draft: SkillDraftInput = {
      name: name.trim(),
      description: description.trim(),
      ...(whenToUse.trim() === '' ? {} : { whenToUse: whenToUse.trim() }),
      content,
      category: category === '' ? 'other' : category,
    }
    await startJob({ draft, instruction: instruction.trim() }, 'refine', instruction.trim())
  }

  const retryGeneration = useCallback((): void => {
    if (generationKind === 'refine' && lastInstruction !== '') void startRefine(lastInstruction)
    else void beginGenerate()
  }, [beginGenerate, generationKind, lastInstruction, startRefine])

  const selectStep = useCallback((next: number): void => {
    if (next < step) {
      cancelRunningGeneration()
      clearReview()
      setSkipConfirm(false)
      setResult(undefined)
    }
    setStep(next)
  }, [cancelRunningGeneration, clearReview, step])

  const close = useCallback((): void => {
    cancelRunningGeneration()
    clearReview()
    onCancel()
  }, [cancelRunningGeneration, clearReview, onCancel])

  const resetForm = (): void => {
    startSequence.current += 1
    jobRef.current = undefined
    setStep(0)
    setPrompt('')
    setName('')
    setDescription('')
    setWhenToUse('')
    setCategory('')
    setContent(DEFAULT_CREATE_CONTENT)
    setMode('manual')
    setDraftOrigin('manual')
    setGeneration(undefined)
    setGenerationKind('generate')
    setLastInstruction('')
    setGenerationError('')
    setRefineInstruction('')
    setStarting(false)
    setSkipConfirm(false)
    clearReview()
    setError('')
    setFailedAction('save')
    setResult(undefined)
  }

  const createInput = () => ({
    root,
    ...(cwd === undefined ? {} : { cwd }),
    name: name.trim(),
    description: description.trim(),
    ...(whenToUse.trim() === '' ? {} : { whenToUse: whenToUse.trim() }),
    ...(category === '' ? {} : { category }),
    content,
  })

  const beginReview = async (): Promise<void> => {
    if (!draftReady) return
    setBusy(true)
    setError('')
    setSkipConfirm(false)
    try {
      setStep(reviewStep)
      const { root: _root, cwd: _cwd, ...draft } = createInput()
      await startReview(() => startCreateReview(draft))
    } finally { setBusy(false) }
  }

  useEffect(() => {
    if (step !== reviewStep || result !== undefined || review !== undefined || reviewError !== '' || busy || !draftReady) return
    void beginReview()
  }, [busy, draftReady, result, review, reviewError, reviewStep, step])

  const finish = useCallback((): void => {
    const written = result
    if (written === undefined) return
    resetForm()
    onSaved(written)
  }, [onSaved, resetForm, result])

  /* jscpd:ignore-start -- create and edit forms keep independent submit/skip actions while sharing the rendered steps. */
  const performSkip = async (): Promise<void> => {
    if (busy) return
    clearReview()
    setSkipConfirm(false)
    setBusy(true)
    setError('')
    try {
      setResult(writeResultFromImport('create', await createSkippedSkill(createInput()), undefined))
      setStep(resultStep)
    } catch (reason) {
      setFailedAction('skip')
      setError(reason instanceof Error ? reason.message : t('form.error'))
    } finally { setBusy(false) }
  }

  const requestSkip = useCallback((): void => {
    if (skipConfirm) { void performSkip(); return }
    setSkipConfirm(true)
  }, [performSkip, skipConfirm])

  const save = async (): Promise<void> => {
    if (review === undefined || review.status === 'cancelled') { await performSkip(); return }
    if (review.status === 'running' || busy) return
    const categories = Object.fromEntries(review.candidates.flatMap((candidate) => {
      const selected = categoryValues[candidate.name] ?? candidate.category
      return [[candidate.name, selected]]
    }))
    setBusy(true)
    setError('')
    try {
      setResult(writeResultFromImport('create', await importReviewedSkills(review.id, root, cwd, categories), review))
      setStep(resultStep)
    } catch (reason) {
      setFailedAction('save')
      setError(reason instanceof Error ? reason.message : t('form.error'))
    } finally { setBusy(false) }
  }

  const retryWrite = useCallback((): void => {
    if (failedAction === 'skip') void performSkip()
    else void save()
  }, [failedAction, performSkip, save])

  const submit = useCallback(async (event: SyntheticEvent): Promise<void> => {
    event.preventDefault()
    if (result !== undefined) { finish(); return }
    if (step === 0) { await beginGenerate(); return }
    if (step === 1) {
      if (draftReady) setStep(2)
      return
    }
    if (step === 2) { await beginReview(); return }
    await save()
  }, [beginGenerate, beginReview, draftReady, finish, result, save, step])

  const generationStage = starting ? 'analyzing' : generation?.stage
  const stageIndex = generationStage === 'completed' ? GENERATION_STAGES.length
    : generationStage === 'validating' ? 2
      : generationStage === 'generating' ? 1
        : 0
  const generationErrorText = generationError !== '' ? generationError : generation?.error ?? ''
  const progressVisible = starting || generationRunning
  const approved = reviewAllApproved(review)
  const onPromptChange = useCallback((event: ChangeEvent<HTMLTextAreaElement>): void => {
    setPrompt(event.target.value)
  }, [])
  const onNameChange = useCallback((event: ChangeEvent<HTMLInputElement>): void => {
    setName(event.target.value)
  }, [])
  const onDescriptionChange = useCallback((event: ChangeEvent<HTMLTextAreaElement>): void => {
    setDescription(event.target.value)
  }, [])
  const onWhenChange = useCallback((event: ChangeEvent<HTMLTextAreaElement>): void => {
    setWhenToUse(event.target.value)
  }, [])
  const onContentChange = useCallback((event: ChangeEvent<HTMLTextAreaElement>): void => {
    setContent(event.target.value)
  }, [])
  const onRefineChange = useCallback((event: ChangeEvent<HTMLTextAreaElement>): void => {
    setRefineInstruction(event.target.value)
  }, [])
  const onRefine = useCallback((): void => { void startRefine(refineInstruction) }, [refineInstruction, startRefine])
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
  if (step === 0) stepHint = t('form.step.describeHint')
  else if (step === 1) stepHint = mode === 'manual' ? t('form.step.manualHint') : t('form.step.generateHint')
  else if (step === 2) stepHint = t('form.step.locationHint')
  else if (step === reviewStep) stepHint = t('form.reviewIntro')
  /* jscpd:ignore-end */
  let primaryLabel: string
  if (step === 0) primaryLabel = t('form.useSkillCreator')
  else if (step < reviewStep) primaryLabel = t('form.next')
  else if (step === reviewStep) {
    if (review?.status === 'running') primaryLabel = t('form.reviewing')
    else if (busy) primaryLabel = t('form.creating')
    else primaryLabel = approved ? t('action.create') : t('form.createUnapproved')
  } else primaryLabel = t('result.backToList')
  const renderStepContent = (): React.ReactNode => {
    if (step === 0) return <Field label={t('form.createPrompt')} hint={t('form.createPromptHint')}>
      <textarea value={prompt} rows={6} placeholder={t('form.createPromptPlaceholder')}
        disabled={working} onChange={onPromptChange} />
    </Field>
    if (step === 1) return <>
      {progressVisible ? <div className={css.reviewProgress} role="status" aria-live="polite">
        <span className={css.reviewSpinner} aria-hidden="true" />
        <div>
          <p className={css.reviewProgressTitle}>{t('form.generating')}</p>
          <p className={css.formSectionHint}>{t('form.generatingHint')}</p>
          <ol className={css.createStages}>
            {GENERATION_STAGES.map((stage, index) => <li key={stage}
              data-state={index < stageIndex ? 'done' : index === stageIndex ? 'current' : 'future'}>
              {t(`form.stage.${stage}`)}
            </li>)}
          </ol>
        </div>
      </div> : <>
        {generationErrorText === '' ? null : <div className={css.reviewError} role="alert">
          <p>{t('form.generateFailed')}</p>
          <p className={css.reviewErrorDetail}>{generationErrorText}</p>
          <Button type="button" size="sm" variant="outline" disabled={working}
            onClick={retryGeneration}>{t('form.retryGenerate')}</Button>
        </div>}
        {generation?.status === 'completed'
          ? <ResultNotice tone="success" title={t('form.generationReady')} />
          : null}
        <div className={css.cardTags}>
          <Tag tone="info">{draftOrigin === 'skill-creator' ? t('form.generatedDraft') : t('form.manualDraft')}</Tag>
        </div>
        <Field label={t('form.name')} hint={t('form.nameHint')}>
          <input value={name} placeholder={t('form.namePlaceholder')} required pattern="[a-z0-9]+(?:-[a-z0-9]+)*"
            disabled={busy} onChange={onNameChange} />
        </Field>
        <Field label={t('form.description')} hint={t('form.descriptionHint')}>
          <textarea value={description} placeholder={t('form.descriptionPlaceholder')} required rows={3}
            disabled={busy} onChange={onDescriptionChange} />
        </Field>
        <Field label={t('form.when')} hint={t('form.whenHint')}>
          <textarea value={whenToUse} rows={3} disabled={busy} onChange={onWhenChange} />
        </Field>
        <Field label={t('form.content')} hint={t('form.contentHint')}>
          <textarea className={css.codeEditor} value={content} required rows={12}
            disabled={busy} onChange={onContentChange} />
        </Field>
        {mode === 'generate' ? <section className={css.refineSection}>
          <Field label={t('form.refineInstruction')} hint={t('form.refineHint')}>
            <textarea value={refineInstruction} rows={2} placeholder={t('form.refinePlaceholder')}
              disabled={working} onChange={onRefineChange} />
          </Field>
          <Button type="button" variant="outline" size="sm"
            disabled={working || !draftReady || refineInstruction.trim() === ''}
            onClick={onRefine}>{t('form.refine')}</Button>
        </section> : null}
      </>}
    </>
    if (step === 2) return <>
      <ImportTargetFields t={t} root={root} cwd={cwd} workspaces={workspaces} userRoot={userRoot} disabled={busy}
        onRoot={setRoot} onWorkspace={onWorkspaceChange} />
      <dl className={css.review}>
        <ReviewRow label={t('form.name')} value={name} />
        <ReviewRow label={t('form.description')} value={description} />
        <ReviewRow label={t('form.when')} value={whenToUse === '' ? t('form.notProvided') : whenToUse} />
        <ReviewRow label={t('form.draftSource')} value={draftOrigin === 'skill-creator' ? t('form.generatedDraft') : t('form.manualDraft')} />
        <ReviewRow label={t('form.destination')} value={destination} />
      </dl>
    </>
    /* jscpd:ignore-start -- create and edit forms render the same review and result rows for their own fields. */
    if (step === resultStep) {
      if (result === undefined) return null
      return <ResultStep t={t} result={result} details={<>
        <ReviewRow label={t('form.name')} value={result.outcomes[0]?.name ?? name} />
        <ReviewRow label={t('form.destination')} value={destination} />
      </>} />
    }
    return <ReviewStep t={t} review={review} reviewError={reviewError} starting={busy} busy={busy}
      skipConfirm={skipConfirm} action="save" categoryValues={categoryValues}
      onCategory={onReviewCategory}
      onRetry={onRetryReview} onSkip={requestSkip}
      details={<>
        <ReviewRow label={t('form.name')} value={name} />
        <ReviewRow label={t('form.destination')} value={destination} />
      </>} />
    /* jscpd:ignore-end */
  }

  /* jscpd:ignore-start -- create, edit, and import forms share the same shell while each owns its fields and actions. */
  return <form className={css.form} onSubmit={onSubmit}>
    <div className={css.formScroll}>
      <GuidedFormHeading t={t} title={t('form.createTitle')} intro={t('form.createIntro')}
        guideLabel={t('form.steps.create')} steps={steps} current={step} onSelect={selectStep}
        onCancel={result === undefined ? close : finish} backDisabled={busy} />
      <section className={css.formCard}>
        <h4 className={css.formSectionTitle}>{steps[step]}</h4>
        {stepHint === undefined ? null : <p className={css.formSectionHint}>{stepHint}</p>}
        {renderStepContent()}
      </section>
      {error === '' ? null : <ResultNotice tone="error" title={t('form.error')} description={error}
        action={<Button type="button" size="sm" variant="outline" disabled={busy}
          onClick={retryWrite}>{t('result.retry')}</Button>} />}
    </div>
    <div className={css.formActions}>
      {result === undefined ? <Button variant="ghost" disabled={busy} onClick={close}>{t('form.cancel')}</Button> : null}
      <span className={css.actionSpacer} />
      {step === 0
        ? <Button type="button" variant="outline" disabled={working} onClick={beginManual}>{t('form.fillManually')}</Button>
        : <Button type="button" variant="outline" disabled={busy} onClick={onPrevious}>{t('form.previous')}</Button>}
      <Button type="submit" variant="primary" disabled={working
        || (step === 0 && prompt.trim() === '')
        || (step === 1 && !draftReady)
        || (step === reviewStep && review?.status === 'running')}>
        {primaryLabel}
      </Button>
    </div>
  </form>
  /* jscpd:ignore-end */
}

/** Props for the in-place editor. */
interface EditProps {
  readonly t: Translate
  readonly cwd?: string | undefined
  readonly skill: SkillDetail
  readonly onSaved: (result: WriteResult) => void
  readonly onCancel: () => void
}

/** Edit one existing skill, preserving its disabled state on the host. */
export function EditTab({ t, cwd, skill, onSaved, onCancel }: EditProps) {
  const [step, setStep] = useState(0)
  const [description, setDescription] = useState(skill.description)
  const [whenToUse, setWhenToUse] = useState(skill.whenToUse ?? '')
  /* jscpd:ignore-start -- edit state declarations parallel create and import state declarations; each form owns its fields. */
  const [content, setContent] = useState(skill.content)
  const [skipConfirm, setSkipConfirm] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [result, setResult] = useState<WriteResult>()
  const [failedAction, setFailedAction] = useState<'save' | 'skip'>('save')
  const { review, reviewError, categoryValues, setCategoryValues, clearReview, startReview } = useReviewTask(t)
  const steps = [
    /* jscpd:ignore-end */
    t('form.step.basic'),
    t('form.step.instructions'),
    t('form.step.review'),
    t('result.title'),
  ]
  const resultStep = steps.length - 1
  const reviewStep = resultStep - 1

  const input = () => ({
    name: skill.name,
    path: skill.path,
    ...(cwd === undefined ? {} : { cwd }),
    description: description.trim(),
    ...(whenToUse.trim() === '' ? {} : { whenToUse: whenToUse.trim() }),
    content,
  })

  const beginReview = async (): Promise<void> => {
    if (busy || description.trim() === '' || content.trim() === '') return
    setBusy(true)
    setError('')
    setSkipConfirm(false)
    try {
      setStep(reviewStep)
      await startReview(() => startUpdateReview(input()))
    } finally { setBusy(false) }
  }

  useEffect(() => {
    if (step !== reviewStep || result !== undefined || review !== undefined || reviewError !== '' || busy) return
    if (description.trim() === '' || content.trim() === '') return
    void beginReview()
  }, [busy, content, description, result, review, reviewError, reviewStep, step])

  /* jscpd:ignore-start -- edit and create forms keep independent write actions while sharing the review flow. */
  const performSkip = async (): Promise<void> => {
    if (busy) return
    clearReview()
    setSkipConfirm(false)
    setBusy(true)
    setError('')
    try {
      await updateSkippedSkill(input())
      setResult(writeResultFromEdit(skill.name, false, undefined))
      setStep(resultStep)
    } catch (reason) {
      setFailedAction('skip')
      setError(reason instanceof Error ? reason.message : t('form.error'))
    } finally { setBusy(false) }
  }

  const requestSkip = useCallback((): void => {
    if (skipConfirm) { void performSkip(); return }
    setSkipConfirm(true)
  }, [performSkip, skipConfirm])

  const save = async (): Promise<void> => {
    if (review === undefined || review.status === 'cancelled') { await performSkip(); return }
    if (review.status === 'running' || busy) return
    const categories = Object.fromEntries(review.candidates.flatMap((candidate) => {
      const selected = categoryValues[candidate.name] ?? candidate.category
      return [[candidate.name, selected]]
    }))
    setBusy(true)
    setError('')
    try {
      const updated = await updateReviewedSkill(review.id, {
        name: skill.name,
        path: skill.path,
        ...(cwd === undefined ? {} : { cwd }),
      }, categories)
      setResult(writeResultFromEdit(skill.name, updated.approved, review))
      setStep(resultStep)
    } catch (reason) {
      setFailedAction('save')
      setError(reason instanceof Error ? reason.message : t('form.error'))
    } finally { setBusy(false) }
  }

  const retryWrite = useCallback((): void => {
    if (failedAction === 'skip') void performSkip()
    else void save()
  }, [failedAction, performSkip, save])

  const selectStep = useCallback((next: number): void => {
    if (next < step) {
      clearReview()
      setSkipConfirm(false)
      setResult(undefined)
    }
    setStep(next)
  }, [clearReview, step])
  /* jscpd:ignore-end */

  const close = useCallback((): void => {
    clearReview()
    onCancel()
  }, [clearReview, onCancel])
  const finish = useCallback((): void => {
    if (result !== undefined) onSaved(result)
  }, [onSaved, result])

  const submit = useCallback(async (event: SyntheticEvent): Promise<void> => {
    event.preventDefault()
    if (result !== undefined) { finish(); return }
    if (step === 0) { setStep(1); return }
    if (step === 1) { await beginReview(); return }
    await save()
  }, [beginReview, finish, result, save, step])

  /* jscpd:ignore-start -- edit and import forms share change handlers and step labels over their own fields. */
  const approved = reviewAllApproved(review)
  const onDescriptionChange = useCallback((event: ChangeEvent<HTMLTextAreaElement>): void => {
    setDescription(event.target.value)
  }, [])
  const onWhenChange = useCallback((event: ChangeEvent<HTMLTextAreaElement>): void => {
    setWhenToUse(event.target.value)
  }, [])
  const onContentChange = useCallback((event: ChangeEvent<HTMLTextAreaElement>): void => {
    setContent(event.target.value)
  }, [])
  const onReviewCategory = useCallback((name: string, category: string): void => {
    setCategoryValues(current => ({ ...current, [name]: category }))
  }, [setCategoryValues])
  const onRetryReview = useCallback((): void => { void beginReview() }, [beginReview])
  const onPrevious = useCallback((): void => { selectStep(step - 1) }, [selectStep, step])
  const onSubmit = useCallback((event: SyntheticEvent): void => { void submit(event) }, [submit])
  let stepHint: string | undefined
  if (step === 0) stepHint = t('form.step.basicHint')
  else if (step === 1) stepHint = t('form.step.instructionsHint')
  else if (step === reviewStep) stepHint = t('form.reviewIntro')
  let primaryLabel: string
  /* jscpd:ignore-end */
  if (step < reviewStep) primaryLabel = t('form.next')
  else if (step === reviewStep) {
    if (review?.status === 'running') primaryLabel = t('form.reviewing')
    else if (busy) primaryLabel = t('form.saving')
    else primaryLabel = approved ? t('form.save') : t('form.saveUnapproved')
  } else primaryLabel = t('result.backToList')
  const renderStepContent = (): React.ReactNode => {
    if (step === 0) return <>
      <Field label={t('form.name')}><input value={skill.name} readOnly /></Field>
      <Field label={t('form.description')} hint={t('form.descriptionHint')}>
        <textarea value={description} required rows={3} disabled={busy} onChange={onDescriptionChange} />
      </Field>
      <Field label={t('form.when')} hint={t('form.whenHint')}>
        <textarea value={whenToUse} rows={3} disabled={busy} onChange={onWhenChange} />
      </Field>
    </>
    if (step === 1) return <>
      <Field label={t('form.content')} hint={t('form.contentHint')}>
        <textarea className={css.codeEditor} value={content} required rows={14}
          disabled={busy} onChange={onContentChange} />
      </Field>
      <dl className={css.review}>
        <ReviewRow label={t('panel.file')} value={skill.path} />
      </dl>
    </>
    /* jscpd:ignore-start -- edit and import forms share the same result, review, and shell layout for their own fields. */
    if (step === resultStep) {
      if (result === undefined) return null
      return <ResultStep t={t} result={result} details={<>
        <ReviewRow label={t('form.name')} value={skill.name} />
        <ReviewRow label={t('panel.file')} value={skill.path} />
      </>} />
    }
    return <ReviewStep t={t} review={review} reviewError={reviewError} starting={busy} busy={busy}
      skipConfirm={skipConfirm} action="save" categoryValues={categoryValues}
      onCategory={onReviewCategory}
      onRetry={onRetryReview} onSkip={requestSkip}
      details={<>
        <ReviewRow label={t('form.name')} value={skill.name} />
        <ReviewRow label={t('panel.file')} value={skill.path} />
      </>} />
  }

  return <form className={css.form} onSubmit={onSubmit}>
    <div className={css.formScroll}>
      <GuidedFormHeading t={t} title={t('form.editTitle')} intro={t('form.editIntro')}
        guideLabel={t('form.steps.edit')} steps={steps} current={step} onSelect={selectStep}
        onCancel={result === undefined ? close : finish} backDisabled={busy} />
      <section className={css.formCard}>
        <h4 className={css.formSectionTitle}>{steps[step]}</h4>
        {stepHint === undefined ? null : <p className={css.formSectionHint}>{stepHint}</p>}
        {renderStepContent()}
      </section>
      {error === '' ? null : <ResultNotice tone="error" title={t('form.error')} description={error}
        action={<Button type="button" size="sm" variant="outline" disabled={busy}
          onClick={retryWrite}>{t('result.retry')}</Button>} />}
    </div>
    <div className={css.formActions}>
      {result === undefined ? <Button variant="ghost" disabled={busy} onClick={close}>{t('form.cancel')}</Button> : null}
      <span className={css.actionSpacer} />
      {step === 0 ? null : <Button variant="outline" disabled={busy} onClick={onPrevious}>{t('form.previous')}</Button>}
      <Button type="submit" variant="primary" disabled={busy || (step === reviewStep && review?.status === 'running')}>
        {primaryLabel}
      </Button>
    </div>
  </form>
  /* jscpd:ignore-end */
}

/** Verdict tone used by the review candidate badge. */
function verdictTone(verdict: ReviewedImportCandidate['verdict']): 'success' | 'warning' | 'danger' | 'info' {
  switch (verdict) {
    case 'allow': return 'success'
    case 'allow-with-warnings': return 'warning'
    case 'block': return 'danger'
    case 'needs-human-review': return 'info'
  }
}

/** Severity tone used by one reviewer finding. */
function severityTone(severity: ReviewedImportCandidate['findings'][number]['severity']): 'danger' | 'warning' | 'info' | 'quiet' {
  switch (severity) {
    case 'high': return 'danger'
    case 'medium': return 'warning'
    case 'low': return 'info'
    case 'info': return 'quiet'
  }
}

const REVIEW_RULE_KEYS: Readonly<Record<string, SkillExplorerKey>> = {
  aiReview: 'review.rule.aiReview',
  localCheck: 'review.rule.localCheck',
  credentialFile: 'review.rule.credentialFile',
  executablePayload: 'review.rule.executablePayload',
  macroDocument: 'review.rule.macroDocument',
  nestedArchive: 'review.rule.nestedArchive',
  downloadExecute: 'review.rule.downloadExecute',
  destructiveCommand: 'review.rule.destructiveCommand',
  dynamicExecution: 'review.rule.dynamicExecution',
  secretMaterial: 'review.rule.secretMaterial',
  svgScript: 'review.rule.svgScript',
  localFindingsLimit: 'review.rule.localFindingsLimit',
  reviewCoverage: 'review.rule.reviewCoverage',
}

function reviewFindingSource(finding: ReviewedImportCandidate['findings'][number]): 'local' | 'ai' {
  return finding.source ?? 'ai'
}

function reviewRuleSummary(finding: ReviewedImportCandidate['findings'][number], t: Translate): string {
  const source = reviewFindingSource(finding)
  const raw = finding.rule ?? (source === 'ai' ? 'aiReview' : 'localCheck')
  const key = REVIEW_RULE_KEYS[raw]
  return key === undefined ? raw : t(key)
}

/** One-line current file and check type for a running review job. */
export function ReviewActivityLine({ t, activity }: {
  readonly t: Translate
  readonly activity: ImportReviewSnapshot['activity']
}) {
  if (activity === undefined) return null
  const kind = t(activity.kind === 'local' ? 'review.activity.local' : 'review.activity.ai')
  return <p className={css.reviewActivity} data-dsh-part="review-activity" title={activity.file}>
    <span className={css.reviewActivityKind} data-kind={activity.kind}>{kind}</span>
    <code className={css.reviewActivityFile}>{activity.file}</code>
  </p>
}

/** Skill and file counts shown while a review task is running. */
export function ReviewProgressCounts({ t, review }: {
  readonly t: Translate
  readonly review: ImportReviewSnapshot
}) {
  const fileProgress = review.filesCompleted !== undefined
    && review.filesTotal !== undefined
    && review.filesTotal > 0
  return <>
    <p className={css.reviewProgressCount}>{t('form.reviewProgress')
      .replace('{completed}', String(review.completed))
      .replace('{total}', String(review.total))}</p>
    {fileProgress ? <p className={css.reviewProgressCount}>{t('form.reviewFileProgress')
      .replace('{completed}', String(review.filesCompleted))
      .replace('{total}', String(review.filesTotal))}</p> : null}
  </>
}

/** One reviewed candidate with its editable category and findings. */
export function ReviewCandidate({ t, candidate, categories, selected, disabled, onCategory }: {
  readonly t: Translate
  readonly candidate: ReviewedImportCandidate
  readonly categories: readonly string[]
  readonly selected: string
  readonly disabled: boolean
  readonly onCategory: (category: string) => void
}) {
  const visibleFiles = candidate.files.slice(0, REVIEW_FILE_ROWS)
  return <article className={css.reviewCandidate}>
    <header className={css.reviewCandidateHeader}>
      <div className={css.skillHeading}>
        <h5 className={css.reviewCandidateName}>{candidate.name}</h5>
        {candidate.description === '' ? null : <p className={css.skillDesc}>{candidate.description}</p>}
      </div>
      <Tag tone={verdictTone(candidate.verdict)}>{t(`review.verdict.${candidate.verdict}`)}</Tag>
    </header>
    {candidate.summary === '' ? null : <p className={css.reviewSummary}>{candidate.summary}</p>}
    {candidate.verdict === 'allow-with-warnings'
      ? <p className={css.reviewNotice} data-kind="warning">{t('form.reviewWarnings')}</p>
      : null}
    <label className={css.reviewCategory}>
      <span className={css.fieldLabel}>{t('form.reviewCategory')}</span>
      <select aria-label={`${t('form.reviewCategory')} ${candidate.name}`} value={selected}
        disabled={disabled} onChange={(event) => { onCategory(event.target.value) }}>
        {categories.map(category => <option key={category} value={category}>
          {categoryTitle(category, t)}
        </option>)}
      </select>
      <span className={css.categorySource}>{categorySourceLabel(candidate.categorySource, t)}</span>
    </label>
    <details className={css.reviewDisclosure}>
      <summary>{t('form.reviewFiles')} · {candidate.files.length}</summary>
      <ul className={css.reviewFileList}>{visibleFiles.map(file => <li key={file}>{file}</li>)}</ul>
      {candidate.files.length > visibleFiles.length
        ? <p className={css.fieldHint}>{t('form.reviewFilesTruncated')}</p>
        : null}
    </details>
    <details className={css.reviewDisclosure} open={candidate.findings.length > 0}>
      <summary>{t('form.reviewFindings')} · {candidate.findings.length}</summary>
      {candidate.findings.length === 0
        ? <p className={css.reviewEmpty}>{t('form.reviewNoFindings')}</p>
        : <ul className={css.reviewFindings}>{candidate.findings.map((finding, index) => {
          const source = reviewFindingSource(finding)
          return <li key={`${finding.evidence}-${index}`}>
            <div className={css.reviewFindingHead}>
              <Tag tone={severityTone(finding.severity)}>{t(`review.severity.${finding.severity}`)}</Tag>
              <Tag tone={source === 'local' ? 'neutral' : 'info'}>
                {t(source === 'local' ? 'review.source.local' : 'review.source.ai')}
              </Tag>
              <code>{finding.evidence}</code>
            </div>
            <p className={css.reviewFindingRule}>
              <span className={css.reviewFindingRuleLabel}>{t('review.ruleLabel')}</span>
              <span>{reviewRuleSummary(finding, t)}</span>
            </p>
            <p>{finding.finding}</p>
            {finding.impact === '' ? null : <p className={css.reviewFindingMeta}>{finding.impact}</p>}
            {finding.fix === '' ? null : <p className={css.reviewFindingFix}>{finding.fix}</p>}
          </li>
        })}</ul>}
    </details>
    {candidate.residualRisk === '' ? null
      : <p className={css.reviewResidual}><strong>{t('form.reviewResidualRisk')}:</strong> {candidate.residualRisk}</p>}
  </article>
}

/** Bind one candidate's name to its category editor without recreating the callback in the list parent. */
export function ReviewCandidateItem({ t, candidate, categories, selected, disabled, onCategory }: {
  readonly t: Translate
  readonly candidate: ReviewedImportCandidate
  readonly categories: readonly string[]
  readonly selected: string
  readonly disabled: boolean
  readonly onCategory: (name: string, category: string) => void
}) {
  const changeCategory = useCallback((category: string): void => {
    onCategory(candidate.name, category)
  }, [candidate.name, onCategory])
  return <ReviewCandidate t={t} candidate={candidate} categories={categories} selected={selected}
    disabled={disabled} onCategory={changeCategory} />
}

/** Shared final review step for create, edit, and import. */
export function ReviewStep({ t, review, reviewError, starting, busy, skipConfirm, action, details,
  categoryValues, onCategory, onRetry, onSkip }: {
  readonly t: Translate
  readonly review: ImportReviewSnapshot | undefined
  readonly reviewError: string
  readonly starting: boolean
  readonly busy: boolean
  readonly skipConfirm: boolean
  readonly action: 'import' | 'save'
  readonly details: React.ReactNode
  readonly categoryValues: Readonly<Record<string, string>>
  readonly onCategory: (name: string, category: string) => void
  readonly onRetry: () => void
  readonly onSkip: () => void
}) {
  const approved = reviewAllApproved(review)
  const failed = reviewError !== '' || review?.status === 'failed' || review?.status === 'cancelled'
  const warnings = review?.candidates.some(candidate => candidate.verdict === 'allow-with-warnings') ?? false
  const showSkip = review === undefined || review.status === 'running' || failed
  let completedTone: 'success' | 'warning' = 'warning'
  let completedTitle = t('review.status.rejected')
  let completedDescription = t(action === 'import' ? 'form.reviewCannotEnable' : 'form.reviewCannotEnableSave')
  if (approved) {
    completedTone = warnings ? 'warning' : 'success'
    completedTitle = t(warnings ? 'review.status.approvedWarnings' : 'review.status.approved')
    completedDescription = t(action === 'import' ? 'form.reviewApproved' : 'form.reviewApprovedSave')
  }
  return <>
    {starting && review === undefined && reviewError === '' ? <div className={css.reviewProgress} role="status" aria-live="polite">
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
    {failed ? <ResultNotice tone="error" title={t('review.status.error')}
      description={reviewError || review?.error || t('form.reviewFailed')}
      action={<Button type="button" size="sm" variant="outline" disabled={busy}
        onClick={onRetry}>{t('form.reviewRetry')}</Button>} /> : null}
    {review?.status === 'completed' ? <>
      <ResultNotice
        tone={completedTone}
        title={completedTitle}
        description={completedDescription}
        role={approved && !warnings ? 'status' : 'alert'} />
      <div className={css.reviewCandidates}>{review.candidates.map(candidate => <ReviewCandidateItem key={candidate.name}
        t={t} candidate={candidate} categories={aiCategoryChoices()}
        selected={categoryValues[candidate.name] ?? candidate.category}
        disabled={busy}
        onCategory={onCategory} />)}</div>
    </> : null}
    <dl className={css.review}>{details}</dl>
    {showSkip ? <div className={css.reviewSkip}>
      <p>{skipConfirm
        ? t(action === 'import' ? 'form.reviewSkipConfirmHint' : 'form.reviewSkipConfirmHintSave')
        : t(action === 'import' ? 'form.reviewSkipHint' : 'form.reviewSkipHintSave')}</p>
      <Button type="button" variant="outline" size="sm" disabled={busy} onClick={onSkip}>
        {skipConfirm
          ? t(action === 'import' ? 'form.reviewSkipConfirm' : 'form.reviewSkipConfirmSave')
          : t(action === 'import' ? 'form.reviewSkip' : 'form.reviewSkipSave')}
      </Button>
    </div> : null}
  </>
}

/* jscpd:ignore-start -- import starts from the same controlled workspace state as create; each form owns its fields. */
/** Import a zip or directory through Host review and confirm its final enable state. */
export function ImportTab({ t, cwd: initialCwd, workspaces, userRoot, onWorkspace, onSaved, onCancel }: ImportProps) {
  const [step, setStep] = useState(0)
  const [cwd, setCwd] = useState(initialCwd)
  const [root, setRoot] = useState<'user' | 'project'>('user')
  const [lastInitialCwd, setLastInitialCwd] = useState(initialCwd)
  if (lastInitialCwd !== initialCwd) {
    setLastInitialCwd(initialCwd)
    setCwd(initialCwd)
  }
  const [mode, setMode] = useState<'zip' | 'directory'>('zip')
  /* jscpd:ignore-end */
  const [source, setSource] = useState<{ archive: string } | { files: Record<string, string> }>()
  const [sourceLabel, setSourceLabel] = useState('')
  const [skipConfirm, setSkipConfirm] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [result, setResult] = useState<WriteResult>()
  const [failedAction, setFailedAction] = useState<'commit' | 'skip'>('commit')
  const directory = useRef<HTMLInputElement>(null)
  const { review, reviewError, categoryValues, setCategoryValues, clearReview, startReview } = useReviewTask(t)
  const steps = [
    t('form.step.source'),
    t('form.step.location'),
    t('form.step.review'),
    t('result.title'),
  ]
  const resultStep = steps.length - 1
  const reviewStep = resultStep - 1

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

  const backToSource = (): void => {
    clearReview()
    setSkipConfirm(false)
    setResult(undefined)
    setError('')
    setStep(0)
  }

  const close = useCallback((): void => {
    backToSource()
    onCancel()
  }, [backToSource, onCancel])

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

  const chooseMode = useCallback((next: 'zip' | 'directory'): void => {
    clearReview()
    setMode(next)
    setSource(undefined)
    setSourceLabel('')
    setSkipConfirm(false)
    setResult(undefined)
    setError('')
  }, [clearReview])

  const readZip = async (file: File | undefined): Promise<void> => {
    if (file === undefined) return
    setSource({ archive: bytesToBase64(new Uint8Array(await file.arrayBuffer())) })
    setSourceLabel(file.name)
    setSkipConfirm(false)
    setResult(undefined)
    setError('')
  }

  const readDirectory = async (files: FileList | null): Promise<void> => {
    if (files === null || files.length === 0) return
    const selected: Record<string, string> = {}
    for (const file of [...files]) {
      const path = file.webkitRelativePath || file.name
      selected[path] = bytesToBase64(new Uint8Array(await file.arrayBuffer()))
    }
    const first = [...files][0]
    setSource({ files: selected })
    setSourceLabel(first === undefined ? t('form.chooseDirectory') : first.webkitRelativePath.split('/')[0] ?? first.name)
    setSkipConfirm(false)
    setResult(undefined)
    setError('')
  }

  const performSkipImport = async (): Promise<void> => {
    if (source === undefined || busy) return
    clearReview()
    setSkipConfirm(false)
    setBusy(true)
    setError('')
    /* jscpd:ignore-start -- import and ClawPartner import keep separate commit actions with the same review-save structure. */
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
    /* jscpd:ignore-end */
  }

  const retryWrite = useCallback((): void => {
    if (failedAction === 'skip') void performSkipImport()
    else void commitReviewed()
  }, [commitReviewed, failedAction, performSkipImport])

  const finish = useCallback((): void => {
    const written = result
    if (written === undefined) return
    backToSource()
    onSaved(written)
  }, [backToSource, onSaved, result])

  const submit = useCallback(async (event: SyntheticEvent): Promise<void> => {
    event.preventDefault()
    if (result !== undefined) { finish(); return }
    if (step === 0) {
      if (source !== undefined) setStep(1)
      return
    }
    if (step === 1) {
      if (source === undefined) return
      setStep(2)
      await beginReview()
      return
    }
    if (review === undefined) { await performSkipImport(); return }
    await commitReviewed()
  }, [beginReview, commitReviewed, finish, performSkipImport, result, review, source, step])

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
  /* jscpd:ignore-start -- import shares handler wiring with edit and create over its own source fields. */
  const onZipChange = useCallback((event: ChangeEvent<HTMLInputElement>): void => {
    void readZip(event.target.files?.[0])
  }, [readZip])
  const onDirectoryChange = useCallback((event: ChangeEvent<HTMLInputElement>): void => {
    void readDirectory(event.target.files)
  }, [readDirectory])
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
  if (step === 0) stepHint = t('form.step.sourceHint')
  else if (step === 1) stepHint = t('form.step.locationHint')
  else if (step === reviewStep) stepHint = t('form.reviewIntro')
  let primaryLabel: string
  if (step < reviewStep) primaryLabel = t('form.next')
  else if (step === reviewStep) {
    if (review?.status === 'running') primaryLabel = t('form.reviewing')
    else if (busy) primaryLabel = review === undefined ? t('form.reviewStarting') : t('form.importing')
    else primaryLabel = approved ? t('form.import') : t('form.importUnapproved')
  } else primaryLabel = t('result.backToList')
  /* jscpd:ignore-end */
  const renderStepContent = (): React.ReactNode => {
    if (step === 0) return <>
      <SegmentedControl id="skill-import-mode" label={t('form.importSource')} value={mode} options={[
        { value: 'zip', label: t('form.mode.zip') },
        { value: 'directory', label: t('form.mode.directory') },
      ]} disabled={busy} onChange={chooseMode} />
      {mode === 'zip'
        ? <div id="skill-import-mode-zip-panel" role="tabpanel" aria-labelledby="skill-import-mode-zip">
          <Field label={t('form.chooseZip')} hint={t('form.chooseZipHint')}>
            <span className={css.filePicker}>
              <span className={css.filePickerIcon} aria-hidden="true"><IconUploadOutlineRegular size={18} /></span>
              <span className={css.filePickerText}>
                <span className={css.filePickerTitle}>{t('form.chooseZip')}</span>
                <span className={css.filePickerName} aria-live="polite">
                  {sourceLabel === '' ? t('form.noFileSelected') : sourceLabel}
                </span>
              </span>
              <input className={css.fileInput} aria-label={t('form.chooseZip')} type="file" accept=".zip,application/zip"
                disabled={busy} onChange={onZipChange} />
            </span>
          </Field>
        </div>
        : <div id="skill-import-mode-directory-panel" role="tabpanel" aria-labelledby="skill-import-mode-directory">
          <Field label={t('form.chooseDirectory')} hint={t('form.chooseDirectoryHint')}>
            <span className={css.filePicker}>
              <span className={css.filePickerIcon} aria-hidden="true"><IconUploadOutlineRegular size={18} /></span>
              <span className={css.filePickerText}>
                <span className={css.filePickerTitle}>{t('form.chooseDirectory')}</span>
                <span className={css.filePickerName} aria-live="polite">
                  {sourceLabel === '' ? t('form.noFileSelected') : sourceLabel}
                </span>
              </span>
              <input ref={directory} className={css.fileInput} aria-label={t('form.chooseDirectory')} type="file" multiple
                disabled={busy} onChange={onDirectoryChange} />
            </span>
          </Field>
        </div>}
    </>
    if (step === 1) return <>
      <ImportTargetFields t={t} root={root} cwd={cwd} workspaces={workspaces} userRoot={userRoot} disabled={busy}
        onRoot={setRoot} onWorkspace={onWorkspaceChange} />
      <dl className={css.review}>
        <ReviewRow label={t('form.importSource')} value={sourceLabel} />
        <ReviewRow label={t('form.destination')} value={root === 'user' ? userRoot : projectSkillRoot(selectedWorkspace(workspaces, cwd))} />
      </dl>
    </>
    /* jscpd:ignore-start -- import shares the same result, review, and shell layout with create and edit for its own fields. */
    if (step === resultStep) {
      if (result === undefined) return null
      return <ResultStep t={t} result={result} details={<>
        <ReviewRow label={t('form.importSource')} value={sourceLabel} />
        <ReviewRow label={t('form.destination')}
          value={root === 'user' ? userRoot : projectSkillRoot(selectedWorkspace(workspaces, cwd))} />
      </>} />
    }
    return <ReviewStep t={t} review={review} reviewError={reviewError} starting={busy} busy={busy}
      skipConfirm={skipConfirm} action="import" categoryValues={categoryValues}
      onCategory={onReviewCategory}
      onRetry={onRetryReview} onSkip={requestSkipImport}
      details={<>
        <ReviewRow label={t('form.importSource')} value={sourceLabel} />
        <ReviewRow label={t('form.destination')} value={root === 'user' ? userRoot : projectSkillRoot(selectedWorkspace(workspaces, cwd))} />
      </>} />
  }

  return <form className={css.form} onSubmit={onSubmit}>
    <div className={css.formScroll}>
      <GuidedFormHeading t={t} title={t('form.importTitle')} intro={t('form.importIntro')}
        guideLabel={t('form.steps.import')} steps={steps} current={step} onSelect={selectStep}
        onCancel={result === undefined ? close : finish} backDisabled={busy} />
      <section className={css.formCard}>
        <h4 className={css.formSectionTitle}>{steps[step]}</h4>
        {stepHint === undefined ? null : <p className={css.formSectionHint}>{stepHint}</p>}
        {renderStepContent()}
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
      <Button type="submit" variant="primary" disabled={busy
        || (step === 0 && source === undefined)
        || (step === reviewStep && review?.status === 'running')}>
        {primaryLabel}
      </Button>
    </div>
  </form>
  /* jscpd:ignore-end */
}
