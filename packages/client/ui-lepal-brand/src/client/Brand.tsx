import type { HeroBrandMarkOwnerProps } from '@deepseek-ai/dsh-client-ui-conversation/client'
import type { SidebarBrandMarkOwnerProps } from '@deepseek-ai/dsh-client-ui-sidebar/client'

/** Product name shown beside the sidebar mark and in the welcome copy. */
export const BRAND_NAME = 'LePal'

/** Geometry supplied by the sidebar and Conversation hero brand slots. */
type MarkProps = SidebarBrandMarkOwnerProps & Pick<HeroBrandMarkOwnerProps, 'className'>

/**
 * Render the LePal mark for either brand slot.
 * @param props - Host-supplied size and layout class.
 * @returns The decorative LePal SVG mark.
 */
export function LePalBrandMark({ size, className }: MarkProps) {
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      aria-hidden="true"
    >
      <rect x="1" y="1" width="30" height="30" rx="7" fill="#1D4ED8" />
      <path d="M16 7 L24 16 L16 25 L8 16 Z" fill="#FFFFFF" opacity="0.95" />
      <path d="M16 11.5 L20.5 16 L16 20.5 L11.5 16 Z" fill="#1D4ED8" />
    </svg>
  )
}

/**
 * Render the sidebar wordmark.
 * @returns The LePal product name.
 */
export function LePalBrandName() {
  return <span>{BRAND_NAME}</span>
}

/**
 * Render the home-hero mark.
 * @param props - Host-supplied size and layout class.
 * @returns The LePal mark at the hero's geometry.
 */
export function LePalHeroMark({ size, className }: HeroBrandMarkOwnerProps) {
  return <LePalBrandMark size={size} className={className} />
}
