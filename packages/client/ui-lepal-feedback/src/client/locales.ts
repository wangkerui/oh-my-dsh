/** Locale dictionary for the LePal feedback entry. */
export const en = {
  'entry.label': 'Feedback',
} as const

/** Translation key union. */
export type LePalFeedbackKey = keyof typeof en

/** Chinese copy, kept key-for-key with English. */
export const zh: Record<LePalFeedbackKey, string> = {
  'entry.label': '意见反馈',
}
