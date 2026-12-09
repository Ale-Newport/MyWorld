import fs from 'node:fs/promises'
import path from 'node:path'
import type { PublishedCatalog } from '../../cms/catalog.ts'
import { commitFile, githubTarget, readRepoFile } from '../github.ts'

/* ============================================================
   WHERE THE CATALOGUE GOES

   The public site is built from the repository, so publishing the
   catalogue means changing content/published/github.json:

   · deployed (Cloudflare): a commit through GitHub's contents API,
     with the same GITHUB_TOKEN / GITHUB_REPO / GITHUB_BRANCH the
     admin's Settings already publish with. Workers Builds rebuilds
     from the commit, so the site shows it a few minutes later.
   · the editor (this machine): the file is written in the checkout;
     it goes live with your next commit and push.

   Only a catalogue that differs from the published one (ignoring
   its date) is written: an unchanged account makes no commit and
   no rebuild.
   ============================================================ */

export const CATALOG_FILE = 'content/published/github.json'

export interface Publisher {
  /** Where it publishes, for the admin. */
  readonly target: string
  readonly configured: boolean
  /** The catalogue as published now, or null when there is none. */
  read(): Promise<PublishedCatalog | null>
  /** Writes the catalogue text; says how and where. */
  write(text: string, message: string): Promise<{ how: 'committed' | 'written'; to: string }>
}

export class NotConfiguredError extends Error {
  name = 'NotConfiguredError'
}

const parse = (text: string | null | undefined): PublishedCatalog | null => {
  if (!text) return null
  try {
    const data = JSON.parse(text) as PublishedCatalog
    return data && Array.isArray(data.repos) ? data : null
  } catch {
    return null
  }
}

/** The deployed site's: a commit to the repository the site is built from. */
export function githubPublisher(): Publisher {
  const target = githubTarget()
  let sha: string | null = null
  return {
    target: target ? `${CATALOG_FILE} on GitHub (${target})` : 'GitHub (not configured: set GITHUB_TOKEN and GITHUB_REPO)',
    configured: !!target,
    async read() {
      if (!target) return null
      const file = await readRepoFile(CATALOG_FILE)
      sha = file?.sha ?? null
      return parse(file?.text)
    },
    async write(text, message) {
      if (!target) throw new NotConfiguredError('Publishing needs the GITHUB_TOKEN and GITHUB_REPO settings on the Worker (the same ones Settings publishes with).')
      const { url } = await commitFile({ path: CATALOG_FILE, content: text, message, sha })
      return { how: 'committed', to: url }
    },
  }
}

/** The editor's: the file in this checkout (or `file`, for tests). */
export function filePublisher(file: string): Publisher {
  return {
    target: file,
    configured: true,
    async read() {
      return parse(await fs.readFile(file, 'utf8').catch(() => null))
    },
    async write(text) {
      await fs.mkdir(path.dirname(file), { recursive: true })
      // Written next to it and renamed: the dev server never reads half a file.
      const temp = `${file}.${process.pid}.tmp`
      await fs.writeFile(temp, text)
      await fs.rename(temp, file)
      return { how: 'written', to: file }
    },
  }
}

/** Two catalogues with the same content (their dates aside). */
export function sameCatalog(a: PublishedCatalog | null, b: PublishedCatalog | null): boolean {
  if (!a || !b) return a === b
  const canon = (v: unknown): unknown => (Array.isArray(v) ? v.map(canon) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, canon((v as Record<string, unknown>)[k])])) : v)
  return JSON.stringify(canon({ ...a, syncedAt: null })) === JSON.stringify(canon({ ...b, syncedAt: null }))
}
