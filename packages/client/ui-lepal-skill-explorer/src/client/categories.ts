/** Locale labels and ordering for skill usage categories. */

import type { SkillCategorySource } from './api.ts'
import type { SkillExplorerKey } from './locales.ts'
import {
  AI_CLASSIFICATION_IDS,
  META_CATEGORY,
  OFFICE_CATEGORY,
  OTHER_CATEGORY,
  UNCLASSIFIED_CATEGORY,
} from '../category-catalog.ts'

export { META_CATEGORY, OFFICE_CATEGORY, OTHER_CATEGORY, UNCLASSIFIED_CATEGORY } from '../category-catalog.ts'

type Translate = (key: SkillExplorerKey) => string

/** Selector value that asks the Host to restore automatic classification. */
export const AUTOMATIC_CATEGORY = '__automatic__'

/**
 * Display one category, localizing the built-in values.
 * @param category - category key.
 * @param t - locale lookup.
 * @returns localized label or the custom category itself.
 */
export function categoryTitle(category: string, t: Translate): string {
  switch (category) {
    case META_CATEGORY: return t('category.meta')
    case OFFICE_CATEGORY: return t('category.office')
    case 'content': return t('category.content')
    case 'data': return t('category.data')
    case 'research': return t('category.research')
    case 'development': return t('category.development')
    case 'collaboration': return t('category.collaboration')
    case 'automation': return t('category.automation')
    case OTHER_CATEGORY: return t('category.other')
    case UNCLASSIFIED_CATEGORY: return t('category.unclassified')
    default: return category
  }
}

/**
 * Display where the current category came from.
 * @param source - category provenance.
 * @param t - locale lookup.
 * @returns localized provenance label.
 */
export function categorySourceLabel(source: SkillCategorySource, t: Translate): string {
  switch (source) {
    case 'fixed': return t('category.source.fixed')
    case 'explicit': return t('category.source.explicit')
    case 'llm': return t('category.source.llm')
    case 'other': return t('category.source.other')
    case 'unclassified': return t('category.source.unclassified')
  }
}

/**
 * Stable category choices: built-ins first, custom labels in the middle, unclassified last.
 * @param values - category values observed in the current view.
 * @returns ordered selector values.
 */
export function categoryChoices(values: readonly string[]): readonly string[] {
  const custom = [...new Set(values)]
    .filter(value => !AI_CLASSIFICATION_IDS.includes(value) && value !== UNCLASSIFIED_CATEGORY)
    .sort((left, right) => left.localeCompare(right))
  return [...AI_CLASSIFICATION_IDS, ...custom, UNCLASSIFIED_CATEGORY]
}

/**
 * Fixed choices offered when confirming AI classification for an import.
 * @returns catalog ids in selector order.
 */
export function aiCategoryChoices(): readonly string[] {
  return AI_CLASSIFICATION_IDS
}
