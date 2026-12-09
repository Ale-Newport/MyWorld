import { adminApi, json } from '@/server/auth/guard'
import { audit } from '@/server/audit'
import { publishedCatalog } from '@/server/catalog'
import { parseConfig } from '@/server/github-sync/config'
import { saveConfigDoc } from '@/server/github-sync/store'
import { syncStatus } from '@/server/github-sync/status'
import { applySettings } from '@/server/github-sync/sync'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/* ============================================================
   THE GITHUB SYNCHRONISATION, FOR THE ADMIN (server/github-sync)

   GET: the status page — the account, the connection, publishing,
   the scheduler, the totals, every repository with what GitHub says
   and what is shown, the run history. Reads the store only.

   PUT: { config, base, force? } — the settings (rules, automatic
   sync and its frequency, per repository: include/exclude, featured,
   hidden, overrides; the custom order), saved as a new revision of
   the `github` document and in force at once: the catalogue is
   rebuilt from the stored snapshot and published when it changed
   (no GitHub request). `base` is the revision the admin read;
   someone else's save since is a 409 unless `force`.
   ============================================================ */

export const GET = adminApi(async () => json(await syncStatus({ previous: publishedCatalog() })))

export const PUT = adminApi(async (req, { actor }) => {
  const body = (await req.json().catch(() => null)) as { config?: unknown; base?: unknown; force?: unknown; message?: unknown } | null
  const config = parseConfig(body?.config)
  const message = typeof body?.message === 'string' && body.message.trim() ? body.message.trim().slice(0, 200) : 'GitHub synchronisation settings changed'
  const revision = await saveConfigDoc(config, { base: typeof body?.base === 'string' ? body.base : null, force: body?.force === true, actor, message })
  await audit(actor, 'github.settings', { docId: 'github', revisionId: revision, detail: message })
  const applied = await applySettings({ actor })
  return json({ applied, status: await syncStatus({ previous: publishedCatalog() }) })
})
