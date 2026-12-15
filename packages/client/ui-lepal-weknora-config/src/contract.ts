/**
 * Shared request and response schemas for the LePal WeKnora configuration page.
 *
 * The Host route validates every request body with these schemas, and the browser client
 * validates every response with the same definitions. Defaults mirror the resolved
 * defaults of `@wxg-prc-cpg/dsh-weknora` so the page can render a complete form before any
 * profile override exists.
 * @module @deepseek-ai/dsh-client-ui-lepal-weknora-config
 */
import { z } from 'zod'

/** Route prefix owned by the Host half of this package. */
export const WEKNORA_CONFIG_ROUTE = '/weknora-config'

/** Per-tool registration switches exposed by the WeKnora plugin row. */
export const toolTogglesSchema = z.object({
  listKnowledgeBases: z.boolean(),
  search: z.boolean(),
  readDocument: z.boolean(),
  ask: z.boolean(),
})

/** Fully resolved tool switches shown by the form. */
export type ToolToggles = z.infer<typeof toolTogglesSchema>

/** Complete editable values of the WeKnora plugin row, without its secret API key. */
export const configValuesSchema = z.object({
  baseUrl: z.string(),
  tenantId: z.string(),
  knowledgeBaseIds: z.array(z.string()),
  agentId: z.string(),
  maxResults: z.number().int().positive(),
  maxChunkChars: z.number().int().positive(),
  requestTimeoutMs: z.number().int().positive(),
  chatTimeoutMs: z.number().int().positive(),
  resourceUrls: z.enum(['handle', 'public']),
  toolPrefix: z.string(),
  tools: toolTogglesSchema,
})

/** Complete editable values of the WeKnora plugin row, without its secret API key. */
export type ConfigValues = z.infer<typeof configValuesSchema>

/** Which layer supplied one field: the profile patch, the environment, or the plugin defaults. */
export const sourceValueSchema = z.enum(['profile', 'env', 'default'])

/** Per-field source labels rendered beside form fields. */
export const sourceMapSchema = z.record(z.string(), sourceValueSchema)

/** Per-field source labels rendered beside form fields. */
export type SourceMap = z.infer<typeof sourceMapSchema>

/** API-key state exposed without returning the secret. */
export const apiKeyStateSchema = z.object({
  present: z.boolean(),
  source: z.enum(['profile', 'env', 'none']),
  hint: z.string().optional(),
})

/** API-key state exposed without returning the secret. */
export type ApiKeyState = z.infer<typeof apiKeyStateSchema>

/** Browser state for one WeKnora configuration row. */
export const configStateSchema = z.object({
  ok: z.literal(true),
  weknoraInstalled: z.boolean(),
  editable: z.boolean(),
  entryId: z.string(),
  pluginName: z.string(),
  patchPath: z.string().optional(),
  defaults: configValuesSchema,
  env: z.array(z.string()),
  envValues: z.record(z.string(), z.unknown()),
  values: configValuesSchema.optional(),
  source: sourceMapSchema.optional(),
  apiKey: apiKeyStateSchema.optional(),
})

/** Browser state for one WeKnora configuration row. */
export type ConfigState = z.infer<typeof configStateSchema>

/** Successful save response: the refreshed state plus the applied marker. */
export const saveResultSchema = configStateSchema.extend({
  applied: z.literal(true),
})

/** Successful save response. */
export type SaveResult = z.infer<typeof saveResultSchema>

/** Outcome of a non-mutating connection probe. */
export const testResultSchema = z.object({
  ok: z.boolean(),
  reachable: z.boolean().optional(),
  status: z.number().optional(),
  ms: z.number().optional(),
  baseUrl: z.string().optional(),
  apiKeyPresent: z.boolean().optional(),
  count: z.number().optional(),
  names: z.array(z.string()).optional(),
  code: z.string().optional(),
  detail: z.string().optional(),
})

/** Outcome of a non-mutating connection probe. */
export type TestResult = z.infer<typeof testResultSchema>

/** Save request body. Omitted fields fall back to the current effective value. */
export const saveRequestSchema = z.object({
  baseUrl: z.string().optional(),
  tenantId: z.string().optional(),
  knowledgeBaseIds: z.array(z.string()).optional(),
  agentId: z.string().optional(),
  maxResults: z.number().int().positive().optional(),
  maxChunkChars: z.number().int().positive().optional(),
  requestTimeoutMs: z.number().int().positive().optional(),
  chatTimeoutMs: z.number().int().positive().optional(),
  resourceUrls: z.enum(['handle', 'public']).optional(),
  toolPrefix: z.string().optional(),
  tools: toolTogglesSchema.partial().optional(),
  apiKey: z.string().optional(),
  clearApiKey: z.boolean().optional(),
})

/** Save request body. */
export type SaveRequest = z.infer<typeof saveRequestSchema>

/** Connection-test request body: the unsaved connection fields from the form. */
export const testRequestSchema = z.object({
  baseUrl: z.string().optional(),
  tenantId: z.string().optional(),
  apiKey: z.string().optional(),
})

/** Connection-test request body. */
export type TestRequest = z.infer<typeof testRequestSchema>

/** Error response body returned for any failed configuration request. */
export const errorResponseSchema = z.object({
  ok: z.literal(false),
  code: z.string().optional(),
  error: z.string().optional(),
})

/** Defaults of the WeKnora plugin row. */
export const DEFAULT_CONFIG: ConfigValues = {
  baseUrl: 'http://localhost:8080/api/v1',
  tenantId: '',
  knowledgeBaseIds: [],
  agentId: '',
  maxResults: 8,
  maxChunkChars: 1200,
  requestTimeoutMs: 30_000,
  chatTimeoutMs: 300_000,
  resourceUrls: 'handle',
  toolPrefix: 'weknora',
  tools: { listKnowledgeBases: true, search: true, readDocument: true, ask: true },
}
