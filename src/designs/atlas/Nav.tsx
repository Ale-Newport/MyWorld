'use client'

import { AtlasLink as Link } from './AtlasLink'
import { usePathname } from 'next/navigation'
import { setTheme, useTheme } from '@/components/site/theme'
import s from './atlas.module.css'

/* The pages, with the current one marked. The page was prerendered at its
   design address (/atlas/projects) and is shown at its public one (/projects):
   both are read without the prefix, so the server's markup and the browser's
   agree and hydration has nothing to correct. */
const PREFIX = '/atlas'
const strip = (path: string) => (path === PREFIX ? '/' : path.startsWith(`${PREFIX}/`) ? path.slice(PREFIX.length) : path)

export interface NavLink { href: string; label: string; external?: boolean }

export function Nav({ links }: { links: NavLink[] }) {
  const path = strip(usePathname() || '/')
  return (
    <nav className={s.nav} aria-label="Site">
      {links.map((l) => {
        const current = l.href !== '/' && (path === l.href || path.startsWith(`${l.href}/`))
        // The island is another experience with its own document: a full load, never a client transition.
        return l.external ? (
          <a key={l.href} href={l.href}>{l.label}</a>
        ) : (
          <Link key={l.href} href={l.href} aria-current={current ? 'page' : undefined}>{l.label}</Link>
        )
      })}
      <ThemeSwitch />
    </nav>
  )
}

/* Light or dark: the site's own setting (components/site/theme.ts), shared with every design. */
function ThemeSwitch() {
  const dark = useTheme() === 'dark'
  return (
    <button type="button" className={s.theme} onClick={e => setTheme(dark ? 'light' : 'dark', e.currentTarget)} aria-pressed={dark}>
      <span className={s.themeGlyph} aria-hidden="true" />
      Dark
    </button>
  )
}
