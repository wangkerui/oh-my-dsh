import { describe, expect, it } from 'vitest'
import { resolveTelemetryPatch } from '@deepseek-ai/dsh-app-boot'
import { hasExplicitLePalFeedbackConfiguration, resolveLePalTelemetryDisabledEnv } from '../src/lepal-telemetry.ts'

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
    expect(resolveLePalTelemetryDisabledEnv({ LEPAL_FEEDBACK_SERVER_URL: 'http://127.0.0.1:4318/v1/logs' })).toBe('1')
  })

  it('opts into a packaged collector or a source portal when the switch is inherited unset', () => {
    expect(resolveLePalTelemetryDisabledEnv({
      LEPAL_PACKAGED_FEEDBACK_SERVER_URL: 'https://packaged.example.com/v1/logs',
    })).toBe('')
    expect(resolveLePalTelemetryDisabledEnv({ LEPAL_PORTAL_URL: 'https://portal.example.com' })).toBe('')
  })

  it('accepts the packaged portal feedback fallback as the collector opt-in', () => {
    expect(resolveLePalTelemetryDisabledEnv({
      LEPAL_PACKAGED_FEEDBACK_SERVER_URL: 'https://portal.example.com/v1/logs',
    })).toBe('')
    expect(resolveLePalTelemetryDisabledEnv({
      LEPAL_PACKAGED_FEEDBACK_SERVER_URL: 'https://portal.example.com/v1/logs',
    })).toBe('')
  })

  it('accepts an explicit runtime patch collector even without environment URLs', () => {
    expect(resolveLePalTelemetryDisabledEnv({}, true)).toBe('')
  })

  it('keeps every explicit DSH_TELEMETRY_DISABLED value authoritative', () => {
    for (const value of ['1', '0', 'false', '']) {
      expect(resolveLePalTelemetryDisabledEnv({
        DSH_TELEMETRY_DISABLED: value,
        LEPAL_PACKAGED_FEEDBACK_SERVER_URL: 'https://portal.example.com/v1/logs',
        LEPAL_PORTAL_URL: 'https://portal.example.com',
      })).toBe(value)
    }
  })
})

describe('hasExplicitLePalFeedbackConfiguration', () => {
  it('recognizes runtime lepal-services feedback overrides', () => {
    expect(hasExplicitLePalFeedbackConfiguration([
      { id: 'lepal-services', config: { feedbackServerUrl: 'https://feedback.example.com/v1/logs' } },
    ])).toBe(true)
    expect(hasExplicitLePalFeedbackConfiguration([
      { id: 'lepal-services', config: { feedbackServerUrl: { __jsExpr: 'process.env.FEEDBACK' } } },
    ])).toBe(true)
    expect(hasExplicitLePalFeedbackConfiguration([
      { insert: [{ id: 'lepal-services', config: { feedbackServerUrl: 'https://feedback.example.com/v1/logs' } }] },
    ])).toBe(true)
  })

  it('ignores index-only, blank, bundled expression, and disabled telemetry configuration', () => {
    expect(hasExplicitLePalFeedbackConfiguration([
      { id: 'lepal-services', config: {} },
      { id: 'lepal-services', config: { pluginIndexUrls: ['https://index.example.com/index.json'] } },
      { id: 'lepal-services', config: { feedbackServerUrl: '   ' } },
      {
        id: 'session-telemetry-otel',
        config: {
          mode: { __jsExpr: "process.env.LEPAL_PORTAL_URL ? 'FEEDBACK_ONLY' : 'DISABLED'" },
          exporter: { url: { __jsExpr: "process.env.LEPAL_PACKAGED_FEEDBACK_SERVER_URL ?? ''" } },
        },
      },
      { id: 'session-telemetry-otel', config: { mode: 'DISABLED', exporter: { url: 'https://feedback.example.com/v1/logs' } } },
    ])).toBe(false)
  })

  it('recognizes an explicit telemetry row override with a literal collector URL', () => {
    expect(hasExplicitLePalFeedbackConfiguration([
      { id: 'session-telemetry-otel', config: { exporter: { url: 'https://feedback.example.com/v1/logs' } } },
    ])).toBe(true)
    expect(hasExplicitLePalFeedbackConfiguration([
      { id: 'session-telemetry-otel', config: { mode: 'FEEDBACK_ONLY' } },
    ])).toBe(true)
  })
})
