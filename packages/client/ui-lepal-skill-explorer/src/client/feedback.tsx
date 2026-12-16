/** Shared result feedback for Skill Explorer reviews, writes, and list refreshes. */
import type { ReactNode } from 'react'
import {
  Button,
  IconCheckCircleOutlineRegular,
  IconCloseCircleFillRegular,
  IconCloseOutlineRegular,
  IconInfoOutlineRegular,
  IconWarningOutlineRegular,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { ImportResult, ImportReviewSnapshot } from './api.ts'
import type { SkillExplorerKey } from './locales.ts'
import css from './panel.module.css'

type Translate = (key: SkillExplorerKey) => string

/** Semantic tone of one result notice. */
export type ResultTone = 'success' | 'warning' | 'error' | 'info'

/** One per-skill line shown inside a result notice. */
export interface ResultItem {
  readonly id: string
  readonly label: string
  readonly detail: string
}

/** One skill's final enable state after a write. */
export type WriteOutcomeState = 'enabled' | 'disabled' | 'skipped'

/** Final state of one skill in a completed write. */
export interface WriteOutcome {
  readonly name: string
  readonly state: WriteOutcomeState
  readonly reason?: string
}

/** Result of one completed create, edit, or import operation. */
export interface WriteResult {
  readonly action: 'create' | 'edit' | 'import'
  readonly warnings: boolean
  readonly outcomes: readonly WriteOutcome[]
}

/** Localized presentation of one write result. */
export interface WriteResultView {
  readonly tone: ResultTone
  readonly title: string
  readonly description: string
  readonly items: readonly ResultItem[]
}

/** Icon and accessible role for each result tone. */
const TONES: Record<ResultTone, { readonly icon: ReactNode; readonly role: 'status' | 'alert' }> = {
  success: { icon: <IconCheckCircleOutlineRegular size={16} />, role: 'status' },
  warning: { icon: <IconWarningOutlineRegular size={16} />, role: 'alert' },
  error: { icon: <IconCloseCircleFillRegular size={16} />, role: 'alert' },
  info: { icon: <IconInfoOutlineRegular size={16} />, role: 'status' },
}

/** Shared feedback block for review outcomes, write results, and refresh failures. */
export function ResultNotice({ tone, title, description, items, action, onDismiss, dismissLabel, role }: {
  readonly tone: ResultTone
  readonly title: string
  readonly description?: string | undefined
  readonly items?: readonly ResultItem[] | undefined
  readonly action?: ReactNode
  readonly onDismiss?: (() => void) | undefined
  readonly dismissLabel?: string | undefined
  readonly role?: 'status' | 'alert' | undefined
}) {
  return <div className={css.resultNotice} data-kind={tone} role={role ?? TONES[tone].role}>
    <span className={css.resultNoticeIcon} aria-hidden="true">{TONES[tone].icon}</span>
    <div className={css.resultNoticeBody}>
      <p className={css.resultNoticeTitle}>{title}</p>
      {description === undefined || description === '' ? null : <p className={css.resultNoticeDescription}>{description}</p>}
      {items === undefined || items.length === 0 ? null : <ul className={css.resultNoticeItems}>
        {items.map(item => <li key={item.id}>
          <span className={css.resultNoticeItemName}>{item.label}</span>
          <span className={css.resultNoticeItemDetail}>{item.detail}</span>
        </li>)}
      </ul>}
    </div>
    {action === undefined ? null : <span className={css.resultNoticeAction}>{action}</span>}
    {onDismiss === undefined || dismissLabel === undefined ? null : <Button size="sm" variant="ghost"
      className={css.resultNoticeDismiss} aria-label={dismissLabel} icon={<IconCloseOutlineRegular size={14} />}
      onClick={onDismiss} />}
  </div>
}

/** Whether one reviewer verdict satisfies the enable gate. */
function approvedVerdict(verdict: string | undefined): boolean {
  return verdict === 'allow' || verdict === 'allow-with-warnings'
}

/** Localized label for one skipped-import reason. */
function reasonText(reason: string, t: Translate): string {
  switch (reason) {
    case 'exists': return t('result.reason.exists')
    case 'invalid-name': return t('result.reason.invalidName')
    case 'invalid-frontmatter': return t('result.reason.invalidFrontmatter')
    default: return reason
  }
}

/**
 * Derive final enable states from an import result and its retained review.
 * @param action - create or import action that produced the result.
 * @param result - Host import outcomes for the written skills.
 * @param review - retained review snapshot; absent when review was skipped.
 * @returns per-skill enable states for the confirmation view.
 */
export function writeResultFromImport(
  action: 'create' | 'import',
  result: ImportResult,
  review: ImportReviewSnapshot | undefined,
): WriteResult {
  const candidates = new Map((review?.candidates ?? []).map(candidate => [candidate.name, candidate]))
  const imported = new Set(result.outcomes.filter(outcome => outcome.status === 'imported').map(outcome => outcome.name))
  return {
    action,
    warnings: review?.candidates.some(candidate => imported.has(candidate.name) && candidate.verdict === 'allow-with-warnings') ?? false,
    outcomes: result.outcomes.map((outcome) => {
      if (outcome.status === 'skipped') {
        return {
          name: outcome.name,
          state: 'skipped',
          ...(outcome.reason === undefined ? {} : { reason: outcome.reason }),
        }
      }
      const candidate = candidates.get(outcome.name)
      return { name: outcome.name, state: approvedVerdict(candidate?.verdict) ? 'enabled' : 'disabled' }
    }),
  }
}

/**
 * Derive the final enable state of one edited skill from its review result.
 * @param name - edited skill name.
 * @param approved - whether the Host enabled the saved skill.
 * @param review - retained review snapshot; absent when review was skipped.
 * @returns the write result for the edit confirmation view.
 */
export function writeResultFromEdit(
  name: string,
  approved: boolean,
  review: ImportReviewSnapshot | undefined,
): WriteResult {
  return {
    action: 'edit',
    warnings: approved && (review?.candidates.some(candidate => candidate.verdict === 'allow-with-warnings') ?? false),
    outcomes: [{ name, state: approved ? 'enabled' : 'disabled' }],
  }
}

/**
 * Localize a write result into the shared result-notice fields.
 * @param t - panel translator.
 * @param result - final write result.
 * @returns tone, text, and per-skill lines for the notice.
 */
export function writeResultView(t: Translate, result: WriteResult): WriteResultView {
  const enabled = result.outcomes.filter(outcome => outcome.state === 'enabled').length
  const disabled = result.outcomes.filter(outcome => outcome.state === 'disabled').length
  const skipped = result.outcomes.filter(outcome => outcome.state === 'skipped').length
  const written = enabled + disabled
  if (result.action === 'import') {
    const details = [t('result.gate.summary')
      .replace('{enabled}', String(enabled))
      .replace('{disabled}', String(disabled))]
    if (written === 0) details.length = 0
    if (written === 0) details.push(t('result.noneImported'))
    if (disabled > 0) details.push(t('result.gate.disabled'))
    if (result.warnings) details.push(t('result.gate.withWarnings'))
    return {
      tone: written > 0 && disabled === 0 && skipped === 0 && !result.warnings ? 'success' : 'warning',
      title: t('result.imported.counts').replace('{imported}', String(written)).replace('{skipped}', String(skipped)),
      description: details.join(' · '),
      items: result.outcomes.map((outcome, index) => ({
        id: `${outcome.name}-${outcome.state}-${index}`,
        label: outcome.name,
        detail: `${t(`result.outcome.${outcome.state}`)}${outcome.reason === undefined ? '' : ` · ${reasonText(outcome.reason, t)}`}`,
      })),
    }
  }
  const outcome = result.outcomes[0]
  if (outcome?.state === 'enabled') {
    return {
      tone: result.warnings ? 'warning' : 'success',
      title: t(result.action === 'create' ? 'result.created.enabled' : 'result.saved.enabled'),
      description: result.warnings ? t('result.gate.withWarnings') : t('result.gate.enabled'),
      items: [],
    }
  }
  if (outcome?.state === 'disabled') {
    return {
      tone: 'warning',
      title: t(result.action === 'create' ? 'result.created.disabled' : 'result.saved.disabled'),
      description: t('result.gate.disabled'),
      items: [],
    }
  }
  return {
    tone: 'warning',
    title: t(result.action === 'create' ? 'result.created.skipped' : 'result.saved.skipped'),
    description: t('result.skippedHint'),
    items: [],
  }
}
