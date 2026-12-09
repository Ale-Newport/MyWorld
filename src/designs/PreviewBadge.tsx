'use client'

import { useSyncExternalStore } from 'react'
import { DESIGNS, PREVIEW_COOKIE, type DesignId } from './registry'

/* ============================================================
   "YOU ARE PREVIEWING A DESIGN"

   The admin's preview is a cookie on this browser only (see
   registry.ts): every public page is then served in the previewed
   design, and nothing changes for anyone else. While it is set, a
   small note in the corner says so and offers the way out, so a
   preview is never mistaken for the published site. Nothing is
   rendered for a visitor without the cookie, and nothing inside
   the admin's own preview frames.
   ============================================================ */

function previewCookie(): string | null {
  const hit = document.cookie.split('; ').find((c) => c.startsWith(`${PREVIEW_COOKIE}=`))
  return hit ? decodeURIComponent(hit.slice(PREVIEW_COOKIE.length + 1)) : null
}

const never = () => () => {}
// Read on the client only: the page is the same prerendered file for everyone, so the server says "not previewing".
const previewingNow = () => window.top === window && previewCookie() !== null

export function DesignPreviewBadge({ design }: { design: DesignId }) {
  const previewing = useSyncExternalStore(never, previewingNow, () => false)
  if (!previewing) return null
  const label = DESIGNS.find((d) => d.id === design)?.label ?? design
  return (
    <div
      role="status"
      style={{
        position: 'fixed', left: 12, bottom: 12, zIndex: 2147483000, display: 'flex', alignItems: 'center', gap: 12,
        padding: '8px 10px 8px 14px', background: '#101418', color: '#f4f5f2', font: '500 13px/1.2 var(--font-display, system-ui)',
        boxShadow: '0 0 0 1px rgba(255,255,255,.14)',
      }}
    >
      <span>Previewing the {label} design in this browser</span>
      <button
        type="button"
        onClick={() => {
          document.cookie = `${PREVIEW_COOKIE}=; Path=/; Max-Age=0; SameSite=Lax`
          window.location.reload()
        }}
        style={{ padding: '6px 10px', background: '#f4f5f2', color: '#101418', font: 'inherit', cursor: 'pointer' }}
      >
        Leave preview
      </button>
    </div>
  )
}
