/**
 * WeKnora configuration page: edit the built-in `weknora` row through the Host
 * route, test the connection with unsaved values, and reload the row through
 * `configEditor` on save. The API key is write-only: the page shows whether one
 * is configured and its final four characters.
 */
import { useCallback, useEffect, useId, useState } from 'react'
import type { ReactNode } from 'react'
import clsx from 'clsx'
import {
  Button,
  Checkbox,
  IconChevronRightOutlineRegular,
  Tag,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import { WeknoraConfigApiError, type ConfigApi } from './api.ts'
import {
  DEFAULT_CONFIG,
  type ConfigState,
  type ConfigValues,
  type SourceMap,
  type TestResult,
  type ToolToggles,
} from '../contract.ts'
import type { WeknoraConfigKey } from './locales.ts'
import css from './WeknoraConfig.module.css'

type T = (key: WeknoraConfigKey, params?: Record<string, unknown>) => string

/** The business face injected into the page. */
export interface WeknoraConfigPageInjected {
  /** Configuration operations bound to the Host route. */
  api: ConfigApi
}

/** Props supplied by the Settings slot outlet. */
export type WeknoraConfigPageProps =
  PropsRuntime<'settings.section'>
  & PropsLocale<'weknoraConfig'>
  & InjectFace<WeknoraConfigPageInjected>

/** Editable form draft; numbers stay as text until they are submitted. */
interface Draft {
  baseUrl: string
  tenantId: string
  knowledgeBaseIds: string
  agentId: string
  maxResults: string
  maxChunkChars: string
  requestTimeoutMs: string
  chatTimeoutMs: string
  resourceUrls: 'handle' | 'public'
  toolPrefix: string
  tools: ToolToggles
}

type SectionKey = 'scope' | 'tools'

/** Tool switches in display order with their localized labels. */
const TOOL_CHOICES: ReadonlyArray<readonly [keyof ToolToggles, WeknoraConfigKey]> = [
  ['listKnowledgeBases', 'toolsList'],
  ['search', 'toolsSearch'],
  ['readDocument', 'toolsRead'],
  ['ask', 'toolsAsk'],
]

/** Network error codes and the dictionary key that explains each one. */
const PROBE_ERROR_KEYS: Readonly<Record<string, WeknoraConfigKey>> = {
  TIMEOUT: 'probeTimeout',
  ETIMEDOUT: 'probeEtimedout',
  ECONNREFUSED: 'probeRefused',
  ECONNRESET: 'probeReset',
  EHOSTUNREACH: 'probeHostUnreachable',
  ENETUNREACH: 'probeNetUnreachable',
  ENOTFOUND: 'probeDnsNotFound',
  EAI_AGAIN: 'probeDnsAgain',
  BAD_PORT: 'probeBadPort',
}

/** Convert stored values into the form's string draft. */
function toDraft(values: ConfigValues): Draft {
  return {
    baseUrl: values.baseUrl,
    tenantId: values.tenantId,
    knowledgeBaseIds: values.knowledgeBaseIds.join(', '),
    agentId: values.agentId,
    maxResults: String(values.maxResults),
    maxChunkChars: String(values.maxChunkChars),
    requestTimeoutMs: String(values.requestTimeoutMs),
    chatTimeoutMs: String(values.chatTimeoutMs),
    resourceUrls: values.resourceUrls,
    toolPrefix: values.toolPrefix,
    tools: { ...values.tools },
  }
}

/** Convert the form draft into the complete payload the Host validates. */
function toValues(draft: Draft): ConfigValues {
  const number = (value: string, fallback: number): number => {
    const parsed = Number(value)
    return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : fallback
  }
  return {
    baseUrl: draft.baseUrl,
    tenantId: draft.tenantId,
    knowledgeBaseIds: draft.knowledgeBaseIds
      .split(',')
      .map(item => item.trim())
      .filter(item => item !== ''),
    agentId: draft.agentId,
    maxResults: number(draft.maxResults, DEFAULT_CONFIG.maxResults),
    maxChunkChars: number(draft.maxChunkChars, DEFAULT_CONFIG.maxChunkChars),
    requestTimeoutMs: number(draft.requestTimeoutMs, DEFAULT_CONFIG.requestTimeoutMs),
    chatTimeoutMs: number(draft.chatTimeoutMs, DEFAULT_CONFIG.chatTimeoutMs),
    resourceUrls: draft.resourceUrls,
    toolPrefix: draft.toolPrefix,
    tools: { ...draft.tools },
  }
}

/** Localized text for a failed configuration request. */
function errorText(error: unknown, t: T): string {
  if (error instanceof WeknoraConfigApiError) {
    switch (error.code) {
      case 'WEKNORA_CONFIG_UNSUPPORTED_TRANSPORT':
        return t('fileMode')
      case 'WEKNORA_CONFIG_NETWORK':
        return t('networkError')
      case 'WEKNORA_CONFIG_BAD_RESPONSE':
        return t('badResponse')
      case 'WEKNORA_CONFIG_ENTRY_MISSING':
        return t('notInstalled')
      case 'WEKNORA_CONFIG_EDITOR_UNAVAILABLE':
        return t('notEditable')
      case 'WEKNORA_CONFIG_INVALID':
        return t('invalidConfig', { detail: error.detail ?? '' })
      case 'WEKNORA_CONFIG_APPLY_FAILED':
        return t('applyFailed', { detail: error.detail ?? '' })
      case 'WEKNORA_CONFIG_HTTP':
        return t('requestFailed')
      default:
        return error.detail ?? t('requestFailed')
    }
  }
  return t('requestFailed')
}

/** Localized text for a failed connection probe. */
function probeErrorText(probe: TestResult, t: T): string {
  const code = probe.code ?? 'UNKNOWN'
  if (code === 'HTTP_AUTH') return t('probeAuth', { status: probe.status ?? '' })
  if (code === 'HTTP_STATUS') return t('probeHttp', { status: probe.status ?? '', detail: probe.detail ?? '' })
  if (code === 'INVALID_RESPONSE') return t('probeNoJson')
  const key = PROBE_ERROR_KEYS[code]
  if (key !== undefined) return t(key)
  return t('probeUnknown', { code, detail: probe.detail ?? '' })
}

/** Small badge naming where a field value came from. */
function SourceBadge({ source, t }: { source: string | undefined; t: T }) {
  if (source === 'env') return <Tag tone="warning">{t('envBadge')}</Tag>
  if (source === 'profile') return <Tag tone="outline">{t('savedBadge')}</Tag>
  return null
}

/** Collapsible settings card whose title row summarizes the closed state. */
function SectionCard({ title, open, onToggle, summary, children }: {
  title: string
  open: boolean
  onToggle: () => void
  summary: string
  children: ReactNode
}) {
  return (
    <section className={css.card}>
      <button type="button" className={css.cardHeader} onClick={onToggle} aria-expanded={open}>
        <IconChevronRightOutlineRegular size={14} className={clsx(css.chevron, open && css.chevronOpen)} />
        <span className={css.cardTitle}>{title}</span>
        {open ? null : <span className={css.cardSummary}>{summary}</span>}
      </button>
      {open ? <div className={css.cardBody}>{children}</div> : null}
    </section>
  )
}

/** One tool switch with a callback stable across parent renders. */
function ToolCheckbox({ field, checked, label, onToggle }: {
  field: keyof ToolToggles
  checked: boolean
  label: string
  onToggle: (field: keyof ToolToggles, value: boolean) => void
}) {
  const handleChange = useCallback((next: boolean) => { onToggle(field, next) }, [field, onToggle])
  return <Checkbox checked={checked} label={label} onChange={handleChange} />
}

/**
 * Render the WeKnora configuration page.
 * @param props - runtime share, dictionaries, and injected configuration API.
 * @returns the settings section.
 */
export function WeknoraConfigPage({ api, t }: WeknoraConfigPageProps) {
  const id = useId()
  const [state, setState] = useState<ConfigState | null>(null)
  const [draft, setDraft] = useState<Draft | null>(null)
  const [source, setSource] = useState<SourceMap>({})
  const [apiKeyInput, setApiKeyInput] = useState('')
  const [clearKey, setClearKey] = useState(false)
  const [busy, setBusy] = useState<'' | 'save' | 'test' | 'load'>('load')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [probe, setProbe] = useState<TestResult | null>(null)
  const [openSections, setOpenSections] = useState<Record<SectionKey, boolean>>({ scope: false, tools: false })

  /** Fold a Host state response into the form. */
  const adopt = useCallback((next: ConfigState) => {
    setState(next)
    setSource(next.source ?? {})
    setDraft(toDraft(next.values ?? next.defaults))
    setApiKeyInput('')
    setClearKey(false)
    setProbe(null)
  }, [])

  /** Load the current effective configuration. */
  const load = useCallback(async () => {
    setBusy('load')
    setError('')
    try {
      adopt(await api.state())
    } catch (cause) {
      setError(errorText(cause, t))
    } finally {
      setBusy('')
    }
  }, [adopt, api, t])

  useEffect(() => {
    void load()
  }, [load])

  const refresh = useCallback(() => { void load() }, [load])
  const handleClearKey = useCallback((next: boolean) => {
    setClearKey(next)
    setNotice('')
  }, [])
  const toggleScope = useCallback(() => {
    setOpenSections(current => ({ ...current, scope: !current.scope }))
  }, [])
  const toggleTools = useCallback(() => {
    setOpenSections(current => ({ ...current, tools: !current.tools }))
  }, [])
  const handleToolChange = useCallback((field: keyof ToolToggles, value: boolean) => {
    setDraft((current) => {
      /* v8 ignore next -- the tool checkbox renders only after the draft loads. */
      if (current === null) return current
      return { ...current, tools: { ...current.tools, [field]: value } }
    })
    setNotice('')
  }, [])
  const fillDefaults = useCallback(() => {
    setDraft(toDraft(DEFAULT_CONFIG))
    setApiKeyInput('')
    setClearKey(false)
    setError('')
    setNotice('')
    setProbe(null)
  }, [])
  const handleSave = useCallback(() => {
    /* v8 ignore next -- the save action renders only after the draft loads. */
    if (draft === null) return
    const key = apiKeyInput.trim()
    const options = {
      ...(key === '' ? {} : { apiKey: key }),
      ...(clearKey ? { clearApiKey: true } : {}),
    }
    setBusy('save')
    setError('')
    setNotice('')
    void (async () => {
      try {
        adopt(await api.save(toValues(draft), options))
        setNotice(t('saved'))
      } catch (cause) {
        setError(errorText(cause, t))
      } finally {
        setBusy('')
      }
    })()
  }, [adopt, api, apiKeyInput, clearKey, draft, t])
  const handleTest = useCallback(() => {
    /* v8 ignore next -- the test action renders only after the draft loads. */
    if (draft === null) return
    const key = apiKeyInput.trim()
    setBusy('test')
    setError('')
    setProbe(null)
    void (async () => {
      try {
        setProbe(await api.test(toValues(draft), key === '' ? undefined : key))
      } catch (cause) {
        setError(errorText(cause, t))
      } finally {
        setBusy('')
      }
    })()
  }, [api, apiKeyInput, draft, t])

  if (draft === null) {
    return (
      <section className={css.section} aria-labelledby={`${id}-title`}>
        <header className={css.header}>
          <div className={css.headerText}>
            <h2 id={`${id}-title`} className={css.title}>{t('title')}</h2>
            <p className={css.description}>{t('description')}</p>
          </div>
          <Button variant="ghost" size="sm" onClick={refresh} disabled={busy !== ''}>{t('refresh')}</Button>
        </header>
        {error === ''
          ? <p className={css.notice} data-tone="warning" role="status">{t('loading')}</p>
          : <p className={css.notice} data-tone="error" role="alert">{error}</p>}
      </section>
    )
  }

  /* v8 ignore next -- adopt() stores the state and its draft together, so a rendered form always has both. */
  if (state === null) return null

  const set = <K extends keyof Draft>(field: K, value: Draft[K]): void => {
    setDraft({ ...draft, [field]: value })
    setNotice('')
  }

  const sourceBadge = (field: keyof ConfigValues) => <SourceBadge source={source[field]} t={t} />
  const apiKeyBadge = <SourceBadge source={state.apiKey?.source} t={t} />
  const saveLabel = busy === 'save' ? t('saving') : t('save')
  const testLabel = busy === 'test' ? t('testing') : t('test')
  const installed = state.weknoraInstalled
  const editable = state.editable

  const enabledTools = TOOL_CHOICES.filter(([field]) => draft.tools[field]).length
  const kbIds = draft.knowledgeBaseIds.trim()
  const scopeSummary = `${kbIds === '' ? t('summaryAllBases') : kbIds} · ${t('perSearch', { count: draft.maxResults })}`
  const toolsSummary = t('toolsEnabled', { enabled: enabledTools, total: TOOL_CHOICES.length })

  return (
    <section className={css.section} aria-labelledby={`${id}-title`}>
      <header className={css.header}>
        <div className={css.headerText}>
          <h2 id={`${id}-title`} className={css.title}>{t('title')}</h2>
          <p className={css.description}>{t('description')}</p>
        </div>
        <Button variant="ghost" size="sm" onClick={refresh} disabled={busy !== ''}>{t('refresh')}</Button>
      </header>

      {!installed && <p className={css.notice} data-tone="error" role="status">{t('notInstalled')}</p>}
      {installed && !editable && <p className={css.notice} data-tone="error" role="status">{t('notEditable')}</p>}
      {error !== '' && <p className={css.notice} data-tone="error" role="alert">{error}</p>}
      {notice !== '' && <p className={css.notice} data-tone="success" role="status">{notice}</p>}
      {probe !== null && (
        <div className={css.notice} data-tone={probe.ok ? 'success' : 'error'} role={probe.ok ? 'status' : 'alert'}>
          <div className={css.probeDetails}>
            {probe.ok ? (
              <>
                <div>{t('probeOk', { status: probe.status ?? '', ms: probe.ms ?? 0 })}</div>
                {probe.count !== undefined && <div>{t('probeCount', { count: probe.count })}</div>}
                {probe.names !== undefined && probe.names.length > 0
                  && <div>{t('probeNamesLine', { names: probe.names.join(', ') })}</div>}
              </>
            ) : (
              <>
                <div>{t('probeFail')}</div>
                <div>{probeErrorText(probe, t)}</div>
              </>
            )}
          </div>
        </div>
      )}

      <div className={css.card}>
        <h3 className={css.cardTitle}>{t('sectionConnection')}</h3>
        <div className={css.field}>
          <label className={css.label} htmlFor={`${id}-base-url`}>
            {t('baseUrl')}
            {sourceBadge('baseUrl')}
          </label>
          <input
            id={`${id}-base-url`}
            className={css.input}
            type="text"
            value={draft.baseUrl}
            placeholder={t('baseUrlPlaceholder')}
            onChange={(event) => { set('baseUrl', event.target.value) }}
          />
          <p className={css.hint}>{t('baseUrlHint')}</p>
        </div>
        <div className={css.row}>
          <div className={css.field}>
            <label className={css.label} htmlFor={`${id}-api-key`}>
              {t('apiKey')}
              {state.apiKey?.present === true
                ? <Tag tone="success">{t('apiKeyConfigured', { hint: state.apiKey.hint ?? '' })}</Tag>
                : <Tag tone="neutral">{t('apiKeyMissing')}</Tag>}
              {apiKeyBadge}
            </label>
            <input
              id={`${id}-api-key`}
              className={css.input}
              type="password"
              autoComplete="off"
              value={apiKeyInput}
              placeholder={t('apiKeyPlaceholder')}
              onChange={(event) => { setApiKeyInput(event.target.value); setNotice('') }}
            />
            <p className={css.hint}>{t('apiKeyHint')}</p>
            <p className={css.hint}>{t('apiKeyStorageHint')}</p>
            <Checkbox
              checked={clearKey}
              label={t('apiKeyClear')}
              onChange={handleClearKey}
            />
          </div>
          <div className={css.field}>
            <label className={css.label} htmlFor={`${id}-tenant`}>
              {t('tenantId')}
              {sourceBadge('tenantId')}
            </label>
            <input
              id={`${id}-tenant`}
              className={css.input}
              type="text"
              value={draft.tenantId}
              onChange={(event) => { set('tenantId', event.target.value) }}
            />
            <p className={css.hint}>{t('tenantHint')}</p>
          </div>
        </div>
      </div>

      <SectionCard
        title={t('sectionScope')}
        open={openSections.scope}
        onToggle={toggleScope}
        summary={scopeSummary}
      >
        <div className={css.field}>
          <label className={css.label} htmlFor={`${id}-knowledge-bases`}>
            {t('knowledgeBaseIds')}
            {sourceBadge('knowledgeBaseIds')}
          </label>
          <input
            id={`${id}-knowledge-bases`}
            className={css.input}
            type="text"
            value={draft.knowledgeBaseIds}
            placeholder={t('knowledgeBasePlaceholder')}
            onChange={(event) => { set('knowledgeBaseIds', event.target.value) }}
          />
          <p className={css.hint}>{t('knowledgeBaseHint')}</p>
        </div>
        <div className={css.row}>
          <div className={css.field}>
            <label className={css.label} htmlFor={`${id}-agent`}>
              {t('agentId')}
              {sourceBadge('agentId')}
            </label>
            <input
              id={`${id}-agent`}
              className={css.input}
              type="text"
              value={draft.agentId}
              onChange={(event) => { set('agentId', event.target.value) }}
            />
            <p className={css.hint}>{t('agentHint')}</p>
          </div>
          <div className={css.field}>
            <label className={css.label} htmlFor={`${id}-max-results`}>{t('maxResults')}</label>
            <input
              id={`${id}-max-results`}
              className={css.input}
              type="text"
              inputMode="numeric"
              value={draft.maxResults}
              onChange={(event) => { set('maxResults', event.target.value) }}
            />
          </div>
          <div className={css.field}>
            <label className={css.label} htmlFor={`${id}-max-chunk-chars`}>{t('maxChunkChars')}</label>
            <input
              id={`${id}-max-chunk-chars`}
              className={css.input}
              type="text"
              inputMode="numeric"
              value={draft.maxChunkChars}
              onChange={(event) => { set('maxChunkChars', event.target.value) }}
            />
          </div>
        </div>
      </SectionCard>

      <SectionCard
        title={t('sectionTools')}
        open={openSections.tools}
        onToggle={toggleTools}
        summary={toolsSummary}
      >
        <div className={css.row}>
          <div className={css.field}>
            <label className={css.label} htmlFor={`${id}-tool-prefix`}>{t('toolPrefix')}</label>
            <input
              id={`${id}-tool-prefix`}
              className={css.input}
              type="text"
              value={draft.toolPrefix}
              onChange={(event) => { set('toolPrefix', event.target.value) }}
            />
          </div>
          <div className={css.field}>
            <label className={css.label} htmlFor={`${id}-resource-urls`}>{t('resourceUrls')}</label>
            <select
              id={`${id}-resource-urls`}
              className={css.select}
              value={draft.resourceUrls}
              onChange={(event) => { set('resourceUrls', event.target.value === 'public' ? 'public' : 'handle') }}
            >
              <option value="handle">{t('resourceHandle')}</option>
              <option value="public">{t('resourcePublic')}</option>
            </select>
          </div>
          <div className={css.field}>
            <label className={css.label} htmlFor={`${id}-request-timeout`}>{t('requestTimeoutMs')}</label>
            <input
              id={`${id}-request-timeout`}
              className={css.input}
              type="text"
              inputMode="numeric"
              value={draft.requestTimeoutMs}
              onChange={(event) => { set('requestTimeoutMs', event.target.value) }}
            />
          </div>
          <div className={css.field}>
            <label className={css.label} htmlFor={`${id}-chat-timeout`}>{t('chatTimeoutMs')}</label>
            <input
              id={`${id}-chat-timeout`}
              className={css.input}
              type="text"
              inputMode="numeric"
              value={draft.chatTimeoutMs}
              onChange={(event) => { set('chatTimeoutMs', event.target.value) }}
            />
          </div>
        </div>
        <div className={css.checkRow}>
          {TOOL_CHOICES.map(([field, labelKey]) => (
            <ToolCheckbox
              key={field}
              field={field}
              checked={draft.tools[field]}
              label={t(labelKey)}
              onToggle={handleToolChange}
            />
          ))}
        </div>
      </SectionCard>

      <div className={css.actions}>
        <Button variant="primary" size="sm" onClick={handleSave} disabled={busy !== '' || !installed || !editable}>
          {saveLabel}
        </Button>
        <Button variant="outline" size="sm" onClick={handleTest} disabled={busy !== ''}>{testLabel}</Button>
        <Button variant="ghost" size="sm" onClick={fillDefaults} disabled={busy !== ''}>{t('fillDefaults')}</Button>
      </div>

      {state.patchPath !== undefined && <p className={css.meta}>{t('patchPath', { path: state.patchPath })}</p>}
      {state.env.length > 0
        && <p className={css.meta}>{t('envNote', { vars: state.env.join(', ') })}</p>}
    </section>
  )
}
