/** Category labels, source labels, and stable ordering stay independent of storage. */
import { expect, it } from 'vitest'
import {
  AUTOMATIC_CATEGORY,
  categoryChoices,
  categorySourceLabel,
  categoryTitle,
} from '../src/client/categories.ts'
import { en, type SkillExplorerKey } from '../src/client/locales.ts'

const t = (key: SkillExplorerKey): string => en[key]

it('localizes built-in categories and preserves custom labels', () => {
  expect(AUTOMATIC_CATEGORY).toBe('__automatic__')
  expect(categoryTitle('meta', t)).toBe('Meta skills')
  expect(categoryTitle('office', t)).toBe('General office')
  expect(categoryTitle('unclassified', t)).toBe('Unclassified')
  expect(categoryTitle('客户洞察', t)).toBe('客户洞察')
})

it('labels every category source', () => {
  expect(categorySourceLabel('fixed', t)).toBe('Fixed name rule')
  expect(categorySourceLabel('explicit', t)).toBe('Set manually')
  expect(categorySourceLabel('other', t)).toBe('Outside the fixed list; mapped to Other')
  expect(categorySourceLabel('unclassified', t)).toBe('No category yet')
})

it('orders category choices with built-ins first and unclassified last', () => {
  expect(categoryChoices(['unclassified', '客户洞察', 'meta', 'office', '团队工具', '客户洞察']))
    .toEqual([
      'data', 'research', 'office', 'automation', 'content', 'development',
      'collaboration', 'other', 'meta', '团队工具', '客户洞察', 'unclassified',
    ])
})
