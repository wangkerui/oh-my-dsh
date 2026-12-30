/** Runtime LePal client service addresses resolved from patch config, packaged defaults, and the portal origin. */
import { Context, Service } from '@deepseek-ai/cordis'
import { LePalServicesConfigSchema, resolveLePalServices } from './resolve.ts'

/** Client service addresses consumed by LePal Host plugins. */
export interface LePalServices {
  /** Browser-facing auth server origin. */
  readonly authServerUrl: string
  /** Full OTLP/HTTP logs endpoint, or undefined when feedback upload is not configured. */
  readonly feedbackServerUrl: string | undefined
  /** Optional Bearer token sent to the feedback endpoint. */
  readonly feedbackServerToken: string | undefined
  /** Ordered plugin index URLs shown in Discover. */
  readonly pluginIndexUrls: readonly string[]
}

/** Runtime overrides set by the `lepal-services` row in a profile or home `cordis.patch.yml`. */
export interface Config {
  /** Auth server origin overriding the packaged and portal-derived default. */
  authServerUrl?: string
  /** Full feedback collector URL overriding the packaged and portal-derived default. */
  feedbackServerUrl?: string
  /** Feedback Bearer token overriding the packaged default. */
  feedbackServerToken?: string
  /** Plugin index URLs overriding the packaged and portal-derived defaults. */
  pluginIndexUrls?: string[]
  /**
   * Update server origin consumed by Desktop's Electron updater and mandatory-update policy.
   * The packaged release prefix, target directory, and channel path are preserved.
   */
  updateServerUrl?: string
}

declare module '@deepseek-ai/cordis' {
  interface Context {
    /** Resolved LePal client service addresses, provided by `@deepseek-ai/dsh-lepal-services`. */
    lepalServices: LePalServices
  }
}

/** Provides {@link LePalServices} from runtime Cordis patch overrides and packaging defaults. */
export default class LePalServicesProvider extends Service implements LePalServices {
  static Config = LePalServicesConfigSchema

  /**
   * Resolve effective addresses from runtime overrides and the supplied environment.
   * @param config Runtime overrides from the `lepal-services` row.
   * @param environment Process environment, including packaged defaults.
   * @returns Resolved addresses and token for the current process.
   */
  static resolve(config: Config = {}, environment: NodeJS.ProcessEnv = process.env): LePalServices {
    return resolveLePalServices(config, environment)
  }

  /** Browser-facing auth server origin. */
  readonly authServerUrl: string
  /** Full OTLP/HTTP logs endpoint, or undefined when feedback upload is not configured. */
  readonly feedbackServerUrl: string | undefined
  /** Optional Bearer token sent to the feedback endpoint. */
  readonly feedbackServerToken: string | undefined
  /** Ordered plugin index URLs shown in Discover. */
  readonly pluginIndexUrls: readonly string[]

  /**
   * @param ctx Host context that owns this service.
   * @param config Runtime override fields from the mounted `lepal-services` row.
   */
  constructor(ctx: Context, config: Config = {}) {
    super(ctx, 'lepalServices')
    const resolved = resolveLePalServices(config)
    this.authServerUrl = resolved.authServerUrl
    this.feedbackServerUrl = resolved.feedbackServerUrl
    this.feedbackServerToken = resolved.feedbackServerToken
    this.pluginIndexUrls = resolved.pluginIndexUrls
  }
}
