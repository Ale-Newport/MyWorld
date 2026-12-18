import { cache } from 'react'
import { revalidatePath } from 'next/cache'
import { draftMode } from 'next/headers'
import snapshot from '../../content/published/site.json' with { type: 'json' }
import { siteDocument, SCHEMA_VERSION, type SiteDocument } from '@/cms/schema'
import { migrateSiteDocument } from '@/cms/migrate'
import { validateSiteReferences } from '@/cms/references'
import { exists, head, publish, publishedRevision, readRevision, saveDraft, seed, type Head, type PublishedRevision, type RevisionMeta } from './revisions.ts'
import { SYSTEM, type Actor } from './audit.ts'
import { currentSession } from './auth/guard.ts'
import { EDITOR } from './mode.ts'
import { ValidationError } from './auth/guard.ts'
import { lightCatalog } from './catalog.ts'
import { readConfigDoc } from './github-sync/store.ts'

/* ============================================================
   SITE CONTENT ACCESS

   Public pages call loadSite(), which returns the PUBLISHED
   document. In the deployed site that is the file committed as
   content/published/site.json (the editor's Publish writes it):
   no store is read, and the pages are prerendered at build. In the
   editor it is the local store's published revision — or, for an
   administrator previewing in Draft Mode (and only after their
   session has been checked here, not just the bypass cookie), the
   DRAFT. A new editor store starts from the committed file, and a
   public request never writes to the store.

   One request reads the document ONCE: layout.generateMetadata,
   generateViewport, the layout and the page all call loadSite(),
   and /world adds publishedSite() — React's cache() makes the
   later calls share the first one's result (it lives exactly as
   long as the request, so a publish is never hidden by it). The
   published pointer is one query (revisions.publishedRevision),
   and on an isolate that has not parsed any document yet it
   brings the content along, so a cold start needs no second one.

   The document the pages get also carries `catalog`: the GitHub
   catalogue (content/published/github.json, without READMEs),
   which cms/derive.ts merges with the handcrafted projects. It is
   never stored with the document: it is attached on the way out.
   ============================================================ */

const parsed = new Map<string, SiteDocument>()

function parse(revisionId: string, content: string | null | undefined): SiteDocument {
  if (!content) throw new Error(`Site revision ${revisionId} has no content`)
  const doc = migrateSiteDocument<SiteDocument>(JSON.parse(content))
  // Keep old editor revisions from publishing the duplicate project again.
  // The experience and chapter retain their stable ids for existing links.
  if (doc.projects.some(p => p.id === 'focus' && p.slug === 'focus')) {
    doc.projects = doc.projects.filter(p => p.id !== 'focus')
    for (const node of doc.techNodes) node.evidence = node.evidence.filter(id => id !== 'focus')
    const role = doc.experience.find(e => e.id === 'focus' && e.organisation === 'Focus')
    if (role) role.organisation = 'Wyllex'
    const section = doc.journeys.projects.sections.find(s => s.id === 'focus' && s.title === 'Focus')
    if (section) section.title = 'Wyllex'
    if (doc.elements['focus.title']?.text === 'Focus') doc.elements['focus.title'].text = 'Wyllex'
  }
  // An existing editor may still have the original placeholder. Upgrade just
  // that stock record in memory, keeping draft visibility, order and edits.
  const old = doc.projects.find(p => p.id === 'gym-app' && p.title === 'Gym App'
    && p.subcategory === 'Rigged animation system' && p.assetStatus === 'placeholder'
    && p.shortDescription === 'One rigged athlete plus pose data and equipment, generating a large exercise library.'
    && !p.assets.screenshots.length && !p.liveUrl)
  const forge = snapshot.projects.find(p => p.id === 'gym-app')
  if (old && forge) {
    Object.assign(old, {
      title: forge.title, category: forge.category, subcategory: forge.subcategory,
      shortDescription: forge.shortDescription, description: forge.description, contribution: forge.contribution,
      verifiedFacts: forge.verifiedFacts, metrics: forge.metrics, technologies: forge.technologies,
      presentation: forge.presentation, assets: forge.assets, assetStatus: forge.assetStatus,
      dataStatus: forge.dataStatus, needsReplacement: forge.needsReplacement, liveUrl: forge.liveUrl,
    })
    const chapter = doc.journeys.projects.sections.find(s => s.id === 'gym' && s.title === 'Gym App')
    const updated = snapshot.journeys.projects.sections.find(s => s.id === 'gym')
    if (chapter && updated) Object.assign(chapter, { title: updated.title, label: updated.label, subtitle: updated.subtitle })
    const three = doc.techNodes.find(n => n.id === 'threejs')
    if (three) three.evidence = three.evidence.filter(id => id !== old.id)
  }
  if (parsed.size > 20) parsed.delete(parsed.keys().next().value!)
  parsed.set(revisionId, doc)
  return doc
}

async function documentOf(revisionId: string, content?: string | null): Promise<SiteDocument> {
  const hit = parsed.get(revisionId)
  if (hit) return hit
  // `content` is undefined when it was not read along with the pointer.
  return parse(revisionId, content !== undefined ? content : (await readRevision(revisionId))?.content)
}

/** The document with the GitHub catalogue attached (a copy: cached documents are never changed). */
const attached = new WeakMap<SiteDocument, SiteDocument>()
function withCatalog(doc: SiteDocument): SiteDocument {
  let copy = attached.get(doc)
  if (!copy) {
    copy = { ...doc, catalog: lightCatalog() } as SiteDocument
    attached.set(doc, copy)
  }
  return copy
}

// The editor can keep a cached import of github.json across local publishes.
// Read its saved selections on each request. Production still uses the built file.
async function editorDocument(doc: SiteDocument): Promise<SiteDocument> {
  const { config, revision } = await readConfigDoc()
  const catalog = lightCatalog()
  if (!revision || !catalog) return withCatalog(doc)
  return { ...doc, catalog: { ...catalog, placements: config.placements } } as SiteDocument
}

/** What the repository publishes: content/published/site.json, written by the editor's Publish. */
let seedCache: SiteDocument | null = null
const seedDoc = () => (seedCache ??= migrateSiteDocument<SiteDocument>(structuredClone(snapshot)))

/** The published revision, one query. An isolate that has parsed nothing yet reads the content in the same query. */
async function readPublishedSite(): Promise<{ doc: SiteDocument; revision: RevisionMeta | null }> {
  const found: PublishedRevision | null = await publishedRevision('site', { content: parsed.size === 0 })
  if (!found) return { doc: seedDoc(), revision: null }
  const { content, ...revision } = found
  return { doc: await documentOf(revision.id, content), revision }
}

export const publishedSite = cache(async (): Promise<{ doc: SiteDocument; revision: RevisionMeta | null }> => {
  // The deployed site is the committed file, with no store to read or to break.
  if (!EDITOR) return { doc: withCatalog(seedDoc()), revision: null }
  try {
    const { doc, revision } = await readPublishedSite()
    return { doc: await editorDocument(doc), revision }
  } catch (error) {
    // A broken store must not take the public site down: fall back to the migrated seed.
    console.error('[site] could not read the published document; serving the seed', error)
    return { doc: withCatalog(seedDoc()), revision: null }
  }
})

/** The editor's starting point. Seeds the store on first use (an authenticated action). */
export async function draftSite(actor: Actor = SYSTEM): Promise<{ doc: SiteDocument; head: Head }> {
  if (!(await exists('site'))) {
    await seed('site', 'site', { content: JSON.stringify(seedDoc()), schemaVersion: SCHEMA_VERSION, message: 'Migrated the content that shipped in src/content (schema v1)', actor })
  }
  const current = await head('site')
  return { doc: await documentOf(current.draft!.id), head: current }
}

/** For public pages: published, or the draft for a signed-in administrator in Draft Mode. */
export const loadSite = cache(async (): Promise<{ doc: SiteDocument; preview: boolean }> => {
  // Reading Draft Mode makes a page dynamic: only the editor does.
  if (!EDITOR) return { doc: (await publishedSite()).doc, preview: false }
  let preview = false
  try {
    preview = (await draftMode()).isEnabled
  } catch {
    preview = false
  }
  if (preview && (await currentSession())) return { doc: await editorDocument((await draftSite()).doc), preview: true }
  return { doc: (await publishedSite()).doc, preview: false }
})

export function validateSite(input: unknown): SiteDocument {
  const result = siteDocument.safeParse(migrateSiteDocument(input))
  if (!result.success) {
    const issues = result.error.issues.slice(0, 50).map((i) => ({ path: i.path.join('.'), message: i.message }))
    throw new ValidationError(`The document has ${result.error.issues.length} problem(s): ${issues.slice(0, 3).map((i) => `${i.path}: ${i.message}`).join('; ')}`, issues)
  }
  const problems = validateSiteReferences(result.data)
  if (problems.length) throw new ValidationError(`The document has ${problems.length} broken reference(s): ${problems.slice(0, 3).map((p) => p.message).join('; ')}`, problems)
  return result.data
}

export async function saveSiteDraft({ base, doc, message, actor, force }: { base: string | null; doc: unknown; message?: string; actor: Actor; force?: boolean }) {
  const valid = validateSite(doc)
  await draftSite(actor)
  return saveDraft('site', { base, content: JSON.stringify(valid), schemaVersion: SCHEMA_VERSION, message, actor, force })
}

export async function publishSite({ revisionId, actor }: { revisionId?: string; actor: Actor }) {
  await draftSite(actor)
  const rev = await publish('site', {
    revisionId,
    actor,
    validate: (r) => {
      if (!r.content) throw new ValidationError('That revision has no content.')
      validateSite(JSON.parse(r.content))
    },
  })
  // Every page reads the document: regenerate them on their next visit.
  revalidatePath('/', 'layout')
  return rev
}
