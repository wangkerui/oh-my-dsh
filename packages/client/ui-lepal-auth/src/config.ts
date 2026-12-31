/** Validation schema for the LePal account Host plugin configuration. */
import z from '@deepseek-ai/schemastery'
import { LEPAL_AUTH_DEFAULT_FEEDBACK_URL, LEPAL_AUTH_DEFAULT_ISSUER } from './contract.ts'

/** Validated Host configuration fields; `feedbackUrl` is the volatile field synced to the browser menu. */
export const LePalAuthConfigSchema = z.object({
  issuer: z.string().default(LEPAL_AUTH_DEFAULT_ISSUER),
  requestTimeoutMs: z.number().min(1).max(120_000).default(15_000),
  attemptTimeoutMs: z.number().min(1).max(3_600_000).default(600_000),
  revokeTimeoutMs: z.number().min(1).max(60_000).default(3_000),
  feedbackUrl: z.string().pattern(/^https:\/\//u).default(LEPAL_AUTH_DEFAULT_FEEDBACK_URL).volatile(),
})
