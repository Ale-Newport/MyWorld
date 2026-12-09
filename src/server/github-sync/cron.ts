import { createHash, timingSafeEqual } from 'node:crypto'
import { env } from '../env.ts'
import { SYSTEM } from '../audit.ts'
import { applySettings, isDue, nextRunAt, runSync, type SyncOptions } from './sync.ts'
import { readConfigDoc, readState, updateState } from './store.ts'

/* ============================================================
   THE SCHEDULER'S DOOR (worker.ts → /api/internal/github-sync)

   Cloudflare's Cron Trigger calls the Worker's `scheduled` handler
   every hour; worker.ts turns that into ONE request to this route,
   through the app's own handler (it never leaves the Worker), with
   `Authorization: Bearer <CRON_SECRET>`. Anything else — no secret
   configured, no header, a wrong one — is refused before anything
   is read (other methods: 405, by Next.js).

   Each authorised call is recorded (the admin shows when the
   scheduler last asked: the proof that it runs). Then settings that
   changed while a run was busy are applied, and a sync runs when
   one is due by the admin's frequency (or the last one stopped
   early).
   ============================================================ */

/** Equal secrets, compared in constant time (hashes first, so a length never leaks either). */
export function sameSecret(given: string, expected: string): boolean {
  const a = createHash('sha256').update(given).digest()
  const b = createHash('sha256').update(expected).digest()
  return timingSafeEqual(a, b)
}

const answer = (body: unknown, status = 200) => Response.json(body, { status, headers: { 'cache-control': 'no-store' } })

/** `sync` lets tests give the run its client and publisher; the route passes nothing. */
export async function cronRequest(req: Request, sync: Partial<SyncOptions> = {}): Promise<Response> {
  const secret = env('CRON_SECRET')
  if (!secret || secret.length < 32) return answer({ error: 'The scheduler is not configured.' }, 503)
  const header = req.headers.get('authorization') ?? ''
  const given = header.startsWith('Bearer ') ? header.slice(7) : ''
  if (!given || !sameSecret(given, secret)) return answer({ error: 'Not authorised.' }, 401)

  const at = Date.now()
  const state = await updateState({ lastScheduledCallAt: at })
  const { config } = await readConfigDoc()
  let applied: string | null = null
  if (state.rebuildWanted) applied = (await applySettings({ actor: SYSTEM, publisher: sync.publisher, handcrafted: sync.handcrafted, login: sync.login })).published
  if (!isDue(state, config, at)) return answer({ ran: false, applied, next: nextRunAt(state, config, at) })
  const outcome = await runSync({ ...sync, trigger: 'schedule', actor: SYSTEM })
  const after = await readState()
  return answer({
    ran: outcome.status !== 'busy',
    status: outcome.status,
    ...(outcome.status !== 'busy' ? { published: outcome.published, error: outcome.error } : {}),
    applied,
    next: nextRunAt(after, config, Date.now()),
  })
}
