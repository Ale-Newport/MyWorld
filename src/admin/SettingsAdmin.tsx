'use client'

import { useEffect } from 'react'
import { useSiteStore } from './store/site'
import { DraftBar } from './DraftBar'
import { Loading, Notice, PageHeader } from './ui/kit'
import { ColorInput, Field, MediaInput, SelectInput, StringList, TextInput, Toggle } from './fields'
import { TokenCard } from './TokenStatus'
import { LegacyData } from './LegacyData'
import { TYPEFACES, TYPEFACE_INFO, resolveTypeface } from '@/styles/typefaces'
import { DEFAULT_ACCENT, accentPalette, isHex } from '@/styles/accent'

/* ============================================================
   SETTINGS — each one is read by the public site:
   title, description, keywords and the share image become the
   pages' metadata; the theme colour paints the browser chrome;
   the favicon is the tab icon; the site URL makes canonical and
   social links absolute (and the sitemap). The world entrance
   switch and label drive the portal at the foot of the homepage
   and the index's link; leaf growth sets how much push the leaves
   need; analytics switches first-party collection on or off at
   the server, not just in the page.
   ============================================================ */
export function SettingsAdmin() {
  const { status, doc, load, apply, live } = useSiteStore()
  useEffect(() => { void load() }, [load])
  if (status !== 'ready' || !doc) return <main className="a-page"><Loading label="Loading the draft…" /></main>
  const s = doc.settings
  const world = s.navigation.findIndex((n) => n.id === 'world')
  const extra = s.navigation.map((n, i) => ({ n, i })).filter(({ n }) => n.id !== 'world')
  const host = (() => { try { return new URL(s.siteUrl).host } catch { return s.siteUrl } })()

  return (
    <main className="a-page">
      <PageHeader
        eyebrow="Site"
        title="Settings"
        description={live ? 'Site-wide essentials. Publish commits them to the site’s repository; the website rebuilds and shows them a minute or two later.' : 'Site-wide essentials. Part of the same draft as every other edit: save, then publish to apply them.'}
        actions={<DraftBar />}
      />
      {live && !live.canPublish && <Notice tone="warn">Publishing from here needs GITHUB_TOKEN and GITHUB_REPO on the Worker (see docs/ADMIN.md). Until they are set, change settings in the editor on your own machine.</Notice>}
      {live && <TokenCard />}
      <div className="a-split">
        <div className="stack">
          <section className="card stack">
            <h2>Identity</h2>
            <TextInput path="settings.title" label="Site title" maxLength={400} hint="The homepage's title; other pages use “Page — Name”." />
            <TextInput path="settings.description" label="Description" multiline rows={3} maxLength={320} />
            <StringList path="settings.keywords" label="Keywords" addLabel="Add keyword" />
            <TextInput path="settings.siteUrl" label="Site URL" hint="Canonical and social links are made absolute with it; the sitemap lists pages under it." validate={(v) => { try { const u = new URL(v); return u.protocol === 'https:' || u.hostname === 'localhost' ? null : 'Use https://' } catch { return 'A full URL, e.g. https://example.com' } }} />
          </section>
          <section className="card stack">
            <h2>Appearance</h2>
            <ColorInput path="settings.themeColor" label="Browser theme colour" optional={false} />
            <SelectInput path="settings.options.typeface" fallback="grotesk" label="Typeface" options={TYPEFACES.map((t) => ({ value: t, label: TYPEFACE_INFO[t].label }))} hint={TYPEFACE_INFO[resolveTypeface(s.options.typeface)].note} />
            <p className="a-sub" style={{ fontSize: 12.5 }}>The typeface is shared by every design. Which design the website wears is chosen on the <a href="/admin/design">Design</a> page.</p>
          </section>
          <section className="card stack">
            <h2>Navigation</h2>
            {world >= 0 && <TextInput path={`settings.navigation.${world}.label`} label="World entrance label" hint="The words on the way into the world at the foot of the homepage. The address is fixed: the leaf transition leads there." />}
            <p className="a-sub" style={{ fontSize: 12.5 }}>The menu lists the site&apos;s pages — Home, Projects, World, Blog and Contact — and nothing else. Contact links are edited with the profile.</p>
            {extra.length > 0 && (
              <div className="stack" style={{ gap: 8 }}>
                <span className="a-sub" style={{ fontSize: 12 }}>Links kept from the old index (no longer shown anywhere)</span>
                {extra.map(({ n, i }) => (
                  <div key={n.id} className="row" style={{ alignItems: 'center' }}>
                    <span className="a-mono" style={{ flex: 1, fontSize: 12.5 }}>{n.label} — {n.href}</span>
                    <button type="button" className="btn btn-sm btn-icon" aria-label="Remove link" onClick={() => apply((d) => { d.settings.navigation.splice(i, 1) })}>✕</button>
                  </div>
                ))}
              </div>
            )}
          </section>
          <section className="card stack">
            <h2>Behaviour</h2>
            <Toggle path="settings.options.worldEntrance" label="World entrance at the foot of the homepage" hint="Off: no portal to charge and no world link in the index. /world still answers for anyone with the address." />
            <SelectInput path="settings.options.leafCharge" label="Leaf growth" options={[{ value: 'gentle', label: 'Gentle — a longer push' }, { value: 'standard', label: 'Standard' }, { value: 'brisk', label: 'Brisk — a shorter push' }]} hint="How much scrolling the leaves need to close. The cover always completes before the world loads." />
            <SelectInput path="settings.options.leafParting" label="Leaf parting" options={[{ value: 'slow', label: 'Slow — a longer reveal' }, { value: 'standard', label: 'Standard' }, { value: 'quick', label: 'Quick — a shorter reveal' }]} hint="How long the leaves take to open over the world once it is ready." />
            <Toggle path="settings.options.analytics" label="First-party audience statistics" hint="Cookieless, no third parties, honours Do Not Track and Global Privacy Control. Off: the collector refuses every event." />
          </section>
        </div>
        <aside className="stack" style={{ position: 'sticky', top: 16 }}>
          <section className="card stack">
            <p className="a-label">Search result</p>
            <div>
              <p className="a-mono" style={{ color: 'var(--a-muted)' }}>{host}</p>
              <p style={{ color: '#1a0dab', fontSize: 18, lineHeight: 1.3 }}>{s.title || 'Untitled'}</p>
              <p style={{ fontSize: 13, color: 'var(--a-ink-2)' }}>{s.description.length > 160 ? `${s.description.slice(0, 157)}…` : s.description}</p>
            </div>
          </section>
          <section className="card stack">
            <p className="a-label">Shared link</p>
            <div style={{ border: '1px solid var(--a-line)', borderRadius: 10, overflow: 'hidden', background: '#fff' }}>
              {s.ogImage ? <img src={s.ogImage} alt="" style={{ width: '100%', aspectRatio: '1200 / 630', objectFit: 'cover', display: 'block' }} /> : <div style={{ aspectRatio: '1200 / 630', display: 'grid', placeItems: 'center', background: s.themeColor, color: 'var(--a-muted)', fontSize: 12 }}>No share image</div>}
              <div style={{ padding: '10px 12px' }}>
                <p className="a-mono" style={{ color: 'var(--a-muted)', fontSize: 11 }}>{host.toUpperCase()}</p>
                <p style={{ fontWeight: 600 }}>{s.title}</p>
              </div>
            </div>
          </section>
          <Field label="Theme colour"><div style={{ height: 36, borderRadius: 8, background: s.themeColor, border: '1px solid var(--a-line)' }} /></Field>
        </aside>
      </div>
      <LegacyData />
    </main>
  )
}

/* The editor's part of the settings: the site's accent colour, and the images, which need the media library that exists
   only on this machine. Everything else about the site's settings is edited on the deployed admin (and published from
   there as a commit). */
export function SiteImagesAdmin() {
  const { status, doc, load, apply } = useSiteStore()
  useEffect(() => { void load() }, [load])
  if (status !== 'ready' || !doc) return <main className="a-page"><Loading label="Loading the draft…" /></main>
  const accent = (doc.settings as { accent?: string }).accent
  const shades = accentPalette(isHex(accent) ? accent : DEFAULT_ACCENT)
  return (
    <main className="a-page">
      <PageHeader
        eyebrow="Site"
        title="Site look"
        description="The accent colour of the whole site, the favicon and the share image. The site's other settings (title, typeface, options) are edited on the website's own admin."
        actions={<DraftBar />}
      />
      <section className="card stack" style={{ maxWidth: 640 }}>
        <h2>Accent colour</h2>
        <ColorInput path="settings.accent" label="Accent" fallback={DEFAULT_ACCENT} hint="The site's one signal colour: links that answer, chapter numbers, the closing words, the progress bar, highlights in the animations and the world's buttons. Its lighter and darker shades, and its dark-mode version, are worked out from it." />
        <div className="row" aria-label="Shades">
          {[['Light', shades.light.accent], ['On plaster', shades.light.ink], ['Soft', shades.light.soft], ['Deep', shades.light.deep], ['Dark mode', shades.dark.accent]].map(([name, hex]) => (
            <span key={name} className="row" style={{ gap: 6, fontSize: 12 }}><span style={{ width: 18, height: 18, borderRadius: 4, background: hex, border: '1px solid var(--a-line)' }} />{name}</span>
          ))}
        </div>
        {isHex(accent) && accent.toLowerCase() !== DEFAULT_ACCENT && <div><button type="button" className="btn btn-sm btn-ghost" onClick={() => apply((d) => { delete (d.settings as { accent?: string }).accent })}>Back to the default green</button></div>}
      </section>
      <section className="card stack" style={{ maxWidth: 640 }}>
        <MediaInput path="settings.favicon" label="Favicon" hint="Square PNG or SVG. Empty keeps the built-in icon." />
        <MediaInput path="settings.ogImage" label="Share image" hint="Shown when the site is shared; 1200×630 works everywhere." />
      </section>
    </main>
  )
}
