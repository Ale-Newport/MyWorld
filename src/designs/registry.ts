/* ============================================================
   THE WEBSITE'S DESIGNS

   The public site can wear more than one design. Every design
   reads the same published content (the site document, its
   projects, the GitHub catalogue, the blog); only the way it is
   composed differs. The admin's Design page picks the active one,
   which is stored in the site settings (`settings.options.design`)
   and published like every other setting.

   How a design is served, without either one loading the other:

   · The ORIGINAL design is the route tree in app/(site): /, /projects,
     /projects/<slug>, /blog, /blog/<slug>, /contact.
   · Every other design has a route tree of its own under its prefix
     (app/atlas for Atlas) and its components in designs/<id>.
   · next.config.ts reads the published settings at build and rewrites
     the public addresses to the active design's tree, so a visitor
     always sees the public URL and only the active design's code,
     styles and assets are ever sent. A design that is not active is
     reachable only as a preview: `?design=<id>` on a page, or the
     `design-preview` cookie the admin sets for one browser.
   · /world is one experience shared by every design and is never
     rewritten.

   Adding a design: an entry here, a route tree under its prefix
   (the same six pages), its components in designs/<id>. Nothing
   else in the site needs to know.

   Pure data: next.config.ts imports this file.
   ============================================================ */

export interface DesignInfo {
  id: string
  label: string
  /** One sentence for the admin. */
  summary: string
  /** Where its route tree lives; '' for the original, which owns the public paths. */
  prefix: string
}

export const DESIGNS = [
  {
    id: 'original',
    label: 'Original',
    summary: 'The scroll-led story: a lit 3D room, the garden, section animations and the leaf transition into the island.',
    prefix: '',
  },
  {
    id: 'atlas',
    label: 'Atlas',
    summary: 'The work as a statistical atlas: static plates that chart every project, language, role and tool from the same content, with no animation engine.',
    prefix: '/atlas',
  },
] as const satisfies readonly DesignInfo[]

export type DesignId = (typeof DESIGNS)[number]['id']
export const DESIGN_IDS = DESIGNS.map((d) => d.id) as [DesignId, ...DesignId[]]
export const DEFAULT_DESIGN: DesignId = 'original'

export function isDesign(v: unknown): v is DesignId {
  return typeof v === 'string' && DESIGNS.some((d) => d.id === v)
}

/** A stored value as a design: missing (a site published before the setting existed) or retired falls back to the original. */
export function resolveDesign(v: unknown): DesignId {
  return isDesign(v) ? v : DEFAULT_DESIGN
}

export const designInfo = (id: DesignId): DesignInfo => DESIGNS.find((d) => d.id === id)!

/** The browser-only preview: this cookie (set by the admin) shows its design on every public page, for this browser only. */
export const PREVIEW_COOKIE = 'design-preview'
/** A single page in a given design, whatever is active or previewed: `/?design=atlas`. */
export const PREVIEW_QUERY = 'design'

/** The public pages every design provides. /world, the admin, the APIs and the files are never rewritten. */
export const DESIGN_PATHS = ['/', '/projects', '/projects/:slug', '/blog', '/blog/:slug', '/contact'] as const

type Match = { type: 'cookie' | 'query'; key: string; value?: string }
export interface Rewrite { source: string; destination: string; has?: Match[]; missing?: Match[] }

const into = (prefix: string, path: string) => (path === '/' ? prefix : `${prefix}${path}`)

/**
 * The rewrites that serve each public path from the right design, in order of precedence:
 * an explicit `?design=` on the request, then the browser's preview cookie, then the active design.
 * A request that names the original (`?design=original`, or the cookie set to it) matches none
 * and is served by app/(site) as it always was.
 */
export function designRewrites(active: DesignId): Rewrite[] {
  const rules: Rewrite[] = []
  for (const design of DESIGNS) {
    if (!design.prefix) continue
    for (const path of DESIGN_PATHS) {
      const destination = into(design.prefix, path)
      rules.push({ source: path, has: [{ type: 'query', key: PREVIEW_QUERY, value: design.id }], destination })
      rules.push({ source: path, has: [{ type: 'cookie', key: PREVIEW_COOKIE, value: design.id }], missing: [{ type: 'query', key: PREVIEW_QUERY }], destination })
      if (design.id === active) rules.push({ source: path, missing: [{ type: 'cookie', key: PREVIEW_COOKIE }, { type: 'query', key: PREVIEW_QUERY }], destination })
    }
  }
  return rules
}

/** Any address outside the files, the API and the admin: what is left once every page and file has had its chance. */
export const UNMATCHED = '/:path((?!_next/|api/|admin(?:/|$)).+)'

/**
 * An address no page answers (`/nothing-here`) gets the 404 of the design that would have served it, by the same
 * precedence as designRewrites. Next applies these `fallback` rewrites only after every page, file and dynamic route
 * has been checked, so they never shadow a real page. The Original's 404 is the site's root not-found page, so only a
 * design with a prefix needs rules: its catch-all route (`app/atlas/[...missing]`) answers with its own not-found page.
 */
export function designFallbacks(active: DesignId): Rewrite[] {
  const rules: Rewrite[] = []
  for (const design of DESIGNS) {
    if (!design.prefix) continue
    const destination = `${design.prefix}/:path`
    rules.push({ source: UNMATCHED, has: [{ type: 'query', key: PREVIEW_QUERY, value: design.id }], destination })
    rules.push({ source: UNMATCHED, has: [{ type: 'cookie', key: PREVIEW_COOKIE, value: design.id }], missing: [{ type: 'query', key: PREVIEW_QUERY }], destination })
    if (design.id === active) rules.push({ source: UNMATCHED, missing: [{ type: 'cookie', key: PREVIEW_COOKIE }, { type: 'query', key: PREVIEW_QUERY }], destination })
  }
  return rules
}

/** A preview is one browser's view of a page, not a page of the site: search engines are asked not to index it
    (the page's canonical link already names the public address). */
export function designPreviewHeaders(): { source: string; has: Match[]; headers: { key: string; value: string }[] }[] {
  const noindex = [{ key: 'X-Robots-Tag', value: 'noindex' }]
  return DESIGN_PATHS.flatMap((source) => [
    { source, has: [{ type: 'query' as const, key: PREVIEW_QUERY }], headers: noindex },
    { source, has: [{ type: 'cookie' as const, key: PREVIEW_COOKIE }], headers: noindex },
  ])
}

/** A design's own addresses (/atlas/…) are not pages of the site: without a preview they go to the public address. */
export function designRedirects(): { source: string; destination: string; permanent: false; missing: Match[] }[] {
  return DESIGNS.filter((d) => d.prefix).flatMap((d) => [
    { source: d.prefix, destination: '/', permanent: false as const, missing: [{ type: 'cookie' as const, key: PREVIEW_COOKIE }] },
    { source: `${d.prefix}/:path*`, destination: '/:path*', permanent: false as const, missing: [{ type: 'cookie' as const, key: PREVIEW_COOKIE }] },
  ])
}
