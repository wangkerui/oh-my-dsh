/** Desktop startup presentation: LePal identity and one workspace entry action. */
import { useEffect, useRef, useState } from 'react'
import type { WelcomeApi } from '../welcome-api.ts'

/** Render locale-owned `**` emphasis without allowing markup in the isolated page. */
function renderEmphasis(copy: string) {
  return copy.split('**').map((text, index) => {
    const key = `${index}:${text}`
    return index % 2 === 0 ? <span key={key}>{text}</span> : <strong key={key}>{text}</strong>
  })
}

/**
 * Render the per-launch LePal brand page without credentials or network operations.
 * @param props.api - Isolated preload API; no user data reaches the renderer.
 * @returns The brand page with fixed bottom actions.
 */
export function Welcome({ api }: { api: WelcomeApi }) {
  const { messages: m } = api
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const busyRef = useRef(false)
  const mounted = useRef(true)
  const button = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    mounted.current = true
    document.documentElement.lang = api.id
    document.title = m.welcomeTitle
    button.current?.focus()
    return () => { mounted.current = false }
  }, [api, m.welcomeTitle])

  async function enter(): Promise<void> {
    if (busyRef.current) return
    busyRef.current = true
    setBusy(true)
    setError('')
    try {
      await api.enterWorkspace()
    } catch {
      if (mounted.current) setError(m.welcomeStartFailed)
    } finally {
      busyRef.current = false
      if (mounted.current) setBusy(false)
    }
  }

  return <>
    <div className="titlebar" aria-hidden="true" />
    <main className="welcome">
      <img className="brand" src="assets/welcome-brand.svg" alt={m.welcomeBrand} width="472" height="40" />
      <div className="tagline">
        <h1 id="welcome-heading">
          <strong className="brand-name">{m.welcomeBrand}</strong>
          <span className="phonetic" aria-hidden="true"> {m.welcomePronunciation}</span>
          <span className="apposition">, {renderEmphasis(m.welcomeLeasingPal)}</span>
        </h1>
        <p id="welcome-vision">{m.welcomeVision}</p>
      </div>
      <p id="welcome-error" className="welcome-error" role="alert" hidden={error === ''}>{error}</p>
      <div className="actions">
        <button ref={button} id="get-started" className="primary" type="button" disabled={busy}
          aria-busy={busy} onClick={() => { void enter() }}>{m.welcomeStart}</button>
      </div>
    </main>
  </>
}
