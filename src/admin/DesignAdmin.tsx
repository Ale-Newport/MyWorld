'use client'

import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { useSiteStore } from './store/site'
import { DraftBar } from './DraftBar'
import { OpeningPicker } from './website/OpeningPicker'
import { Loading, Notice, PageHeader } from './ui/kit'
import { DESIGNS, PREVIEW_COOKIE, PREVIEW_QUERY, resolveDesign, type DesignId } from '@/designs/registry'
import s from './DesignAdmin.module.css'

/* ============================================================
   DESIGN — which design the public website wears

   Every design reads the same content; choosing one changes how
   the site is composed, never what it says. The choice is a site
   setting (settings.options.design): it is part of the draft,
   published like every other setting and kept in the revision
   history, and it is the same for every visitor. Going back is
   choosing the other design and publishing again: no content,
   project or setting is touched by a switch.

   Previews never change the published site: the frames here load
   a design by its preview address (?design=<id>), and "Preview in
   this browser" sets a cookie that only this browser sends.
   ============================================================ */

const PAGES = [
  { path: '/', label: 'Home' },
  { path: '/projects', label: 'Projects' },
  { path: '/contact', label: 'Contact' },
  { path: '/blog', label: 'Blog' },
] as const

const previewUrl = (path: string, id: DesignId) => `${path}?${PREVIEW_QUERY}=${id}`

/* A link followed inside a preview frame would drop the preview address (?design=) and show the published design:
   in the interactive frame, internal links reload the frame at their page in the design being previewed. */
function keepDesign(frame: HTMLIFrameElement, design: DesignId) {
  const doc = frame.contentDocument
  if (!doc) return
  doc.addEventListener('click', (e) => {
    const a = (e.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null
    if (!a || a.target === '_blank' || e.metaKey || e.ctrlKey || e.shiftKey) return
    const url = new URL(a.href, doc.location.href)
    if (url.origin !== location.origin || url.pathname.startsWith('/admin') || url.pathname.startsWith('/world')) return
    e.preventDefault()
    e.stopPropagation()
    url.searchParams.set(PREVIEW_QUERY, design)
    frame.src = `${url.pathname}${url.search}${url.hash}`
  }, true)
}

/** A page at desktop size, scaled to fit its frame. */
function Frame({ src, title, interactive = false, design, width = 1440, height = 900 }: { src: string; title: string; interactive?: boolean; design?: DesignId; width?: number; height?: number }) {
  const box = useRef<HTMLDivElement>(null)
  const [scale, setScale] = useState(0)
  useEffect(() => {
    const el = box.current
    if (!el) return
    const fit = () => setScale(el.clientWidth / width)
    fit()
    const ro = new ResizeObserver(fit)
    ro.observe(el)
    return () => ro.disconnect()
  }, [width])
  return (
    <div ref={box} className={s.frame} style={{ aspectRatio: `${width} / ${height}` }} data-interactive={interactive || undefined}>
      {scale > 0 && (
        <iframe
          src={src}
          title={title}
          loading="lazy"
          tabIndex={interactive ? 0 : -1}
          aria-hidden={interactive ? undefined : true}
          onLoad={interactive && design ? (e) => keepDesign(e.currentTarget, design) : undefined}
          style={{ width, height, transform: `scale(${scale})` }}
        />
      )}
    </div>
  )
}

/* The preview cookie, read as an external store: the page re-renders when this page changes it. */
const cookieListeners = new Set<() => void>()
const onCookie = (fn: () => void) => { cookieListeners.add(fn); return () => { cookieListeners.delete(fn) } }

function setPreviewCookie(id: DesignId | null) {
  document.cookie = id
    ? `${PREVIEW_COOKIE}=${encodeURIComponent(id)}; Path=/; Max-Age=${60 * 60 * 24}; SameSite=Lax${location.protocol === 'https:' ? '; Secure' : ''}`
    : `${PREVIEW_COOKIE}=; Path=/; Max-Age=0; SameSite=Lax`
  cookieListeners.forEach((fn) => fn())
}

function readPreviewCookie(): DesignId | null {
  const hit = document.cookie.split('; ').find((c) => c.startsWith(`${PREVIEW_COOKIE}=`))
  return hit ? resolveDesign(decodeURIComponent(hit.slice(PREVIEW_COOKIE.length + 1))) : null
}

export function DesignAdmin({ editor }: { editor: boolean }) {
  const { status, doc, published, load, apply, live } = useSiteStore()
  const [page, setPage] = useState<string>('/')
  const [inspect, setInspect] = useState<DesignId | null>(null)
  const previewing = useSyncExternalStore(onCookie, readPreviewCookie, () => null)
  useEffect(() => { void load() }, [load])
  if (status !== 'ready' || !doc) return <main className="a-page"><Loading label="Loading the draft…" /></main>

  const chosen = resolveDesign(doc.settings.options.design)
  const onSite = resolveDesign(published?.settings.options.design)
  const shown = inspect ?? chosen
  const pending = chosen !== onSite

  return (
    <main className="a-page">
      <PageHeader
        eyebrow="Website"
        title="Design"
        description={
          live
            ? 'How the public website is composed. Every design shows the same content. Publish commits the choice to the site’s repository; the website rebuilds and every visitor sees it a minute or two later.'
            : 'How the public website is composed. Every design shows the same content. The choice is part of the draft: save, then publish, and the website rebuilds with it.'
        }
        actions={<DraftBar />}
      />
      {live && !live.canPublish && <Notice tone="warn">Publishing from here needs GITHUB_TOKEN and GITHUB_REPO on the Worker (see docs/ADMIN.md). Until they are set, choose the design in the editor on your own machine.</Notice>}
      {pending && (
        <Notice tone="info">
          The draft uses <b>{DESIGNS.find((d) => d.id === chosen)?.label}</b>; the website shows <b>{DESIGNS.find((d) => d.id === onSite)?.label}</b> until you publish.
        </Notice>
      )}

      <div style={{ marginBottom: 16 }}>
        <OpeningPicker />
      </div>
      <div className={s.cards}>
        {DESIGNS.map((d) => {
          const isChosen = chosen === d.id
          const isLive = onSite === d.id
          return (
            <section key={d.id} className={`card ${s.card}`} data-chosen={isChosen || undefined} aria-labelledby={`design-${d.id}`}>
              <Frame src={previewUrl('/', d.id)} title={`${d.label} design, home page`} />
              <div className={s.cardBody}>
                <div className={s.cardHead}>
                  <h2 id={`design-${d.id}`}>{d.label}</h2>
                  {isLive && <span className="badge" data-tone="ok">On the website</span>}
                  {isChosen && !isLive && <span className="badge" data-tone="accent">In the draft</span>}
                </div>
                <p className="a-sub">{d.summary}</p>
                <div className={s.actions}>
                  {isChosen ? (
                    <button type="button" className="btn" disabled>{isLive ? 'Active' : 'Chosen'}</button>
                  ) : (
                    <button type="button" className="btn btn-accent" onClick={() => apply((draft) => { draft.settings.options.design = d.id })}>
                      Use {d.label}
                    </button>
                  )}
                  <button type="button" className="btn" onClick={() => setInspect(d.id)} aria-pressed={shown === d.id}>Look around</button>
                  {!editor && (
                    <button
                      type="button"
                      className="btn"
                      onClick={() => {
                        setPreviewCookie(d.id)
                        window.open('/', '_blank', 'noopener')
                      }}
                    >
                      Preview in this browser
                    </button>
                  )}
                </div>
              </div>
            </section>
          )
        })}
      </div>

      {previewing && !editor && (
        <Notice tone="info">
          This browser is previewing the {DESIGNS.find((d) => d.id === previewing)?.label} design on every public page; other visitors are not affected.{' '}
          <button type="button" className="btn btn-sm" onClick={() => setPreviewCookie(null)}>Stop previewing</button>
        </Notice>
      )}

      <section className={`card stack ${s.inspector}`} aria-labelledby="design-inspect">
        <div className={s.inspectHead}>
          <h2 id="design-inspect">{DESIGNS.find((d) => d.id === shown)?.label} design</h2>
          <div className="btn-group" role="group" aria-label="Design">
            {DESIGNS.map((d) => (
              <button key={d.id} type="button" className="btn btn-sm" aria-pressed={shown === d.id} onClick={() => setInspect(d.id)}>{d.label}</button>
            ))}
          </div>
          <div className="btn-group" role="group" aria-label="Page">
            {PAGES.map((p) => (
              <button key={p.path} type="button" className="btn btn-sm" aria-pressed={page === p.path} onClick={() => setPage(p.path)}>{p.label}</button>
            ))}
          </div>
        </div>
        <p className="a-sub">A working preview of the published content in this design. Scroll and follow links inside it; nothing here changes the website.</p>
        <Frame key={`${shown}${page}`} src={previewUrl(page, shown)} title={`${DESIGNS.find((d) => d.id === shown)?.label} design, ${page}`} interactive design={shown} width={1280} height={800} />
      </section>
    </main>
  )
}
