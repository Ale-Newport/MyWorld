import { adminApi, json, problem } from '@/server/auth/guard'
import { publishedCatalog } from '@/server/catalog'
import { syncStatus } from '@/server/github-sync/status'
import { runSync } from '@/server/github-sync/sync'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/* Sync now: one run, started by an admin, answered when it ends (at most about two minutes: a longer one stops early,
   keeps what it read, and the next run goes on). Refused while another run holds the lease. */
export const POST = adminApi(async (_req, { actor }) => {
  const outcome = await runSync({ trigger: 'manual', actor, budgetMs: 2 * 60_000 })
  if (outcome.status === 'busy') return problem(409, 'A synchronisation is already running. Wait for it to finish, then look again.')
  return json({ outcome, status: await syncStatus({ previous: publishedCatalog() }) })
})
