/**
 * Wire types shared by the LePal auth Host routes and browser client.
 * @module @deepseek-ai/dsh-client-ui-lepal-auth/contract
 */
import { z } from 'zod'
import type { Volatile } from '@deepseek-ai/cordis'

/** Authenticated API prefix served by the local Host. */
export const LEPAL_AUTH_API_ROUTE = '/lepal-auth/api'

/** Anonymous loopback callback path registered by the local Host. */
export const LEPAL_AUTH_CALLBACK_PATH = '/lepal-auth/callback'

/** Public native client id registered by the LePal auth server. */
export const LEPAL_AUTH_CLIENT_ID = 'lepal-desktop'

/** Default browser-facing auth server origin for the local dev gateway. */
export const LEPAL_AUTH_DEFAULT_ISSUER = 'http://127.0.0.1:8080'

/** Default LePal feedback collection form opened from the account menu. */
export const LEPAL_AUTH_DEFAULT_FEEDBACK_URL = 'https://infocol.paas.cmbchina.com/web/collectionDown.html?colId=0ffd5926-5bb7-44f5-aa20-40f50cf6adb3'

/** Host configuration fields projected to the browser account menu. */
export interface LePalAuthSyncedConfig {
  /** HTTPS collection form opened by the feedback menu row. */
  feedbackUrl: Volatile<string | undefined>
}

/** Credential record key owned by this plugin. */
export const LEPAL_AUTH_CREDENTIAL_KEY = 'lepal-auth/account'

/** Account identity included in the local state and stored grant. */
export const authUserSchema = z.object({
  id: z.string().min(1),
  username: z.string().min(1),
  displayName: z.string().min(1),
})

/** Client-safe account identity. */
export type AuthUser = z.infer<typeof authUserSchema>

/** Lifecycle phases shown by the account dialog. */
export const authAttemptPhaseSchema = z.enum([
  'waiting-browser',
  'exchanging',
  'succeeded',
  'cancelled',
  'expired',
  'failed',
])

/** Lifecycle phase of the latest sign-in attempt. */
export type AuthAttemptPhase = z.infer<typeof authAttemptPhaseSchema>

/** One sign-in attempt without PKCE verifier or callback secret. */
export const authAttemptSchema = z.object({
  id: z.string().min(1),
  phase: authAttemptPhaseSchema,
  authorizeUrl: z.url().optional(),
  expiresAt: z.number().optional(),
  errorCode: z.string().min(1).optional(),
})

/** Client-safe sign-in attempt. */
export type AuthAttempt = z.infer<typeof authAttemptSchema>

/** State returned by `GET /lepal-auth/api/state`. */
export const authStateSchema = z.object({
  ok: z.literal(true),
  signedIn: z.boolean(),
  issuer: z.string().min(1),
  user: authUserSchema.optional(),
  attempt: authAttemptSchema.optional(),
})

/** Client-safe authentication state. */
export type AuthState = z.infer<typeof authStateSchema>

/** Points summary returned by `GET /lepal-auth/api/points`. */
export const pointsStateSchema = z.object({
  ok: z.literal(true),
  signedIn: z.boolean(),
  balance: z.number().int().nonnegative(),
  detailsUrl: z.string().min(1),
  updatedAt: z.string().nullable(),
})

/** Client-safe points summary for the sidebar account trigger. */
export type PointsState = z.infer<typeof pointsStateSchema>

/** Request body accepted by the cancel action. */
export const cancelRequestSchema = z.object({
  attemptId: z.string().min(1),
})

/** Error body returned by local Host routes. */
export const errorResponseSchema = z.object({
  ok: z.literal(false).optional(),
  code: z.string().min(1),
  error: z.string().min(1).optional(),
})

/** Token endpoint success response. */
export const tokenResponseSchema = z.object({
  access_token: z.string().min(1),
  token_type: z.literal('Bearer'),
  expires_in: z.number().positive(),
  refresh_token: z.string().min(1),
  refresh_expires_in: z.number().positive().optional(),
  scope: z.string().optional(),
})

/** Validated token endpoint response. */
export type TokenResponse = z.infer<typeof tokenResponseSchema>

/** Userinfo endpoint response. */
export const userInfoSchema = z.object({
  sub: z.string().min(1),
  username: z.string().min(1),
  displayName: z.string().min(1),
})

/** Access grant persisted through the credentials service. */
export const authGrantSchema = z.object({
  version: z.literal(1),
  issuer: z.string().min(1),
  accessToken: z.string().min(1),
  refreshToken: z.string().min(1),
  accessExpiresAt: z.number(),
  refreshExpiresAt: z.number().optional(),
  user: authUserSchema,
})

/** Persisted grant payload; never sent to the browser. */
export type AuthGrant = z.infer<typeof authGrantSchema>

/** In-process access grant handed to Host plugins through `ctx.lepalAuth`; never sent to the browser. */
export interface LePalAccessGrant {
  /** Bearer access token for LePal-backed resource servers such as LeKnora Core. */
  accessToken: string
  /** Normalized auth-server origin that issued the grant. */
  issuer: string
  /** Epoch-millisecond expiry of the access token. */
  expiresAt: number
  /** Client-safe account identity stored with the grant. */
  user: AuthUser
}

/** Reasons emitted with the `lepal-auth/changed` Host event. */
export type LePalAuthChangeReason = 'signed-in' | 'refreshed' | 'signed-out' | 'account-changed'
