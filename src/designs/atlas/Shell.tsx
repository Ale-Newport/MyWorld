import { AtlasLink as Link } from './AtlasLink'
import type { SiteContent } from '@/cms/derive'
import { sitePages } from '@/components/navigation/pages'
import { Nav, type NavLink } from './Nav'
import { fieldColor, Mail } from './Field'
import { formatDay, onRequest, syncedAt, workChart } from './data'
import s from './atlas.module.css'

/* The frame of every Atlas page: the name and the pages above, the
   colophon below. Server-rendered; only the navigation (the current
   page, the theme) is a client island. */

const LABELS: Record<string, string> = { projects: 'Projects', world: 'World', blog: 'Blog', contact: 'Contact' }

export function Header({ site }: { site: SiteContent }) {
  const links: NavLink[] = sitePages(site)
    .filter((p) => p.id !== 'home')
    .map((p) => ({ href: p.href, label: LABELS[p.id] ?? p.label, external: p.id === 'world' }))
  // The mark: the four fields with the most work, in the colours the plates use for them.
  const top = workChart(site).fields.slice().sort((a, b) => b.count - a.count).slice(0, 4)
  return (
    <header className={s.header}>
      <Link href="/" className={s.brand} aria-label={`${site.profile.name}, home`}>
        <span className={s.mark} aria-hidden="true">
          {top.map((f) => <i key={f.id} style={{ background: fieldColor(f.id) }} />)}
        </span>
        <span>{site.profile.name}</span>
      </Link>
      <Nav links={links} />
    </header>
  )
}

export function Footer({ site }: { site: SiteContent }) {
  const email = site.contact.find((c) => c.href.startsWith('mailto:'))
  const others = site.contact.filter((c) => c !== email)
  const synced = formatDay(syncedAt(site))
  const world = sitePages(site).find((p) => p.id === 'world')
  return (
    <footer className={s.footer}>
      <div className={s.footerCall}>
        <p>Hiring, collaborating, or curious about something on these pages: write to me.</p>
        {email && <a className={s.footerMail} href={email.href} translate="no"><Mail value={email.value} /></a>}
      </div>
      <nav className={s.footerLinks} aria-label="Elsewhere">
        {others.map((c) =>
          onRequest(c) ? (
            <p key={c.id} className={s.footerPending}>
              <span>{c.label}</span>
              <span>On request</span>
            </p>
          ) : (
            <a key={c.id} href={c.href} {...(c.href.startsWith('http') ? { target: '_blank', rel: 'noreferrer' } : {})}>
              <span>{c.label}</span>
              <span>{c.value}</span>
            </a>
          ),
        )}
        {world && (
          <a href={world.href}>
            <span>The island</span>
            <span>Drive through the work in 3D</span>
          </a>
        )}
      </nav>
      <div className={s.colophon}>
        <span>{site.profile.name}, {site.profile.location}. Personal content © {site.profile.name}; site code MIT.</span>
        <span>{synced ? `Projects synchronised with GitHub on ${synced}.` : 'Projects from the portfolio’s own records.'}</span>
      </div>
    </footer>
  )
}
