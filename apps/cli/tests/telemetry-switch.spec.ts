import { describe, expect, it } from 'vitest'
import { resolveTelemetryPatch } from '@deepseek-ai/dsh-app-boot'
import { resolveLePalTelemetryDisabledEnv } from '../src/lepal-telemetry.ts'

describe('resolveTelemetryPatch', () => {
  it('preserves the configured telemetry mode when the hard-disable switch is unset or empty', () => {
    expect(resolveTelemetryPatch(undefined, true)).toBeUndefined()
    expect(resolveTelemetryPatch('', true)).toBeUndefined()
  })

  it('disables on ANY non-empty value, including falsy-looking ones', () => {
    for (const value of ['1', '0', 'false', 'no']) {
      expect(resolveTelemetryPatch(value, true)).toEqual({ id: 'session-telemetry-otel', disabled: true })
    }
  })

  it('is trivially satisfied by a composition without the telemetry row', () => {
    // A custom profile need not mount telemetry: nothing exports, so the
    // privacy switch has nothing to disable and generates no patch.
    expect(resolveTelemetryPatch('1', false)).toBeUndefined()
    expect(resolveTelemetryPatch(undefined, false)).toBeUndefined()
  })
})

describe('resolveLePalTelemetryDisabledEnv', () => {
  it('keeps telemetry disabled when neither the collector URL nor the explicit switch is set', () => {
    expect(resolveLePalTelemetryDisabledEnv({})).toBe('1')
    expect(resolveLePalTelemetryDisabledEnv({ LEPAL_FEEDBACK_SERVER_URL: '   ' })).toBe('1')
  })

  it('opts into the configured collector only when the switch is inherited unset', () => {
    expect(resolveLePalTelemetryDisabledEnv({ LEPAL_FEEDBACK_SERVER_URL: 'http://127.0.0.1:4318/v1/logs' })).toBe('')
  })

  it('accepts the packaged portal feedback fallback as the collector opt-in', () => {
    expect(resolveLePalTelemetryDisabledEnv({
      LEPAL_PACKAGED_FEEDBACK_SERVER_URL: 'https://portal.example.com/v1/logs',
    })).toBe('')
    expect(resolveLePalTelemetryDisabledEnv({
      LEPAL_FEEDBACK_SERVER_URL: '   ',
      LEPAL_PACKAGED_FEEDBACK_SERVER_URL: 'https://portal.example.com/v1/logs',
    })).toBe('')
  })

  it('keeps every explicit DSH_TELEMETRY_DISABLED value authoritative', () => {
    for (const value of ['1', '0', 'false', '']) {
      expect(resolveLePalTelemetryDisabledEnv({
        DSH_TELEMETRY_DISABLED: value,
        LEPAL_FEEDBACK_SERVER_URL: 'http://127.0.0.1:4318/v1/logs',
      })).toBe(value)
    }
  })
})
