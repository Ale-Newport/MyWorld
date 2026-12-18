'use client'

import { useEffect, useState } from 'react'
import { Analytics } from './Analytics'
import { consent, saveChoices, type Choices } from './consent'
import { resetConsent } from './track'
import s from './Privacy.module.css'

const none = { preferences: false, analytics: false }

export function Privacy({ analytics, email }: { analytics: boolean; email?: string }) {
  const [choice, setChoice] = useState<Choices | null>()
  const [editing, edit] = useState(false)
  const [draft, change] = useState(none)
  const [blocked, warn] = useState(false)
  useEffect(() => {
    function refresh() {
      const next = consent()
      if (!next?.analytics) resetConsent()
      setChoice(next)
    }
    refresh()
    const channel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('an-consent') : null
    if (channel) channel.onmessage = refresh
    window.addEventListener('focus', refresh)
    window.addEventListener('pageshow', refresh)
    return () => {
      channel?.close()
      window.removeEventListener('focus', refresh)
      window.removeEventListener('pageshow', refresh)
    }
  }, [])
  function decide(next: Choices) {
    const saved = saveChoices(next)
    if (!saved?.analytics) resetConsent()
    warn(!saved)
    setChoice(saved ?? none)
    edit(false)
    if (typeof BroadcastChannel !== 'undefined') {
      const channel = new BroadcastChannel('an-consent')
      channel.postMessage('refresh')
      channel.close()
    }
  }
  if (choice === undefined) return null
  return <>
    {choice?.analytics && analytics && <Analytics />}
    {choice && !editing ?
      <button className={s.reopen} type="button" onClick={() => { change(choice); edit(true) }} aria-label="Cookie settings" data-cursor="link">Cookies</button>
      : <aside className={s.sheet} aria-label="Cookie settings" data-lenis-prevent="" onKeyDown={e => {
        e.stopPropagation()
        if (e.key === 'Escape') { if (editing) edit(false); else decide(none) }
      }}>
        <header>
          <h2>Cookies & privacy</h2>
          <button type="button" onClick={() => { change(choice ?? none); edit(!editing) }}>{editing ? 'Back' : 'Settings'}</button>
        </header>
        <p>This site uses a cookie to remember your choice for 180 days. With your permission it can save preferences on this device{analytics ? ' and measure visits to the portfolio' : ''}. You can change your mind at any time.</p>
        {editing && <div className={s.details}>
          {blocked && <p>Cookies are blocked. Optional features stay off.</p>}
          <label><input type="checkbox" checked={draft.preferences} onChange={e => change({ ...draft, preferences: e.target.checked })} />Remember preferences</label>
          <p>Local storage keeps your theme, previous terminal visit, island progress, places and scores until you clear them or turn this off.</p>
          {analytics && <>
            <label><input type="checkbox" checked={draft.analytics} onChange={e => change({ ...draft, analytics: e.target.checked })} />Audience statistics</label>
            <p>Alejandro Newport records pages, interactions, referring domain and device type to see how the portfolio is used. The server uses your IP and browser to count visits with a daily pseudonym. The event records retain that pseudonym. Do Not Track and Global Privacy Control take priority.</p>
          </>}
          <p>The essential cookie an_consent stores your choices. Session storage returns you to your place after leaving the island. Hosting uses Cloudflare. {email && <a href={email}>Contact Alejandro about your data</a>}</p>
          <button className={s.save} type="button" onClick={() => decide(draft)}>Save choices</button>
        </div>}
        <div className={s.actions}>
          <button type="button" onClick={() => decide(none)}>Reject all</button>
          <button type="button" onClick={() => decide({ preferences: true, analytics })}>Accept all</button>
        </div>
      </aside>}
  </>
}
