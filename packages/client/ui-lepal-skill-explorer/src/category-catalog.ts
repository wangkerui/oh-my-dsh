/** Stable usage categories shared by Host classification and the browser selector. */

/** Category chosen by the `skill-` name prefix. */
export const META_CATEGORY = 'meta'

/** Category chosen by the `office` name prefix. */
export const OFFICE_CATEGORY = 'office'

/** Category used when no explicit choice or fixed rule applies. */
export const UNCLASSIFIED_CATEGORY = 'unclassified'

/** Fallback for an AI classification outside the fixed catalog. */
export const OTHER_CATEGORY = 'other'

/** One category the review model may return. */
export interface ClassificationCategory {
  readonly id: string
  /** English description supplied to the classification model. */
  readonly description: string
}

/**
 * The complete AI classification catalog. Review output outside these ids
 * becomes {@link OTHER_CATEGORY}; the model may neither invent nor rename one.
 */
export const AI_CLASSIFICATION_CATEGORIES: readonly ClassificationCategory[] = [
  { id: 'data', description: 'data analysis, spreadsheets, metrics, and visualization' },
  { id: 'research', description: 'search, retrieval, source review, and research synthesis' },
  { id: OFFICE_CATEGORY, description: 'general office documents and presentation work' },
  { id: 'automation', description: 'scheduling, repeatable workflows, and process automation' },
  { id: 'content', description: 'writing, editing, publishing, and content production' },
  { id: 'development', description: 'software development, debugging, and engineering tools' },
  { id: 'collaboration', description: 'team communication, coordination, and shared task workflows' },
  { id: OTHER_CATEGORY, description: 'none of the listed categories' },
  { id: META_CATEGORY, description: 'skill management, authoring, review, or meta workflows' },
]

/** Allowed AI category ids in display order, with everyday workflows first and meta last. */
export const AI_CLASSIFICATION_IDS: readonly string[] = AI_CLASSIFICATION_CATEGORIES.map(category => category.id)

/**
 * Whether one value is an exact member of the fixed AI catalog.
 * @param value - candidate category id.
 * @returns true for an exact catalog member.
 */
export function isAiCategory(value: string): boolean {
  return AI_CLASSIFICATION_IDS.includes(value)
}

/**
 * Normalize one model category, mapping unknown values to `other`.
 * @param value - category id returned by the review model.
 * @returns the accepted catalog id and whether the model supplied it.
 */
export function normalizeAiCategory(value: string | undefined): { readonly category: string; readonly source: 'llm' | 'other' } {
  const category = value?.trim().toLowerCase() ?? ''
  if (isAiCategory(category)) return { category, source: 'llm' }
  return { category: OTHER_CATEGORY, source: 'other' }
}
