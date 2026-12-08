/** Desktop welcome presentation: LePal identity and one entry action. */
import { useEffect, useRef, useState } from 'react'
import type { WelcomeApi } from '../welcome-api.ts'

/**
 * Render the one-time LePal welcome without credentials or network operations.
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

  async function complete(): Promise<void> {
    if (busyRef.current) return
    busyRef.current = true
    setBusy(true)
    setError('')
    try {
      await api.completeWelcome()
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
        <h1 id="welcome-heading">{m.welcomeTitle}</h1>
        <p id="welcome-description">{m.welcomeDescription}</p>
      </div>
      <p id="welcome-error" className="welcome-error" role="alert" hidden={error === ''}>{error}</p>
      <div className="actions">
        <button ref={button} id="get-started" className="primary" type="button" disabled={busy}
          aria-busy={busy} onClick={() => { void complete() }}>{m.welcomeStart}</button>
      </div>
    </main>
  </>
}
