import { describe, expect, it } from 'vitest'
import { shouldShowStartupPage } from '../src/startup-policy.ts'

const facts = [
  { seen: false, signedIn: false, expected: { 'every-launch': true, once: true, 'signed-out': true } },
  { seen: false, signedIn: true, expected: { 'every-launch': true, once: true, 'signed-out': false } },
  { seen: true, signedIn: false, expected: { 'every-launch': true, once: false, 'signed-out': true } },
  { seen: true, signedIn: true, expected: { 'every-launch': true, once: false, 'signed-out': false } },
] as const

describe('startup page policy', () => {
  it.each(facts)('resolves seen=$seen signedIn=$signedIn', ({ seen, signedIn, expected }) => {
    expect(shouldShowStartupPage('every-launch', { seen, signedIn })).toBe(expected['every-launch'])
    expect(shouldShowStartupPage('once', { seen, signedIn })).toBe(expected.once)
    expect(shouldShowStartupPage('signed-out', { seen, signedIn })).toBe(expected['signed-out'])
  })
})
