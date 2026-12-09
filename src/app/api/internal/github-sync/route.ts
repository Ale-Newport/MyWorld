import { cronRequest } from '@/server/github-sync/cron'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/* The scheduler's door: only POST, only with the CRON_SECRET (server/github-sync/cron.ts). Every other method is 405. */
export function POST(req: Request) {
  return cronRequest(req)
}
