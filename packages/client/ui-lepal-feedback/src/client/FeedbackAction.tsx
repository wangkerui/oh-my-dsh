/** Sidebar-foot feedback entry; opens the LePal collection form directly. */
import type { LePalFeedbackKey } from './locales.ts'
import css from './FeedbackAction.module.css'

/** Presentation props for the footer action. */
export interface FeedbackActionProps {
  readonly wide: boolean
  readonly open: () => void
  readonly t: (key: LePalFeedbackKey) => string
}

/** @param props - sidebar width, localized label, and external-open callback. @returns the feedback footer action. */
export function FeedbackAction({ wide, open, t }: FeedbackActionProps) {
  return <div className={css.layer} data-lepal-feedback="">
    <button type="button" className={wide ? css.action : `${css.action} ${css.compact}`}
      aria-label={t('entry.label')} title={t('entry.label')} onClick={open}>
      <svg viewBox="0 0 16 16" width="18" height="18" fill="none" stroke="currentColor"
        strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M3 3.5h10v7H7l-3 2.5v-2.5H3z" />
        <path d="M5.5 6h5M5.5 8h3" />
      </svg>
      {wide ? <span className={css.label}>{t('entry.label')}</span> : null}
    </button>
  </div>
}
