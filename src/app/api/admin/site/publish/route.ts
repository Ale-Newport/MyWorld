import { adminApi, json, problem } from '@/server/auth/guard'
import { EDITOR } from '@/server/mode'
import { publishSettings } from '@/server/github'
import type { LiveSettings } from '@/cms/liveSettings'
import { audit } from '@/server/audit'

export const runtime = 'nodejs'

/* Editor: validate and publish the current draft (or a named revision), then
   write it into the repository (content/published/site.json) and push it.
   Deployed site: only the site settings and the home opening can change. */
export const POST = adminApi(async (req, { actor }) => {
  const body = (await req.json().catch(() => ({}))) as { revision?: string; doc?: LiveSettings }
  if (!EDITOR) {
    if (!body.doc || (body.doc.settings === undefined && body.doc.opening === undefined)) return problem(400, 'Send settings or an opening style to publish.')
    const result = await publishSettings(body.doc, actor.name ?? 'the admin')
    await audit(actor, 'site.publish', { docId: 'site', detail: `settings committed ${result.commit.slice(0, 7)}` })
    return json({ commit: result.commit, url: result.url })
  }
  const { publishSiteWithGit } = await import('@/server/publish')
  return json(await publishSiteWithGit({ revisionId: body.revision, actor }))
})
