import { Privacy } from '@/components/analytics/Privacy'
import { FirstPaintScript } from '@/components/site/FirstPaintScript'
import { themeScript } from '@/components/site/theme-script'
import { personJsonLd, siteMetadata, siteViewport } from '@/designs/metadata'
import { DesignPreviewBadge } from '@/designs/PreviewBadge'
import { atlasSite } from '@/designs/atlas/load'
import { Footer, Header } from '@/designs/atlas/Shell'
import { typefaceCss } from '@/styles/typefaces'
import s from '@/designs/atlas/atlas.module.css'

/* ============================================================
   THE ATLAS DESIGN

   The same published document as the original design, drawn as a
   statistical atlas (src/designs/atlas). Visitors never see this
   address: next.config.ts rewrites the public paths here while
   Atlas is the published design, or for a browser previewing it
   from the admin (src/designs/registry.ts). Nothing here imports
   the original design's scenes, motion or styles, so none of
   them is downloaded on these pages.
   ============================================================ */

export const generateMetadata = siteMetadata

// The Atlas grounds by day and by night (atlas.module.css --n0).
export const generateViewport = () => siteViewport({ light: '#F6F7F4', dark: '#0F1519' })

export default async function AtlasLayout({ children }: { children: React.ReactNode }) {
  const { doc, preview, site } = await atlasSite()
  const typeface = typefaceCss(doc.settings.options.typeface)
  return (
    <>
      <FirstPaintScript code={themeScript} />
      {typeface ? <style>{typeface}</style> : null}
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: personJsonLd(doc) }} />
      <div className={s.root} data-design="atlas">
        <a className={s.skip} href="#main">Skip to content</a>
        <Header site={site} />
        <main id="main" className={s.main} tabIndex={-1}>
          {children}
        </main>
        <Footer site={site} />
      </div>
      {!preview && <Privacy analytics={doc.settings.options.analytics} email={doc.contact.find(c => c.id === 'email')?.href} />}
      <DesignPreviewBadge design="atlas" />
    </>
  )
}
