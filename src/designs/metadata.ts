import type { Metadata, Viewport } from 'next'
import { loadSite } from '@/server/site'
import { deriveSite } from '@/cms/derive'
import { publicSiteUrl } from '@/lib/site-url'
import { listedPosts, postDescription } from '@/cms/blog'
import type { BlogPost, SiteDocument } from '@/cms/schema'

/* ============================================================
   WHAT EVERY PUBLIC PAGE SAYS ABOUT ITSELF

   Titles, descriptions, canonical addresses, Open Graph and the
   structured data are the content's, not a design's: every design
   builds its pages' metadata here, so a visitor, a search engine
   and a shared link see the same page whichever design is live.
   Canonical addresses are always the public ones (/projects, never
   a design's own prefix).
   ============================================================ */

const shareImage = (doc: SiteDocument) => doc.settings.ogImage ?? '/og-image.png'

export async function siteMetadata(): Promise<Metadata> {
  const { doc } = await loadSite()
  const s = doc.settings
  const p = doc.profile
  const url = publicSiteUrl(s.siteUrl)
  const images = s.ogImage ? [{ url: s.ogImage }] : [{ url: '/og-image.png', width: 1200, height: 630, alt: `${p.name} — Software & AI Engineer` }]
  return {
    metadataBase: new URL(url),
    title: { default: s.title, template: `%s — ${p.name}` },
    description: s.description,
    keywords: s.keywords,
    authors: [{ name: p.name, url }],
    creator: p.name,
    icons: { icon: s.favicon ?? [{ url: '/favicon.ico' }, { url: '/favicon.svg', type: 'image/svg+xml' }], apple: '/apple-touch-icon.png' },
    openGraph: { type: 'profile', locale: 'en_GB', url, title: s.title, description: s.description, siteName: `${p.name} — Portfolio ${p.year}`, images },
    twitter: { card: 'summary_large_image', title: s.title, description: s.description, images },
    robots: { index: true, follow: true },
    alternates: { canonical: '/' },
  }
}

/** The browser's chrome: the design's light and dark grounds. */
export async function siteViewport(colors?: { light: string; dark: string }): Promise<Viewport> {
  const { doc } = await loadSite()
  return {
    themeColor: [
      { media: '(prefers-color-scheme: light)', color: colors?.light ?? doc.settings.themeColor },
      { media: '(prefers-color-scheme: dark)', color: colors?.dark ?? '#131410' },
    ],
    width: 'device-width',
    initialScale: 1,
    viewportFit: 'cover',
  }
}

/** The Person the whole site is about (schema.org), inlined once per page by each design's layout. */
export function personJsonLd(doc: SiteDocument): string {
  const url = publicSiteUrl(doc.settings.siteUrl)
  const person = {
    '@context': 'https://schema.org',
    '@type': 'Person',
    name: doc.profile.name,
    jobTitle: ['Software Engineer', 'AI Engineer', 'Machine Learning Engineer', 'Product Engineer'],
    description: doc.profile.summary,
    url,
    address: { '@type': 'PostalAddress', addressLocality: 'London', addressCountry: 'GB' },
    alumniOf: doc.education.map((e) => ({ '@type': 'CollegeOrUniversity', name: e.institution, department: e.degree })),
    knowsAbout: [
      'Software Engineering', 'Artificial Intelligence', 'Machine Learning',
      'Retrieval-Augmented Generation', 'Computer Vision', 'Full-Stack Development',
      'Data Engineering', 'Concurrent Systems', 'WebGL', 'Creative Development',
    ],
    sameAs: doc.contact.filter((c) => c.href.startsWith('http')).map((c) => c.href),
  }
  return JSON.stringify(person).replace(/</g, '\\u003c')
}

function pageMetadata(doc: SiteDocument, { title, description, path }: { title: string; description: string; path: string }): Metadata {
  const { name, year } = doc.profile
  const image = shareImage(doc)
  return {
    title,
    description,
    alternates: { canonical: path },
    openGraph: { type: 'website', locale: 'en_GB', url: `${publicSiteUrl(doc.settings.siteUrl)}${path}`, title: `${title} — ${name}`, description, siteName: `${name} — Portfolio ${year}`, images: [image] },
    twitter: { card: 'summary_large_image', title: `${title} — ${name}`, description, images: [image] },
    robots: { index: true, follow: true },
  }
}

/* The seven chapters of the projects journey, said once, in prose: written out rather than generated from the chapter
   titles because "Intelligence" and "Focus" mean nothing to a search result on their own. */
const describeProjects = (name: string) =>
  `The work behind ${name}'s portfolio: fourteen production websites for clients at ` +
  'Pansofia and Grupo Newport, teaching at King’s College London, an AI engine that generates ' +
  'personalised learning videos, a rigged pose-data gym app, retrieval and computer vision at ' +
  'Metaview, a chess assistant that reads a physical board, and a multithreaded matching engine.'

export async function projectsMetadata(): Promise<Metadata> {
  const { doc } = await loadSite()
  return pageMetadata(doc, { title: 'Projects', description: describeProjects(doc.profile.name), path: '/projects' })
}

export async function projectMetadata(slug: string): Promise<Metadata> {
  const { doc, preview } = await loadSite()
  const p = deriveSite(doc, { preview }).projectBySlug[slug]
  if (!p) return { title: 'Project not found' }
  const title = p.seo.title || p.title
  const description = p.seo.description || p.shortDescription
  const image = p.seo.image || p.assets.screenshots[0] || doc.settings.ogImage || '/og-image.png'
  return {
    title,
    description,
    alternates: { canonical: `/projects/${p.slug}` },
    openGraph: { type: 'article', url: `${publicSiteUrl(doc.settings.siteUrl)}/projects/${p.slug}`, title: `${title} — ${doc.profile.name}`, description, images: [image] },
    twitter: { card: 'summary_large_image', title, description, images: [image] },
    robots: { index: !p.hidden, follow: true },
  }
}

/** Every published project's slug, for prerendering. */
export async function projectSlugs(): Promise<{ slug: string }[]> {
  const { doc } = await loadSite()
  return Object.keys(deriveSite(doc).projectBySlug).map((slug) => ({ slug }))
}

export async function blogMetadata(): Promise<Metadata> {
  const { doc } = await loadSite()
  return pageMetadata(doc, { title: 'Blog', description: `Notes and writing by ${doc.profile.name}.`, path: '/blog' })
}

export async function postMetadata(slug: string, read: { ok: boolean; posts: BlogPost[] }): Promise<Metadata> {
  const { doc } = await loadSite()
  if (!read.ok) return { title: 'Blog' }
  const post = listedPosts(read.posts).find((p) => p.slug === slug)
  if (!post) return { title: 'Post not found' }
  const name = doc.profile.name
  const description = postDescription(post)
  const image = post.cover ? { url: post.cover, alt: post.coverAlt ?? '' } : { url: shareImage(doc) }
  return {
    title: post.title,
    description,
    alternates: { canonical: `/blog/${post.slug}` },
    openGraph: { type: 'article', url: `${publicSiteUrl(doc.settings.siteUrl)}/blog/${post.slug}`, title: `${post.title} — ${name}`, description, images: [image], publishedTime: post.date, authors: [name], tags: post.tags },
    twitter: { card: 'summary_large_image', title: post.title, description, images: [image.url] },
    robots: { index: true, follow: true },
  }
}

export async function contactMetadata(): Promise<Metadata> {
  const { doc } = await loadSite()
  const channels = doc.contact.map((c) => c.label)
  const listed = channels.length > 1 ? `${channels.slice(0, -1).join(', ')} and ${channels[channels.length - 1]}` : channels[0] ?? 'email'
  return pageMetadata(doc, { title: 'Contact', description: `Get in touch with ${doc.profile.name} — ${listed}.`, path: '/contact' })
}
