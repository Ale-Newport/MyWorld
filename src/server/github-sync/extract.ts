import { CATALOG_GROUPS, clip, techKey, type CatalogGroup } from '../../cms/catalog.ts'

/* ============================================================
   WHAT A REPOSITORY SAYS ABOUT ITSELF — deterministic extraction

   Everything the catalogue shows is read from the repository: its
   metadata, its languages, its topics, the manifests at its root
   and its README. Nothing here guesses or writes: a technology is
   named only when the repository names it, a feature line is a
   README line, the group comes from a fixed rule table. The same
   input always gives the same output.

   README text is UNTRUSTED. sanitiseReadme() turns it into the
   plain Markdown the site's renderer (cms/markdown.tsx, React
   elements, never HTML) reads: no HTML survives, no script, no
   javascript:/data: link, relative links and pictures made
   absolute to GitHub, badges dropped. Instructions written in a
   README are text like any other and are never acted on.
   ============================================================ */

/* ---- README → safe Markdown -------------------------------------- */

export interface ReadmeContext {
  /** owner/name */
  fullName: string
  branch: string
  /** The README's path in the repository, e.g. `README.md` or `docs/README.md`. */
  path: string
}

/** The longest README kept (the renderer is linear, but a page should stay a page). */
export const MAX_README = 60_000

const DROP_WITH_CONTENT = /<(script|style|iframe|object|embed|svg|noscript|template|form|textarea|select|math|head|title)\b[^>]*>[\s\S]*?<\/\1\s*>/gi
const DROP_OPENERS = /<\/?(script|style|iframe|object|embed|noscript|template|form|meta|link|base|frame|frameset|applet)\b[^>]*>/gi
const HTML_TAGS = 'a|abbr|address|article|aside|audio|b|bdi|bdo|big|blockquote|body|br|button|caption|center|cite|code|col|colgroup|dd|del|details|dfn|div|dl|dt|em|figcaption|figure|font|footer|h[1-6]|header|hr|html|i|img|input|ins|kbd|label|legend|li|main|mark|nav|ol|p|picture|pre|q|s|samp|section|small|source|span|strike|strong|sub|summary|sup|table|tbody|td|tfoot|th|thead|time|tr|tt|u|ul|var|video|wbr|svg|path|g|circle|rect'
const ANY_TAG = new RegExp(`<\\/?(?:${HTML_TAGS})\\b[^>]*>`, 'gi')

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', middot: '·', mdash: '—', ndash: '–', hellip: '…', copy: '©', reg: '®', trade: '™', rarr: '→', larr: '←', bull: '•', times: '×' }
function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z]{2,8});/gi, (all, code: string) => {
    if (code[0] === '#') {
      const n = code[1].toLowerCase() === 'x' ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10)
      return Number.isFinite(n) && n > 0 && n < 0x110000 && !(n >= 0xd800 && n <= 0xdfff) ? String.fromCodePoint(n) : ''
    }
    return ENTITIES[code.toLowerCase()] ?? all
  })
}

/** An attribute of an HTML tag's text, unquoted or quoted. */
function attr(tag: string, name: string): string | null {
  const m = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(tag)
  return m ? decodeEntities(m[1] ?? m[2] ?? m[3] ?? '').trim() : null
}

const BADGE_HOSTS = /^(img\.shields\.io|shields\.io|badgen\.net|badge\.fury\.io|travis-ci\.(org|com)|circleci\.com|codecov\.io|coveralls\.io|app\.codacy\.com|api\.codacy\.com|sonarcloud\.io|api\.scorecard\.dev|bestpractices\.coreinfrastructure\.org|www\.bestpractices\.dev|deepscan\.io|snyk\.io|app\.netlify\.com|api\.netlify\.com|ci\.appveyor\.com|github\.com\/[^/]+\/[^/]+\/(actions\/)?workflows|vercelbadge\.vercel\.app|forthebadge\.com|komarev\.com|hits\.seeyoufarm\.com|visitor-badge\.laobi\.icu|github-readme-stats\.vercel\.app|wakatime\.com\/badge|img\.buymeacoffee\.com|ko-fi\.com\/img)/i

/** A status badge rather than a picture of the project. */
export function isBadge(src: string): boolean {
  let u: URL
  try { u = new URL(src) } catch { return false }
  const where = `${u.hostname}${u.pathname}`
  return BADGE_HOSTS.test(where) || /\/badges?(\/|\.svg|$)/i.test(u.pathname) || /badge\.svg$/i.test(u.pathname)
}

/** `a/b/../c` → `a/c`; never climbs above the repository's root. */
function joinPath(dir: string, rel: string): string {
  const parts = [...dir.split('/'), ...rel.split('/')].filter((p) => p && p !== '.')
  const out: string[] = []
  for (const p of parts) { if (p === '..') out.pop(); else out.push(p) }
  return out.join('/')
}

/** Where a README link or picture really points, or null when it must not be kept. */
export function resolveUrl(raw: string, ctx: ReadmeContext, kind: 'link' | 'image'): string | null {
  const url = raw.trim().replace(/^<|>$/g, '')
  if (!url) return null
  if (/^[a-z][a-z0-9+.-]*:/i.test(url)) {
    const scheme = url.slice(0, url.indexOf(':')).toLowerCase()
    if (kind === 'image') return scheme === 'https' ? url : scheme === 'http' ? `https${url.slice(4)}` : null
    return scheme === 'https' || scheme === 'http' || scheme === 'mailto' ? url : null
  }
  if (url.startsWith('//')) return kind === 'image' ? `https:${url}` : null
  // An anchor of the README's own headings: the page that shows it has none of those ids.
  if (url.startsWith('#')) return null
  const [pathPart, rest] = url.split(/(?=[?#])/, 2)
  const dir = ctx.path.includes('/') ? ctx.path.slice(0, ctx.path.lastIndexOf('/')) : ''
  const target = pathPart.startsWith('/') ? joinPath('', pathPart) : joinPath(dir, pathPart)
  if (!target) return kind === 'link' ? `https://github.com/${ctx.fullName}` : null
  const encoded = target.split('/').map(encodeURIComponent).join('/')
  return kind === 'image'
    ? `https://raw.githubusercontent.com/${ctx.fullName}/${encodeURIComponent(ctx.branch)}/${encoded}`
    : `https://github.com/${ctx.fullName}/blob/${encodeURIComponent(ctx.branch)}/${encoded}${rest ?? ''}`
}

/** HTML a README wrote, as the Markdown it means (or nothing). Runs only outside code fences. */
function htmlToMarkdown(text: string): string {
  let t = text.replace(/<!--[\s\S]*?(-->|$)/g, '')
  t = t.replace(DROP_WITH_CONTENT, '').replace(DROP_OPENERS, '')
  // Tables: each row a list item, its cells joined.
  t = t.replace(/<table\b[^>]*>([\s\S]*?)<\/table\s*>/gi, (_all, body: string) => {
    const rows = [...body.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr\s*>/gi)].map((r) => ({
      head: !/<td\b/i.test(r[1]),
      cells: [...r[1].matchAll(/<t[hd]\b[^>]*>([\s\S]*?)<\/t[hd]\s*>/gi)].map((c) => c[1].replace(/\s+/g, ' ').trim()).filter(Boolean),
    })).filter((r) => r.cells.length)
    return `\n\n${rows.map((r) => (r.head ? `\n**${r.cells.join(' · ')}**\n` : `- ${r.cells.join(' · ')}`)).join('\n')}\n\n`
  })
  t = t.replace(/<img\b[^>]*>/gi, (tag) => {
    const src = attr(tag, 'src')
    return src ? `![${(attr(tag, 'alt') ?? '').replace(/[[\]]/g, '')}](${src.replace(/\s/g, '%20')})` : ''
  })
  t = t.replace(/<a\b([^>]*)>([\s\S]*?)<\/a\s*>/gi, (_all, attrs: string, inner: string) => {
    const href = attr(` ${attrs}`, 'href')
    const label = inner.replace(/\s+/g, ' ').trim()
    return href && label ? `[${label}](${href.replace(/\s/g, '%20')})` : label
  })
  t = t.replace(/<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1\s*>/gi, (_all, n: string, inner: string) => `\n\n${'#'.repeat(Number(n))} ${inner.replace(/\s+/g, ' ').trim()}\n\n`)
  t = t.replace(/<(b|strong)\b[^>]*>([\s\S]*?)<\/\1\s*>/gi, (_all, _t, inner: string) => (inner.trim() ? `**${inner.trim()}**` : ''))
  t = t.replace(/<(i|em)\b[^>]*>([\s\S]*?)<\/\1\s*>/gi, (_all, _t, inner: string) => (inner.trim() ? `*${inner.trim()}*` : ''))
  t = t.replace(/<code\b[^>]*>([\s\S]*?)<\/code\s*>/gi, (_all, inner: string) => (inner.trim() ? `\`${inner.replace(/`/g, '')}\`` : ''))
  t = t.replace(/<summary\b[^>]*>([\s\S]*?)<\/summary\s*>/gi, (_all, inner: string) => `\n\n**${inner.replace(/\s+/g, ' ').trim()}**\n\n`)
  t = t.replace(/<li\b[^>]*>/gi, '\n- ').replace(/<hr\b[^>]*>/gi, '\n\n---\n\n').replace(/<br\s*\/?>/gi, '\n')
  t = t.replace(/<\/?(p|div|details|ul|ol|blockquote|section|article|header|footer|center|figure|picture|pre|dl|dd|dt|tbody|thead|tr|td|th)\b[^>]*>/gi, '\n\n')
  return decodeEntities(t.replace(ANY_TAG, ''))
}

/** A Markdown table, as a list of its rows. */
function tablesToLists(lines: string[]): string[] {
  const out: string[] = []
  const isRow = (l: string) => /^\s*\|.*\|\s*$/.test(l)
  const isRule = (l: string) => /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(l)
  for (let i = 0; i < lines.length; i++) {
    if (isRow(lines[i]) && i + 1 < lines.length && isRule(lines[i + 1])) {
      const cells = (l: string) => l.trim().replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map((c) => c.trim()).filter(Boolean)
      // The header row is a line of its own (in bold), the body rows a list.
      const header = cells(lines[i])
      const rows: string[][] = []
      for (i += 2; i < lines.length && isRow(lines[i]); i++) rows.push(cells(lines[i]))
      i--
      out.push('', ...(header.length ? [`**${header.join(' · ')}**`, ''] : []), ...rows.filter((r) => r.length).map((r) => `- ${r.join(' · ')}`), '')
      continue
    }
    out.push(lines[i])
  }
  return out
}

/** Links and pictures: resolved, kept only when safe, badges gone. */
function rewriteLinks(text: string, ctx: ReadmeContext): string {
  // A badge wrapped in a link, then any badge.
  let t = text.replace(/\[\s*!\[[^\]]*\]\(([^)\s]+)[^)]*\)\s*\]\(([^)\s]*)[^)]*\)/g, (all, src: string) => {
    const img = resolveUrl(src, ctx, 'image')
    return !img || isBadge(img) ? '' : all
  })
  t = t.replace(/!\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g, (_all, alt: string, src: string) => {
    const url = resolveUrl(src, ctx, 'image')
    return url && !isBadge(url) ? `![${alt.trim()}](${url})` : ''
  })
  t = t.replace(/(?<!!)\[((?:!\[[^\]]*\]\([^)]*\)|[^\]])*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g, (_all, label: string, href: string) => {
    const url = resolveUrl(href, ctx, 'link')
    const text = label.trim()
    if (!text) return ''
    return url ? `[${text}](${url})` : text
  })
  // Reference-style definitions are dropped; their uses keep their words.
  t = t.replace(/^ {0,3}\[[^\]]+\]:\s*\S+.*$/gm, '').replace(/\[([^\]]+)\]\[[^\]]*\]/g, '$1')
  return t
}

/**
 * The README as safe Markdown for the project page: no HTML, links and pictures absolute and checked, badges and the
 * leading title gone, at most MAX_README characters (cut between blocks, never inside a code fence).
 */
export function sanitiseReadme(raw: string, ctx: ReadmeContext): string {
  const lines = raw.replace(/\r\n?/g, '\n').replace(/\u0000/g, '').slice(0, 400_000).split('\n')
  // Code fences are kept as text (the renderer shows code as code); everything else is cleaned in runs.
  const parts: string[] = []
  let run: string[] = []
  let fence: { char: string; length: number } | null = null
  let skipping = false
  const flush = () => {
    if (!run.length) return
    parts.push(rewriteLinks(tablesToLists(htmlToMarkdown(run.join('\n')).split('\n')).join('\n'), ctx))
    run = []
  }
  for (const line of lines) {
    const m = /^ {0,3}(`{3,}|~{3,})/.exec(line)
    if (fence) {
      const closes = !!m && m[1][0] === fence.char && m[1].length >= fence.length && line.trim() === m[1]
      if (!skipping) parts.push(line)
      if (closes) { fence = null; skipping = false }
      continue
    }
    if (m) {
      flush()
      fence = { char: m[1][0], length: m[1].length }
      // A diagram's source (mermaid) is not something to read: the fence and its body go.
      if (/^ {0,3}(`{3,}|~{3,})\s*mermaid\b/i.test(line)) { skipping = true; continue }
      parts.push(line)
      continue
    }
    run.push(line)
  }
  flush()
  if (fence && !skipping) parts.push(fence.char.repeat(fence.length))
  let md = parts.join('\n')
    .replace(/^[ \t]*[·•|][ \t]*$/gm, '')
    .replace(/^([ \t]*[-*][ \t]*)$/gm, '')
    .replace(/[ \t]+$/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
  // The title is the page's own heading: the README's first `# Title`, when it comes before any section, goes.
  const title = /^#[ \t]+[^\n]*\n*/m.exec(md)
  const section = /^#{2,6}[ \t]/m.exec(md)
  if (title && (!section || title.index < section.index) && !md.slice(0, title.index).includes('```')) md = (md.slice(0, title.index) + md.slice(title.index + title[0].length)).trim()
  if (md.length > MAX_README) {
    let cut = md.lastIndexOf('\n\n', MAX_README)
    if (cut < MAX_README / 2) cut = MAX_README
    md = md.slice(0, cut)
    const fences = (md.match(/^ {0,3}(```|~~~)/gm) ?? []).length
    if (fences % 2) md += '\n```'
    md += '\n\n*The README continues on GitHub.*'
  }
  return md
}

/* ---- reading the sanitised README ----------------------------------- */

/** Markdown inline syntax reduced to its words. */
export function plain(text: string): string {
  return text
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/(\*\*|__)(.+?)\1/g, '$2')
    .replace(/(^|[\s(])[*_]([^*_\s][^*_]*?)[*_](?=[\s).,;:!?]|$)/g, '$1$2')
    .replace(/\s+/g, ' ')
    .trim()
}

interface Block { heading?: { level: number; text: string }; lines: string[] }

/** The README cut at its headings (outside code fences). */
function sections(md: string): Block[] {
  const blocks: Block[] = [{ lines: [] }]
  let inFence = false
  for (const line of md.split('\n')) {
    if (/^ {0,3}(```|~~~)/.test(line)) inFence = !inFence
    const h = !inFence && /^ {0,3}(#{1,6})[ \t]+(.+?)[ \t#]*$/.exec(line)
    if (h) blocks.push({ heading: { level: h[1].length, text: plain(h[2]) }, lines: [] })
    else blocks[blocks.length - 1].lines.push(inFence ? '' : line)
  }
  return blocks
}

/** The first heading of a README (its title), before sanitising removed it. */
export function readmeTitle(raw: string): string | null {
  const md = raw.replace(/<!--[\s\S]*?-->/g, '')
  const html = /<h1\b[^>]*>([\s\S]*?)<\/h1\s*>/i.exec(md)
  const atx = /^ {0,3}#[ \t]+(.+?)[ \t#]*$/m.exec(md)
  const first = [html && { at: html.index, text: html[1] }, atx && { at: atx.index, text: atx[1] }].filter(Boolean).sort((a, b) => a!.at - b!.at)[0]
  if (!first) return null
  const text = plain(decodeEntities(first.text.replace(/<[^>]*>/g, ''))).trim()
  return text && text.length <= 60 ? text : null
}

/** The README's first paragraph of prose (not a title, a badge row, a picture or a row of links), as plain text: from its
    introduction, the sections under its title, or a first "About"/"Overview" section. */
export function firstParagraph(md: string): string | null {
  const all = sections(md)
  const intro = all.filter((b, i) => i === 0 || b.heading!.level === 1 || /^(about|overview|introduction|what (it|this) is|description|why\b)/i.test(b.heading!.text))
  for (const block of intro) {
    for (const p of block.lines.join('\n').split(/\n{2,}/)) {
      const text = p.trim()
      if (!text || /^([-*+>|]|\d+[.)]|!\[|\*\*[^*]+\*\*$)/.test(text)) continue
      const words = plain(text)
      // Mostly links (a navigation row) or too short to say anything.
      const linkChars = (text.match(/\[[^\]]*\]\([^)]*\)/g) ?? []).join('').length
      if (words.length < 40 || linkChars > text.length * 0.5) continue
      return words
    }
  }
  return null
}

const FEATURE_HEADING = /^(key |main |core )?(features?|highlights?|capabilities|what (it|you can|this) do(es)?|what('s| is) (inside|included))\b/i
const STACK_HEADING = /^(tech(nology|nical)?[ -]?stack|tech(nologies)?|built with|stack|tools( used)?|technology|dependencies)\b/i

function listItems(lines: string[]): string[] {
  const items: string[] = []
  for (const line of lines) {
    const m = /^ {0,1}([-*+]|\d{1,3}[.)])[ \t]+(.+)$/.exec(line)
    if (m) items.push(m[2])
    else if (items.length && /^ {2,}\S/.test(line) && !/^ {2,}([-*+]|\d+[.)])\s/.test(line)) items[items.length - 1] += ` ${line.trim()}`
  }
  return items
}

/** A section's own lines and those of its subsections. */
function sectionLines(all: Block[], i: number): { lines: string[]; subheadings: string[] } {
  const level = all[i].heading!.level
  const lines = [...all[i].lines]
  const subheadings: string[] = []
  for (let j = i + 1; j < all.length && all[j].heading!.level > level; j++) {
    subheadings.push(all[j].heading!.text)
    lines.push(...all[j].lines)
  }
  return { lines, subheadings }
}

/** The README's feature list, verbatim (as plain text): the items under a "Features"/"Highlights" heading, or its subheadings. */
export function features(md: string, max = 10): string[] {
  const all = sections(md)
  for (let i = 0; i < all.length; i++) {
    if (!all[i].heading || !FEATURE_HEADING.test(all[i].heading!.text)) continue
    const { lines, subheadings } = sectionLines(all, i)
    const items = listItems(lines).map(plain).filter((t) => t.length >= 3)
    const found = items.length ? items : subheadings
    if (found.length) return found.slice(0, max).map((t) => clip(t, 240))
  }
  return []
}

/** The words of a README's "Tech stack" / "Built with" section, for technology matching. */
export function stackText(md: string): string {
  const all = sections(md)
  const out: string[] = []
  for (let i = 0; i < all.length; i++) {
    if (all[i].heading && STACK_HEADING.test(all[i].heading!.text)) out.push(plain(sectionLines(all, i).lines.join(' ')))
  }
  return out.join(' ')
}

/** The README's first real picture (not a badge), already absolute. */
export function firstImage(md: string): { src: string; alt: string } | null {
  for (const m of md.matchAll(/!\[([^\]]*)\]\((https:\/\/[^)\s]+)\)/g)) {
    if (!isBadge(m[2])) return { src: m[2], alt: m[1].trim() }
  }
  return null
}

/* ---- technologies ------------------------------------------------------ */

/** Known technologies: the name shown, the topic/word spellings that name it, the package names that are evidence of it. */
const TECH: { name: string; words: string[]; deps?: string[] }[] = [
  { name: 'React', words: ['react', 'reactjs', 'react.js'], deps: ['react', 'react-dom'] },
  { name: 'Next.js', words: ['nextjs', 'next.js', 'next-js'], deps: ['next'] },
  { name: 'React Native', words: ['react-native', 'react native'], deps: ['react-native'] },
  { name: 'Expo', words: ['expo'], deps: ['expo'] },
  { name: 'Vue', words: ['vue', 'vuejs', 'vue.js', 'vue3'], deps: ['vue'] },
  { name: 'Nuxt', words: ['nuxt', 'nuxtjs'], deps: ['nuxt'] },
  { name: 'Svelte', words: ['svelte', 'sveltekit'], deps: ['svelte', '@sveltejs/kit'] },
  { name: 'Angular', words: ['angular'], deps: ['@angular/core'] },
  { name: 'Vite', words: ['vite', 'vitejs'], deps: ['vite'] },
  { name: 'Tailwind CSS', words: ['tailwind', 'tailwindcss', 'tailwind css'], deps: ['tailwindcss'] },
  { name: 'Three.js', words: ['threejs', 'three.js', 'three-js'], deps: ['three'] },
  { name: 'React Three Fiber', words: ['react-three-fiber', 'r3f'], deps: ['@react-three/fiber'] },
  { name: 'WebGL', words: ['webgl', 'webgl2'] },
  { name: 'WebAssembly', words: ['webassembly', 'wasm'], deps: ['wasm-bindgen'] },
  { name: 'Node.js', words: ['nodejs', 'node.js', 'node-js'] },
  { name: 'Express', words: ['express', 'expressjs'], deps: ['express'] },
  { name: 'Fastify', words: ['fastify'], deps: ['fastify'] },
  { name: 'Electron', words: ['electron'], deps: ['electron'] },
  { name: 'Tauri', words: ['tauri', 'tauri-app'], deps: ['@tauri-apps/api', 'tauri'] },
  { name: 'Prisma', words: ['prisma'], deps: ['prisma', '@prisma/client'] },
  { name: 'PostgreSQL', words: ['postgresql', 'postgres'], deps: ['pg', 'psycopg2', 'psycopg', 'psycopg2-binary', 'asyncpg'] },
  { name: 'pgvector', words: ['pgvector'], deps: ['pgvector'] },
  { name: 'SQLite', words: ['sqlite', 'sqlite3'], deps: ['better-sqlite3', 'sqlite3'] },
  { name: 'MongoDB', words: ['mongodb', 'mongo'], deps: ['mongodb', 'mongoose', 'pymongo'] },
  { name: 'Redis', words: ['redis'], deps: ['redis', 'ioredis'] },
  { name: 'BullMQ', words: ['bullmq'], deps: ['bullmq'] },
  { name: 'Supabase', words: ['supabase'], deps: ['@supabase/supabase-js', 'supabase'] },
  { name: 'Firebase', words: ['firebase'], deps: ['firebase', 'firebase-admin'] },
  { name: 'GraphQL', words: ['graphql'], deps: ['graphql'] },
  { name: 'Docker', words: ['docker', 'docker-compose'] },
  { name: 'Kubernetes', words: ['kubernetes', 'k8s'] },
  { name: 'Cloudflare Workers', words: ['cloudflare-workers', 'cloudflare workers'], deps: ['wrangler'] },
  { name: 'AWS', words: ['aws', 'amazon-web-services'], deps: ['boto3', 'aws-sdk'] },
  { name: 'Django', words: ['django'], deps: ['django'] },
  { name: 'Flask', words: ['flask'], deps: ['flask'] },
  { name: 'FastAPI', words: ['fastapi'], deps: ['fastapi'] },
  { name: 'PyTorch', words: ['pytorch', 'torch'], deps: ['torch', 'pytorch', 'torchvision', 'torchaudio'] },
  { name: 'TensorFlow', words: ['tensorflow'], deps: ['tensorflow', 'tensorflow-cpu', '@tensorflow/tfjs'] },
  { name: 'Keras', words: ['keras'], deps: ['keras'] },
  { name: 'scikit-learn', words: ['scikit-learn', 'sklearn'], deps: ['scikit-learn', 'sklearn'] },
  { name: 'NumPy', words: ['numpy'], deps: ['numpy'] },
  { name: 'pandas', words: ['pandas'], deps: ['pandas'] },
  { name: 'SciPy', words: ['scipy'], deps: ['scipy'] },
  { name: 'Matplotlib', words: ['matplotlib'], deps: ['matplotlib'] },
  { name: 'OpenCV', words: ['opencv', 'opencv-python'], deps: ['opencv-python', 'opencv-python-headless', 'opencv-contrib-python'] },
  { name: 'Hugging Face Transformers', words: ['transformers', 'huggingface', 'hugging-face'], deps: ['transformers'] },
  { name: 'LangChain', words: ['langchain'], deps: ['langchain', 'langchain-core', '@langchain/core'] },
  { name: 'OpenAI API', words: ['openai'], deps: ['openai'] },
  { name: 'Anthropic API', words: ['anthropic', 'claude'], deps: ['anthropic', '@anthropic-ai/sdk'] },
  { name: 'Ollama', words: ['ollama'], deps: ['ollama'] },
  { name: 'Whisper', words: ['whisper', 'openai-whisper'], deps: ['openai-whisper', 'faster-whisper'] },
  { name: 'librosa', words: ['librosa'], deps: ['librosa'] },
  { name: 'Numba', words: ['numba'], deps: ['numba'] },
  { name: 'MuJoCo', words: ['mujoco'], deps: ['mujoco'] },
  { name: 'Brian2', words: ['brian2'], deps: ['brian2'] },
  { name: 'Stockfish', words: ['stockfish'] },
  { name: 'Unity', words: ['unity', 'unity3d', 'unity-3d'] },
  { name: 'Godot', words: ['godot', 'godot-engine'] },
  { name: 'Bevy', words: ['bevy'], deps: ['bevy'] },
  { name: 'egui', words: ['egui'], deps: ['egui', 'eframe'] },
  { name: 'Dear ImGui', words: ['imgui', 'dear-imgui'] },
  { name: 'Metal', words: ['metal'] },
  { name: 'pybind11', words: ['pybind11'], deps: ['pybind11'] },
  { name: 'SwiftUI', words: ['swiftui'] },
  { name: 'SwiftData', words: ['swiftdata'] },
  { name: 'WidgetKit', words: ['widgetkit'] },
  { name: 'Jetpack Compose', words: ['jetpack-compose', 'jetpack compose'] },
  { name: 'Flutter', words: ['flutter'] },
  { name: 'JavaFX', words: ['javafx'], deps: ['javafx-controls', 'javafx-fxml', 'org.openjfx'] },
  { name: 'Spring Boot', words: ['spring-boot', 'spring boot'], deps: ['spring-boot-starter', 'spring-boot-starter-web'] },
  { name: '.NET', words: ['dotnet', '.net'] },
  { name: 'GitHub Actions', words: ['github-actions'] },
  { name: 'GitHub Pages', words: ['github-pages'] },
  { name: 'Rapier', words: ['rapier'], deps: ['@dimforge/rapier3d-compat', '@dimforge/rapier3d', 'rapier3d'] },
  { name: 'GSAP', words: ['gsap'], deps: ['gsap'] },
  { name: 'Zustand', words: ['zustand'], deps: ['zustand'] },
  { name: 'Playwright', words: ['playwright'], deps: ['playwright', '@playwright/test'] },
  { name: 'Selenium', words: ['selenium'], deps: ['selenium'] },
  { name: 'BeautifulSoup', words: ['beautifulsoup', 'bs4'], deps: ['beautifulsoup4', 'bs4'] },
  { name: 'Streamlit', words: ['streamlit'], deps: ['streamlit'] },
  { name: 'Jupyter', words: ['jupyter', 'jupyter-notebook'], deps: ['jupyter', 'notebook', 'jupyterlab'] },
  { name: 'RISC-V', words: ['risc-v', 'riscv'] },
  { name: 'Verilog', words: ['verilog'] },
  { name: 'FFmpeg', words: ['ffmpeg'], deps: ['ffmpeg-python', 'fluent-ffmpeg'] },
]

const BY_WORD = new Map<string, string>()
const BY_DEP = new Map<string, string>()
for (const t of TECH) {
  for (const w of t.words) BY_WORD.set(w.toLowerCase(), t.name)
  for (const d of t.deps ?? []) BY_DEP.set(d.toLowerCase(), t.name)
}

/** Languages GitHub's linguist reports that are not worth naming as a technology. */
const NOT_A_TECH = new Set(['makefile', 'dockerfile', 'shell', 'batchfile', 'powershell', 'procfile', 'cmake', 'nix', 'hcl', 'scss', 'less', 'mdx', 'roff', 'tex', 'jinja', 'handlebars', 'ejs', 'starlark', 'just', 'hlsl', 'shaderlab', 'glsl', 'metal', 'objective-c++', 'inno setup', 'nsis', 'awk', 'vim script', 'emacs lisp'])

export interface TechEvidence {
  languages: { name: string; share: number }[]
  topics: string[]
  /** Package names from the root manifests. */
  dependencies: string[]
  /** The README's tech-stack section, as plain text. */
  stack: string
}

/** The technologies the repository itself names, in a stable order: languages first (largest share), then the rest by name. */
export function technologies(e: TechEvidence): string[] {
  const out = new Set<string>()
  for (const l of e.languages) if (l.share >= 0.02 && !NOT_A_TECH.has(l.name.toLowerCase())) out.add(l.name)
  const rest = new Set<string>()
  for (const t of e.topics) { const hit = BY_WORD.get(t.toLowerCase()); if (hit) rest.add(hit) }
  for (const d of e.dependencies) { const hit = BY_DEP.get(d.toLowerCase()); if (hit) rest.add(hit) }
  if (e.stack) {
    const words = e.stack.toLowerCase()
    for (const [w, name] of BY_WORD) {
      if (w.length < 3) continue
      const at = new RegExp(`(^|[^a-z0-9+#.-])${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^a-z0-9+#-])`).test(words)
      if (at) rest.add(name)
    }
  }
  const keys = new Set([...out].map(techKey))
  return [...out, ...[...rest].filter((n) => !keys.has(techKey(n))).sort((a, b) => a.localeCompare(b))].slice(0, 24)
}

/** Package names from a root manifest's text, by file name. Only names: versions and anything else are ignored. */
export function manifestDependencies(file: string, text: string): string[] {
  const name = file.toLowerCase()
  const t = text.slice(0, 256 * 1024)
  try {
    if (name === 'package.json' || name === 'composer.json') {
      const j = JSON.parse(t) as Record<string, Record<string, string> | undefined>
      return Object.keys({ ...j.dependencies, ...j.devDependencies, ...j.peerDependencies, ...j.require })
    }
  } catch {
    return []
  }
  if (name === 'requirements.txt') return t.split('\n').map((l) => /^\s*([A-Za-z0-9][\w.-]*)/.exec(l.replace(/#.*/, ''))?.[1] ?? '').filter(Boolean)
  if (name === 'pyproject.toml') {
    const names = new Set<string>()
    for (const m of t.matchAll(/^\s*["']([A-Za-z0-9][\w.-]*)\s*(?:\[[^\]]*\])?\s*(?:[<>=!~;@ ][^"']*)?["']\s*,?\s*$/gm)) names.add(m[1])
    for (const m of t.matchAll(/\[tool\.poetry\.(?:dev-)?dependencies\]([\s\S]*?)(?=\n\[|$)/g)) for (const k of m[1].matchAll(/^\s*([A-Za-z0-9][\w.-]*)\s*=/gm)) names.add(k[1])
    names.delete('python')
    return [...names]
  }
  if (name === 'cargo.toml') {
    const names: string[] = []
    for (const m of t.matchAll(/\[(?:workspace\.)?(?:dev-)?dependencies\]([\s\S]*?)(?=\n\[|$)/g)) for (const k of m[1].matchAll(/^\s*([A-Za-z0-9][\w-]*)\s*=/gm)) names.push(k[1])
    return names
  }
  if (name === 'go.mod') return [...t.matchAll(/^\s*(?:require\s+)?([a-z0-9.-]+\.[a-z]+\/[^\s]+)\s+v/gm)].map((m) => m[1].split('/').pop()!)
  if (name === 'package.swift') return [...t.matchAll(/\.package\(\s*(?:name:\s*"[^"]*",\s*)?url:\s*"[^"]*\/([\w.-]+?)(?:\.git)?"/g)].map((m) => m[1])
  if (name === 'pubspec.yaml') {
    const deps = /^dependencies:\n((?:[ \t]+.*\n?)*)/m.exec(t)?.[1] ?? ''
    return [...deps.matchAll(/^[ \t]{2}([a-z0-9_]+):/gm)].map((m) => m[1])
  }
  if (name === 'pom.xml') return [...t.matchAll(/<artifactId>([^<]+)<\/artifactId>/g)].map((m) => m[1].trim())
  if (name === 'build.gradle' || name === 'build.gradle.kts') return [...t.matchAll(/["']([\w.-]+):([\w.-]+)(?::[^"']*)?["']/g)].map((m) => m[2])
  if (name === 'gemfile') return [...t.matchAll(/^\s*gem\s+["']([\w-]+)["']/gm)].map((m) => m[1])
  return []
}

/** The manifests worth reading at a repository's root. */
export const MANIFESTS = ['package.json', 'requirements.txt', 'pyproject.toml', 'Cargo.toml', 'go.mod', 'Package.swift', 'pubspec.yaml', 'pom.xml', 'build.gradle', 'build.gradle.kts', 'Gemfile', 'composer.json']

/* ---- the group ---------------------------------------------------------- */

/**
 * THE RULE TABLE. Each group lists the words that are evidence for it. A topic equal to one scores 3, a word of a
 * hyphenated topic 2, a technology 2, a word of the description or of the repository's name 2, a word of the README's
 * introduction 1 (each word counted once per source). The highest score wins when it reaches 3; ties go to the earlier group in PRIORITY. Below 3,
 * the primary language decides (LANGUAGE_GROUP), and without one the group is "other".
 */
export const GROUP_WORDS: Record<Exclude<CatalogGroup, 'other'>, string[]> = {
  'ai-ml': ['machine-learning', 'deep-learning', 'ml', 'ai', 'artificial-intelligence', 'llm', 'llms', 'nlp', 'computer-vision', 'neural-network', 'neural-networks', 'pytorch', 'tensorflow', 'keras', 'scikit-learn', 'transformers', 'langchain', 'openai', 'rag', 'retrieval-augmented-generation', 'reinforcement-learning', 'embeddings', 'whisper', 'ollama', 'speech-recognition', 'recommender-system', 'gpt', 'chatbot', 'generative-ai', 'diffusion', 'cnn', 'classifier', 'mcts', 'monte-carlo-tree-search', 'ai-assistant', 'on-device-ai', 'voice-assistant', 'music-information-retrieval', 'query-by-humming', 'pitch-detection', 'game-ai', 'minimax', 'opencv', 'yolo', 'agents', 'ai-agents', 'embodied-ai'],
  research: ['research', 'paper', 'thesis', 'dissertation', 'neuroscience', 'computational-neuroscience', 'scientific-computing', 'academic', 'scientific', 'connectome', 'reproduction', 'validation', 'fairness', 'study', 'benchmark', 'experiments', 'analysis', 'complex-systems'],
  games: ['game', 'games', 'gamedev', 'game-development', 'game-engine', 'unity', 'unity3d', 'godot', 'unreal', 'simulation', 'cellular-automata', 'game-of-life', 'physics-simulation', 'puzzle', 'puzzle-games', 'board-games', 'card-games', 'arcade', 'solitaire', 'roguelike', 'survival-game', 'chess', 'alife', 'artificial-life', 'fluid-simulation', 'sph', 'html5-games', 'browser-games', 'labyrinth', 'maze'],
  mobile: ['ios', 'android', 'iphone', 'ipad', 'swiftui', 'react-native', 'expo', 'flutter', 'mobile', 'mobile-app', 'app-store', 'watchos', 'widgetkit', 'live-activities', 'jetpack-compose', 'phone', 'phones', 'smartphone'],
  systems: ['systems', 'operating-system', 'kernel', 'compiler', 'assembler', 'cpu', 'cpu-emulator', 'emulator', 'computer-architecture', 'risc-v', 'verilog', 'embedded', 'concurrency', 'multithreading', 'multithreaded', 'low-level', 'networking', 'vpn', 'distributed-systems', 'matching-engine', 'logic-simulator', 'digital-logic'],
  data: ['data-engineering', 'etl', 'elt', 'data-pipeline', 'pipeline', 'airflow', 'spark', 'kafka', 'dbt', 'data-warehouse', 'analytics', 'big-data', 'scraping', 'web-scraping', 'dataset', 'datasets', 'data-analysis', 'data-science', 'pandas', 'jupyter'],
  devtools: ['developer-tools', 'devtools', 'cli', 'command-line', 'sdk', 'library', 'vscode', 'vscode-extension', 'plugin', 'homebrew', 'linter', 'productivity', 'tooling', 'file-converter', 'desktop-app', 'radial-menu', 'automation', 'self-hosted', 'cms'],
  web: ['web', 'website', 'webapp', 'web-app', 'frontend', 'nextjs', 'react', 'vue', 'svelte', 'angular', 'html5', 'css', 'tailwind', 'landing-page', 'portfolio', 'developer-portfolio', 'threejs', 'webgl', 'github-pages', 'django', 'flask', 'express', 'seo', 'seo-audit', 'technical-seo', 'seo-tools', 'web-crawler', 'opennext', 'cloudflare-workers', 'scroll-animation', 'interactive-portfolio', '3d-portfolio'],
  software: ['desktop', 'java', 'csharp', 'javafx', 'tauri', 'application', 'trading', 'simulator', 'order-matching'],
}

export const PRIORITY: CatalogGroup[] = ['ai-ml', 'research', 'games', 'mobile', 'systems', 'data', 'devtools', 'web', 'software', 'other']

export const LANGUAGE_GROUP: Record<string, CatalogGroup> = {
  swift: 'mobile', kotlin: 'mobile', dart: 'mobile', 'objective-c': 'mobile',
  html: 'web', css: 'web', javascript: 'web', typescript: 'web', vue: 'web', svelte: 'web', astro: 'web', php: 'web',
  rust: 'systems', c: 'systems', 'c++': 'systems', go: 'systems', assembly: 'systems', zig: 'systems',
  'jupyter notebook': 'data', r: 'data',
  python: 'software', java: 'software', 'c#': 'software', ruby: 'software', scala: 'software',
}

export interface GroupInput {
  /** The repository's name (`Conway_GameOfLife` reads as conway, game, of, life). */
  name?: string
  topics: string[]
  technologies: string[]
  description: string | null
  /** The README's introduction, plain. */
  intro: string | null
  language: string | null
}

const wordsOf = (text: string | null) => new Set((text ?? '').toLowerCase().match(/[a-z0-9+#][a-z0-9+#.-]*[a-z0-9+#]|[a-z0-9]/g) ?? [])

/** The group by the rule table above, with the scores (for the admin, which shows why). */
export function classify(input: GroupInput): { group: CatalogGroup; scores: Partial<Record<CatalogGroup, number>> } {
  const topics = new Set(input.topics.map((t) => t.toLowerCase()))
  const tokens = new Set([...topics].flatMap((t) => (t.includes('-') ? t.split('-') : [])))
  const techs = new Set(input.technologies.map((t) => t.toLowerCase().replace(/\s+/g, '-')))
  const desc = wordsOf(input.description)
  const name = wordsOf((input.name ?? '').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_.-]+/g, ' '))
  const intro = wordsOf(input.intro?.slice(0, 1500) ?? null)
  const scores: Partial<Record<CatalogGroup, number>> = {}
  for (const g of Object.keys(GROUP_WORDS) as Exclude<CatalogGroup, 'other'>[]) {
    let s = 0
    for (const w of GROUP_WORDS[g]) {
      if (topics.has(w)) s += 3
      else if (tokens.has(w)) s += 2
      if (techs.has(w)) s += 2
      if (desc.has(w) || name.has(w)) s += 2
      else if (intro.has(w)) s += 1
    }
    if (s) scores[g] = s
  }
  let best: CatalogGroup = 'other'
  let top = 0
  for (const g of PRIORITY) if ((scores[g] ?? 0) > top) { top = scores[g]!; best = g }
  if (top >= 3) return { group: best, scores }
  return { group: (input.language && LANGUAGE_GROUP[input.language.toLowerCase()]) || 'other', scores }
}

/* ---- names ------------------------------------------------------------------ */

/** `law_animations` → "Law Animations", `Conway_GameOfLife` → "Conway GameOfLife", `swapIT` stays. */
export function prettyName(name: string): string {
  return name
    .split(/[_\s-]+/)
    .filter(Boolean)
    .map((w) => (w === w.toLowerCase() ? w[0].toUpperCase() + w.slice(1) : w))
    .join(' ')
}

/**
 * The title: the README's own title when it names the project differently from the repository (the product's name,
 * e.g. "Toolbox" for swapIT), else the repository name made readable. A shouted title (all capitals) that only repeats
 * the name gives way to the name.
 */
export function titleOf(name: string, readmeHeading: string | null): string {
  const pretty = prettyName(name)
  const h = readmeHeading?.trim()
  if (!h || /^readme$/i.test(h)) return pretty
  const same = techKey(h) === techKey(name)
  if (same && h === h.toUpperCase() && /[A-Z]{3}/.test(h)) return pretty
  return h
}

/** A repository name as an address: lower case, words joined by dashes. */
export function slugify(name: string): string {
  const s = name.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 72)
  return s || 'project'
}

export const GROUP_IDS = CATALOG_GROUPS.map((g) => g.id)
