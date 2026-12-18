import type { NextConfig } from 'next'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { DEFAULT_DESIGN, designFallbacks, designPreviewHeaders, designRedirects, designRewrites, resolveDesign } from './src/designs/registry'

/* The design visitors see is a published setting (src/designs/registry.ts). It is read here, from the same committed
   file the pages are prerendered from, so a publish that changes it is live with the deploy it triggers.
   The editor on your machine always shows the original design: its pages editor edits text in place on the original's
   sections, which every design then reads. Other designs are seen there through their previews (the Design page). */
function publishedDesign() {
  const editorApp = (process.env.NODE_ENV !== 'production' || process.env.CMS_EDITOR === '1') && process.env.CMS_SHOW_SITE !== '1'
  if (editorApp) return DEFAULT_DESIGN
  try {
    const doc = JSON.parse(readFileSync(join(process.cwd(), 'content/published/site.json'), 'utf8')) as { settings?: { options?: { design?: unknown } } }
    return resolveDesign(doc.settings?.options?.design)
  } catch {
    return resolveDesign(undefined)
  }
}

const nextConfig: NextConfig = {
  // No `X-Powered-By: Next.js` on responses: it tells a visitor nothing and a scanner which exploits to try.
  poweredByHeader: false,
  /* A production build normally writes to `.next`, which is also where
     `next dev` keeps its state — so building while a dev server is up
     restarts it mid-compile. `NEXT_DIST_DIR` lets a verification build
     go somewhere else and leave the running server alone. Unset in CI
     and in deployment, where the default is what you want. */
  distDir: process.env.NEXT_DIST_DIR || '.next',
  reactStrictMode: true,
  transpilePackages: ['three'],
  images: {
    formats: ['image/avif', 'image/webp'],
  },
  // Next's file tracer otherwise omits the Worker-specific pg socket files.
  outputFileTracingIncludes: {
    '**/*': ['./node_modules/pg-cloudflare/dist/**', './node_modules/pg-cloudflare/esm/**'],
  },
  async redirects() {
    // The retired second world: old links land on the one world. A design's own addresses are not pages of the site.
    const redirects = [
      { source: '/world2', destination: '/world', permanent: true },
      { source: '/projects/focus', destination: '/projects/wyllex-web', permanent: true },
      { source: '/atlas/projects/focus', destination: '/projects/wyllex-web', permanent: true },
      ...designRedirects(),
    ]
    /* On your own machine the app is the editor, not the website: the public pages answer only to the
       editor's own previews (which switch Draft Mode on first) and send everything else to the editor.
       The website is the deployed one. `npm run dev:site` (CMS_SHOW_SITE=1) shows it, for working on its code. */
    const editor = process.env.NODE_ENV !== 'production' || process.env.CMS_EDITOR === '1'
    if (editor && process.env.CMS_SHOW_SITE !== '1') {
      /* Which requests are the editor's own previews? Not decided by a cookie alone: the Draft Mode cookie belongs to
         `localhost` as a whole, so any other dev server on this machine would leave it for everyone. A browser says what
         it is loading: a page the person navigated to (`document`) goes to the editor; a preview frame (`iframe`) and the
         page's own requests (`empty`) are served. A browser that does not send the header falls back to the cookie. */
      const document = [{ type: 'header' as const, key: 'sec-fetch-dest', value: 'document' }]
      const unknown = [{ type: 'header' as const, key: 'sec-fetch-dest' }, { type: 'cookie' as const, key: '__prerender_bypass' }]
      for (const source of ['/', '/projects/:path*', '/world', '/contact', '/blog/:path*', '/atlas/:path*']) {
        redirects.push({ source, has: document, destination: '/admin', permanent: false } as never)
        redirects.push({ source, missing: unknown, destination: '/admin', permanent: false } as never)
      }
    }
    return redirects
  },
  /* Every public page is served by the active design's route tree (or a previewed one); see src/designs/registry.ts.
     Before the filesystem, so the original's pages at the same addresses do not answer first; an address nothing
     answers falls back to that design's 404. */
  async rewrites() {
    const design = publishedDesign()
    return { beforeFiles: designRewrites(design), afterFiles: [], fallback: designFallbacks(design) }
  },
  /* The admin is never indexed, framed by another site, or sent as a referrer.
     These were a Node.js middleware (src/proxy.ts); as plain headers they cost no
     separate bundle to load on a cold start. Who may enter is decided on the
     server by requireAdmin() / adminApi(), never here. */
  async headers() {
    const admin = [
      { key: 'X-Robots-Tag', value: 'noindex, nofollow' },
      { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
      { key: 'Referrer-Policy', value: 'same-origin' },
      { key: 'X-Content-Type-Options', value: 'nosniff' },
    ]
    /* Every page: no sniffing, no framing by another site, no plugins, no <base> hijack.
       The same set is in public/_headers for the files Cloudflare serves without the Worker. */
    const site = [
      { key: 'Strict-Transport-Security', value: 'max-age=31536000' },
      { key: 'X-Content-Type-Options', value: 'nosniff' },
      { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
      { key: 'Content-Security-Policy', value: "frame-ancestors 'self'; object-src 'none'; base-uri 'self'" },
    ]
    return [
      { source: '/:path*', headers: site },
      ...designPreviewHeaders(),
      { source: '/admin', headers: admin },
      { source: '/admin/:path*', headers: admin },
    ]
  },
  experimental: {
    optimizePackageImports: ['@react-three/drei'],
  },
}

export default nextConfig
