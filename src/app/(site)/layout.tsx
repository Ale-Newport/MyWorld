import { loadSite } from '@/server/site'
import { SiteContentProvider } from '@/cms/context'
import { GardenCover } from '@/components/home/botanical/GardenCover'
import { Privacy } from '@/components/analytics/Privacy'
import { personJsonLd, siteMetadata, siteViewport } from '@/designs/metadata'
import { DesignPreviewBadge } from '@/designs/PreviewBadge'
import { typefaceCss } from '@/styles/typefaces'
import { themeScript } from '@/components/site/theme-script'
import { FirstPaintScript } from '@/components/site/FirstPaintScript'
import { AccentStyle } from '@/components/site/AccentStyle'

/* ============================================================
   THE PUBLIC SITE

   Every public route reads the PUBLISHED site document here, once,
   and hands it to the client tree. In the deployed site that
   document is the committed file content/published/site.json, so
   the pages are prerendered at build and served as files. In the
   editor (your machine) the draft of an administrator previewing
   in Draft Mode is shown instead, and pages render on request
   (see server/site.ts).
   ============================================================ */

export const generateMetadata = siteMetadata

// The cream by day and the night ground by night (tokens.css): the toggle repaints both when the visitor chooses.
export const generateViewport = () => siteViewport()

export default async function SiteLayout({ children }: { children: React.ReactNode }) {
  const { doc, preview } = await loadSite()
  return (
    <>
      {/* Light or dark, before anything paints (site/theme.ts). */}
      <FirstPaintScript code={themeScript} />
      {typefaceCss(doc.settings.options.typeface) && <style>{typefaceCss(doc.settings.options.typeface)}</style>}
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: personJsonLd(doc) }} />
      <SiteContentProvider doc={doc} editing={preview}>
        {/* The editor's accent colour (read tolerantly: older documents have none). */}
        <AccentStyle />
        {children}
        {/* Outlives every public route: the leaves the homepage closes
            over itself are the ones the world arrives under. */}
        <GardenCover />
        {!preview && <Privacy analytics={doc.settings.options.analytics} email={doc.contact.find(c => c.id === 'email')?.href} />}
        <DesignPreviewBadge design="original" />
      </SiteContentProvider>
    </>
  )
}
