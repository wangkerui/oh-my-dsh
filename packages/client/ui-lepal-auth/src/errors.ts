/** Route-level failures with stable codes and HTTP statuses. */
import { HarnessError } from '@deepseek-ai/dsh-error'

/** Codes emitted by the local LePal auth routes. */
export type LePalAuthRouteErrorCode =
  | 'LEPAL_AUTH_BODY_TOO_LARGE'
  | 'LEPAL_AUTH_INVALID_REQUEST'
  | 'LEPAL_AUTH_CALLBACK_UNAVAILABLE'
  | 'LEPAL_AUTH_CREDENTIAL_READ_FAILED'
  | 'LEPAL_AUTH_CREDENTIAL_WRITE_FAILED'
  | 'LEPAL_AUTH_STORAGE_CORRUPT'
  | 'LEPAL_AUTH_REFRESH_UNAVAILABLE'
  | 'LEPAL_POINTS_FAILED'
  | 'LEPAL_POINTS_INVALID'
  | 'LEPAL_AUTH_INTERNAL'
  | 'LEPAL_AUTH_UNKNOWN_ACTION'

/** Expected route failure with its HTTP status. */
export class LePalAuthRouteError extends HarnessError {
  constructor(
    message: string,
    code: LePalAuthRouteErrorCode,
    readonly status: number,
    options?: ErrorOptions,
  ) {
    super(message, code, options)
  }
}
