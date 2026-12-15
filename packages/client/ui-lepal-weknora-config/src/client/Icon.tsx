/** Settings navigation icon for the WeKnora configuration page. */
import type { PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'

/**
 * Render the knowledge-base database glyph.
 * @param props - settings navigation icon presentation.
 * @returns an inline SVG icon.
 */
export function WeknoraConfigIcon({ size }: PropsRuntime<'settings.section.icon'>) {
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <ellipse cx="10" cy="5" rx="6" ry="2.5" stroke="currentColor" strokeWidth="1.5" />
      <path d="M4 5v10c0 1.38 2.69 2.5 6 2.5s6-1.12 6-2.5V5" stroke="currentColor" strokeWidth="1.5" />
      <path d="M4 10c0 1.38 2.69 2.5 6 2.5s6-1.12 6-2.5" stroke="currentColor" strokeWidth="1.5" />
    </svg>
  )
}
