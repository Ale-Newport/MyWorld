'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { ProjectLists } from './ProjectLists'
import { api, AdminError } from '../api'
import { Icon } from '../ui/icons'
import { Dialog, Loading, Notice, PageHeader, Panel, Segmented, Switch } from '../ui/kit'
import { ACCEPT, uploadImage } from '../blog/upload'
import type { SyncStatus, RepoView } from '@/server/github-sync/status'
import type { RepoOverrides, RepoSettings, SyncConfig } from '@/server/github-sync/config'
import type { RunRecord } from '@/server/github-sync/store'

/* ============================================================
   GITHUB PROJECTS, IN THE ADMIN

   The daily synchronisation of the public repositories of the
   GitHub account (server/github-sync): how it stands (connection,
   last and next sync, totals, every run), Sync now, automatic sync
   and its frequency, the rules that decide which repositories are
   projects, and per repository: include or exclude, featured,
   hidden, the order, and overrides of what GitHub says — each one
   can be restored to GitHub's value. Every change is saved as a
   new version of the settings and is in force at once: the
   catalogue is rebuilt and published (a commit on the deployed
   site) without asking GitHub again.
   ============================================================ */

type Status = SyncStatus

const FREQUENCIES = [6, 12, 24, 48, 72, 168]
const FILTERS = ['all', 'published', 'hidden', 'excluded', 'pending', 'gone'] as const
type Filter = (typeof FILTERS)[number]

const when = (at: number | null | undefined) => (at ? new Date(at).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—')
function ago(at: number | null | undefined) {
  if (!at) return ''
  const s = Math.round((Date.now() - at) / 1000)
  const future = s < 0
  const a = Math.abs(s)
  const text = a < 90 ? `${a} s` : a < 5400 ? `${Math.round(a / 60)} min` : a < 129600 ? `${Math.round(a / 3600)} h` : `${Math.round(a / 86400)} days`
  return future ? `in ${text}` : `${text} ago`
}
const plural = (n: number, w: string) => `${n} ${n === 1 ? w : /[^aeiou]y$/.test(w) ? `${w.slice(0, -1)}ies` : `${w}s`}`

const STATUS_TONE: Record<string, string> = { published: 'ok', hidden: 'accent', excluded: 'default', pending: 'warn', gone: 'danger' }
const RUN_TONE: Record<string, string> = { success: 'ok', partial: 'warn', failed: 'danger', running: 'accent' }
const TRIGGER: Record<string, string> = { schedule: 'Scheduled', manual: 'Sync now', config: 'Settings' }
const PUBLISHED: Record<string, string> = { committed: 'Committed', written: 'Written', unchanged: 'Unchanged', failed: 'Not published', 'not-configured': 'Not configured', skipped: '—', queued: 'Queued' }

export function GitHubAdmin() {
  const [status, setStatus] = useState<Status | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [message, setMessage] = useState<{ tone: 'ok' | 'warn' | 'danger' | 'info'; text: string } | null>(null)
  const [editing, setEditing] = useState<number | null>(null)
  const [filter, setFilter] = useState<Filter>('all')
  const [query, setQuery] = useState('')

  const load = useCallback(() => api<Status>('/api/admin/github-sync').then((next) => { setStatus(next); setError(null) }, (e: Error) => setError(e.message)), [])
  useEffect(() => {
    let live = true
    api<Status>('/api/admin/github-sync').then((next) => { if (live) setStatus(next) }, (e: Error) => { if (live) setError(e.message) })
    return () => { live = false }
  }, [])

  /** Saves the whole settings (they are small), from the version this page read. */
  const save = async (config: SyncConfig, what: string) => {
    if (!status) return false
    setBusy('Saving…')
    setMessage(null)
    try {
      const r = await api<{ applied: { published: string; error: string | null; queued: boolean }; status: Status }>('/api/admin/github-sync', { method: 'PUT', json: { config, base: status.revision, message: what } })
      setStatus(r.status)
      const a = r.applied
      setMessage(a.error
        ? { tone: 'warn', text: `Saved. ${a.error}` }
        : a.queued
          ? { tone: 'info', text: 'Saved. A sync is running: it publishes the change when it ends.' }
          : { tone: 'ok', text: `Saved. ${a.published === 'committed' ? 'The catalogue was committed: the site shows it after the next deploy (a few minutes).' : a.published === 'written' ? 'content/published/github.json was rewritten in this checkout.' : 'The published catalogue did not need to change.'}` })
      return true
    } catch (e) {
      if (e instanceof AdminError && e.status === 409) setMessage({ tone: 'danger', text: 'The settings were changed in another tab or by someone else since this page was opened. Reload and make the change again.' })
      else setMessage({ tone: 'danger', text: (e as Error).message })
      return false
    } finally {
      setBusy(null)
    }
  }

  const syncNow = async () => {
    setBusy('Synchronising with GitHub…')
    setMessage(null)
    try {
      const r = await api<{ outcome: { status: string; published: string; error: string | null; summary: RunRecord['summary'] }; status: Status }>('/api/admin/github-sync/run', { method: 'POST' })
      setStatus(r.status)
      const o = r.outcome
      setMessage({
        tone: o.status === 'success' ? 'ok' : o.status === 'partial' ? 'warn' : 'danger',
        text: `${o.status === 'success' ? 'Synchronised.' : o.status === 'partial' ? 'Synchronised in part.' : 'The sync failed.'} ${summaryText(o.summary)}${o.error ? ` ${o.error}` : ''}`,
      })
    } catch (e) {
      setMessage({ tone: 'danger', text: (e as Error).message })
      void load()
    } finally {
      setBusy(null)
    }
  }

  const repos = useMemo(() => {
    if (!status) return []
    const q = query.trim().toLowerCase()
    return status.repos.filter((r) => (filter === 'all' || r.verdict.status === filter) && (!q || `${r.meta.name} ${r.meta.description ?? ''} ${r.verdict.shown?.title ?? ''} ${r.meta.topics.join(' ')}`.toLowerCase().includes(q)))
  }, [status, filter, query])

  if (!status) {
    return (
      <main className="a-page">
        <PageHeader eyebrow="Content" title="GitHub projects" />
        {error ? <Notice tone="danger">The synchronisation’s status could not be read: {error}</Notice> : <Loading label="Reading the synchronisation…" />}
      </main>
    )
  }

  const s = status
  const config = s.config
  const counts = Object.fromEntries(FILTERS.map((f) => [f, f === 'all' ? s.repos.length : s.repos.filter((r) => r.verdict.status === f).length])) as Record<Filter, number>
  const editingRepo = editing === null ? null : s.repos.find((r) => r.meta.id === editing) ?? null
  // The projects made from repositories, in the order the site lists them.
  const ownPages = s.repos.filter((r) => (r.verdict.status === 'published' || r.verdict.status === 'hidden') && !r.verdict.linkedTo)

  const move = (id: number, by: -1 | 1) => {
    const ids = ownPages.map((r) => r.meta.id)
    const i = ids.indexOf(id)
    const j = i + by
    if (i < 0 || j < 0 || j >= ids.length) return
    ;[ids[i], ids[j]] = [ids[j], ids[i]]
    void save({ ...config, order: ids }, 'GitHub projects reordered')
  }

  return (
    <main className="a-page">
      <PageHeader
        eyebrow="Content"
        title="GitHub projects"
        description={<>Every public repository of <a href={s.account.url} target="_blank" rel="noreferrer">{s.account.login}</a> on GitHub, read once a day and shown on the site as a project — or, when a handcrafted project already describes it, lending that project its facts (stars, languages, release).</>}
        actions={<div className="a-publishbar">
          {busy && <span className="badge" role="status">{busy}</span>}
          <a className="btn" href={s.account.url} target="_blank" rel="noreferrer">GitHub <Icon name="external" size={14} /></a>
          <button type="button" className="btn btn-primary" disabled={!!busy || !!s.running} onClick={() => void syncNow()}>{s.running ? 'Sync running…' : 'Sync now'}</button>
        </div>}
      />
      {/* minmax(0, 1fr): the wide tables scroll inside their panels instead of widening the page on a phone. */}
      <div className="stack" style={{ gridTemplateColumns: 'minmax(0, 1fr)' }}>
        {message && <Notice tone={message.tone}>{message.text}</Notice>}
        {s.mode === 'editor' && <Notice tone="info">This is the editor on your machine, with its own database. A sync here writes <code>content/published/github.json</code> in this checkout: it reaches the site with your next commit and push. The deployed admin synchronises on its own schedule.</Notice>}
        {s.mode === 'deployed' && !s.publishing.configured && <Notice tone="danger">Publishing is not configured: set the <code>GITHUB_TOKEN</code> secret and the <code>GITHUB_REPO</code> variable on the Worker (the same ones Settings publishes with). Syncs are stored, but the site does not change until then.</Notice>}

        <div className="cards">
          <section className="card stat">
            <span className="a-label">Last successful sync</span>
            <b style={{ fontSize: 20 }}>{s.state.lastSuccessAt ? ago(s.state.lastSuccessAt) : 'Never'}</b>
            <span className="a-sub">{when(s.state.lastSuccessAt)}{s.state.resume ? ' · the last run stopped early; the next goes on' : ''}</span>
          </section>
          <section className="card stat">
            <span className="a-label">Next scheduled sync</span>
            <b style={{ fontSize: 20 }}>{!config.auto ? 'Off' : s.nextRunAt ? ago(s.nextRunAt) : '—'}</b>
            <span className="a-sub">{config.auto ? `${when(s.nextRunAt)} · every ${plural(config.frequencyHours, 'hour')}` : 'Automatic sync is off: only Sync now runs one.'}</span>
          </section>
          <section className="card stat">
            <span className="a-label">On the site</span>
            <b>{s.totals.published}</b>
            <span className="a-sub">{plural(s.totals.discovered, 'public repository')} · {s.totals.linked} lend facts to handcrafted projects · {s.totals.hidden} hidden · {s.totals.excluded} excluded{s.totals.pending ? ` · ${s.totals.pending} waiting` : ''}</span>
          </section>
          <section className="card stat">
            <span className="a-label">Connection</span>
            <b style={{ fontSize: 20 }}>{s.connection.authenticated ? 'Read-only token' : 'Public API'}</b>
            <span className="a-sub">
              {s.connection.authenticated ? 'GITHUB_SYNC_TOKEN: 5,000 requests an hour.' : 'No token: 60 requests an hour, enough for a daily sync (a first import takes a few hourly runs).'}
              {s.connection.rate?.remaining != null && ` ${s.connection.rate.remaining} left at the last run.`}
            </span>
          </section>
        </div>

        <ProjectLists status={s} save={save} busy={!!busy} />

        <Panel id="schedule" title="Schedule" description="A scheduled sync needs nobody’s computer: Cloudflare calls the site every hour and a sync runs when one is due.">
          <ScheduleForm config={config} busy={!!busy} onSave={(c) => save(c, 'GitHub synchronisation schedule changed')} />
          <div className="a-sub" style={{ fontSize: 12.5, marginTop: 12, display: 'grid', gap: 4 }}>
            <span>Scheduler: Cloudflare Cron Trigger <code>{s.scheduler.cron}</code> (UTC). {s.scheduler.lastCallAt ? <>Last call {ago(s.scheduler.lastCallAt)} ({when(s.scheduler.lastCallAt)}).</> : s.mode === 'deployed' ? <b>It has not called yet: until it has, scheduled syncs are not confirmed to run.</b> : 'The editor has no scheduler; use Sync now.'}</span>
            {s.mode === 'deployed' && !s.scheduler.secretSet && <span style={{ color: 'var(--a-danger)' }}>The CRON_SECRET secret is not set on the Worker: the scheduler’s calls are refused.</span>}
            <span>Publishes to: {s.publishing.target}{s.state.publishedAt ? <> · last {ago(s.state.publishedAt)}{s.state.publishedTo?.startsWith('https://') && <> (<a href={s.state.publishedTo} target="_blank" rel="noreferrer">commit</a>)</>}</> : ''}</span>
          </div>
        </Panel>

        <Panel id="rules" title="Which repositories are projects" description="Applied to every repository you have not included or excluded yourself. A handcrafted project’s repository is always documented by that project.">
          <RulesForm config={config} busy={!!busy} onSave={(c) => save(c, 'GitHub synchronisation rules changed')} />
        </Panel>

        <section className="card">
          <div className="row" style={{ marginBottom: 12 }}>
            <input className="input" style={{ maxWidth: 280 }} placeholder="Search name, description, topic…" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Search repositories" />
            <div className="btn-group" role="group" aria-label="Show" style={{ flexWrap: 'wrap' }}>
              {FILTERS.map((f) => <button key={f} type="button" className="btn btn-sm" aria-pressed={filter === f} onClick={() => setFilter(f)}>{f[0].toUpperCase() + f.slice(1)} {counts[f]}</button>)}
            </div>
            <span className="spacer" />
            {config.order.length > 0 && <button type="button" className="btn btn-sm" disabled={!!busy} onClick={() => void save({ ...config, order: [] }, 'GitHub projects back in their automatic order')}>Reset order</button>}
          </div>
          <div className="table-scroll">
            <table className="table">
              <thead><tr><th>Repository</th><th>On the site</th><th>Status</th><th /></tr></thead>
              <tbody>
                {repos.map((r) => {
                  const v = r.verdict
                  const at = ownPages.findIndex((p) => p.meta.id === r.meta.id)
                  return (
                    <tr key={r.meta.id}>
                      <td style={{ maxWidth: 340 }}>
                        <a href={r.meta.url} target="_blank" rel="noreferrer" style={{ fontWeight: 500 }}>{r.meta.name}</a>
                        {r.meta.language && <span className="a-sub"> · {r.meta.language}</span>}
                        {r.meta.stars > 0 && <span className="a-sub"> · ★ {r.meta.stars}</span>}
                        <br /><span className="a-sub" style={{ fontSize: 12 }}>{r.meta.description ?? (r.hasReadme ? 'No description (README only)' : 'No description')}</span>
                      </td>
                      <td style={{ maxWidth: 300 }}>
                        {v.slug ? <a href={`/projects/${v.slug}`} target="_blank" rel="noreferrer" style={{ fontWeight: 500 }}>{v.linkedTo ? r.linkedTitle ?? v.shown?.title : v.shown?.title}</a> : <span className="a-sub">—</span>}
                        {v.slug && <><br /><span className="a-mono a-sub" style={{ fontSize: 11.5 }}>/projects/{v.slug}</span></>}
                        {v.shown && <><br /><span className="a-sub" style={{ fontSize: 12 }}>{s.groups.find((g) => g.id === v.shown!.group)?.label}{v.linkedTo ? ' · handcrafted project' : ''}{r.settings.featured ? ' · featured' : ''}</span></>}
                      </td>
                      <td style={{ maxWidth: 240 }}>
                        <span className="badge" data-tone={STATUS_TONE[v.status]}>{v.status}</span>
                        {Object.keys(r.settings.overrides).length > 0 && <> <span className="badge" data-tone="accent">edited</span></>}
                        {r.settings.mode !== 'auto' && <> <span className="badge">{r.settings.mode === 'include' ? 'always included' : 'excluded by you'}</span></>}
                        {v.reason && v.reason !== 'Excluded by you' && <><br /><span className="a-sub" style={{ fontSize: 12 }}>{v.reason}</span></>}
                      </td>
                      <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                        {at >= 0 && <>
                          <button type="button" className="btn btn-sm btn-icon" aria-label={`Move ${r.meta.name} up`} disabled={!!busy || at === 0} onClick={() => move(r.meta.id, -1)}><Icon name="up" size={14} /></button>
                          <button type="button" className="btn btn-sm btn-icon" aria-label={`Move ${r.meta.name} down`} disabled={!!busy || at === ownPages.length - 1} onClick={() => move(r.meta.id, 1)}><Icon name="down" size={14} /></button>{' '}
                        </>}
                        <button type="button" className="btn btn-sm" disabled={!!busy || !!r.goneAt} onClick={() => setEditing(r.meta.id)}>Edit</button>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          {repos.length === 0 && <p className="empty">{s.repos.length ? 'No repository matches.' : 'No repository has been read yet: press Sync now.'}</p>}
        </section>

        <Panel id="history" title="History" description="Every run, scheduled or not, and every time a settings change published the catalogue. The 200 most recent are kept.">
          <RunsTable runs={s.runs} />
        </Panel>
      </div>

      {editingRepo && <RepoDialog
        key={editingRepo.meta.id}
        repo={editingRepo}
        groups={s.groups}
        canUpload={s.mode === 'deployed'}
        busy={!!busy}
        onClose={() => setEditing(null)}
        onSave={async (settings) => {
          const repos = { ...config.repos }
          const plain = settings.mode === 'auto' && !settings.featured && !settings.hidden && Object.keys(settings.overrides).length === 0
          if (plain) delete repos[String(editingRepo.meta.id)]
          else repos[String(editingRepo.meta.id)] = settings
          if (await save({ ...config, repos }, `GitHub project “${editingRepo.meta.name}” changed`)) setEditing(null)
        }}
      />}
    </main>
  )
}

function summaryText(summary: RunRecord['summary']): string {
  if (!summary) return ''
  const parts = [
    `${plural(summary.listed, 'repository')} listed`,
    summary.added && `${summary.added} new`,
    summary.updated && `${summary.updated} updated`,
    summary.renamed.length && `${summary.renamed.length} renamed`,
    summary.gone.length && `${summary.gone.length} no longer public`,
    summary.detailsFetched && `${summary.detailsFetched} READMEs read`,
    summary.detailsPending && `${summary.detailsPending} still to read`,
  ].filter(Boolean)
  return `${parts.join(', ')}.`
}

function ScheduleForm({ config, busy, onSave }: { config: SyncConfig; busy: boolean; onSave: (c: SyncConfig) => Promise<boolean> }) {
  const [auto, setAuto] = useState(config.auto)
  const [hours, setHours] = useState(config.frequencyHours)
  const dirty = auto !== config.auto || hours !== config.frequencyHours
  const options = FREQUENCIES.includes(hours) ? FREQUENCIES : [...FREQUENCIES, hours].sort((a, b) => a - b)
  return (
    <div className="stack">
      <Switch checked={auto} onChange={setAuto} label="Synchronise automatically" hint="Off: the site keeps what was last published until you press Sync now." />
      <label className="field" style={{ maxWidth: 260 }}>
        <span>How often</span>
        <select className="input" value={hours} disabled={!auto} onChange={(e) => setHours(Number(e.target.value))}>
          {options.map((h) => <option key={h} value={h}>{h === 24 ? 'Every day' : h % 24 === 0 ? `Every ${plural(h / 24, 'day')}` : `Every ${h} hours`}</option>)}
        </select>
      </label>
      <div className="row"><button type="button" className="btn btn-sm btn-primary" disabled={busy || !dirty} onClick={() => void onSave({ ...config, auto, frequencyHours: hours })}>Save schedule</button></div>
    </div>
  )
}

function RulesForm({ config, busy, onSave }: { config: SyncConfig; busy: boolean; onSave: (c: SyncConfig) => Promise<boolean> }) {
  const [rules, setRules] = useState(config.rules)
  const [names, setNames] = useState(config.rules.excludeNames.join(', '))
  const parsed = names.split(/[\s,]+/).map((n) => n.trim()).filter(Boolean)
  const bad = parsed.find((n) => !/^[\w.*-]+$/.test(n))
  const next = { ...rules, excludeNames: parsed }
  const dirty = JSON.stringify(next) !== JSON.stringify(config.rules)
  const flag = (key: keyof Omit<SyncConfig['rules'], 'excludeNames'>, label: string, hint?: string) => (
    <Switch checked={rules[key]} onChange={(v) => setRules({ ...rules, [key]: v })} label={label} hint={hint} />
  )
  return (
    <div className="stack">
      <div className="grid-2">
        {flag('excludeForks', 'Leave out forks')}
        {flag('excludeArchived', 'Leave out archived repositories')}
        {flag('excludeEmpty', 'Leave out empty repositories')}
        {flag('excludeProfile', 'Leave out the profile README repository')}
        {flag('excludeUndocumented', 'Leave out repositories with no description and no README')}
      </div>
      <label className="field">
        <span>Names that are not projects</span>
        <input className="input" value={names} onChange={(e) => setNames(e.target.value)} aria-invalid={!!bad} />
        <small>Separated by commas; <code>*</code> stands for anything (<code>homebrew-*</code>). {bad && <span style={{ color: 'var(--a-danger)' }}>“{bad}”: use letters, digits, . _ - and *.</span>}</small>
      </label>
      <div className="row"><button type="button" className="btn btn-sm btn-primary" disabled={busy || !dirty || !!bad} onClick={() => void onSave({ ...config, rules: next })}>Save rules</button></div>
    </div>
  )
}

function RunsTable({ runs }: { runs: RunRecord[] }) {
  if (!runs.length) return <p className="a-sub">No run yet.</p>
  return (
    <div className="table-scroll">
      <table className="table">
        <thead><tr><th>Started</th><th>How</th><th>Result</th><th>Site</th><th>Details</th></tr></thead>
        <tbody>
          {runs.map((r) => (
            <tr key={r.id}>
              <td style={{ whiteSpace: 'nowrap' }}><span className="a-mono">{when(r.startedAt)}</span>{r.finishedAt && <><br /><span className="a-sub" style={{ fontSize: 12 }}>{Math.max(1, Math.round((r.finishedAt - r.startedAt) / 1000))} s</span></>}</td>
              <td>{TRIGGER[r.trigger] ?? r.trigger}{r.actorName && r.trigger !== 'schedule' ? <><br /><span className="a-sub" style={{ fontSize: 12 }}>{r.actorName}</span></> : null}</td>
              <td><span className="badge" data-tone={RUN_TONE[r.status]}>{r.status}</span></td>
              <td>{PUBLISHED[r.published ?? 'skipped'] ?? r.published}</td>
              <td style={{ maxWidth: 420, fontSize: 12.5 }}>
                {r.trigger !== 'config' && summaryText(r.summary)}
                {r.summary?.renamed.map((x) => <div key={x.from} className="a-sub">Renamed {x.from} → {x.to}</div>)}
                {r.summary?.gone.map((x) => <div key={x} className="a-sub">No longer public: {x}</div>)}
                {r.error && <div style={{ color: r.status === 'failed' ? 'var(--a-danger)' : 'var(--a-warn)' }}>{r.error}</div>}
                {!!r.summary?.problems.length && <details><summary>{plural(r.summary.problems.length, 'problem')}</summary>{r.summary.problems.map((p, i) => <div key={i} className="a-sub">{p.repo}: {p.message}</div>)}</details>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

/** One override field: the admin's value, or GitHub's (shown as the placeholder) with a way back to it. */
function Field({ label, github, value, onChange, multiline, hint }: { label: string; github: string | null | undefined; value: string | undefined; onChange: (v: string | undefined) => void; multiline?: boolean; hint?: string }) {
  const overridden = value !== undefined
  const props = { className: 'input', value: value ?? '', placeholder: github ?? '', onChange: (e: { target: { value: string } }) => onChange(e.target.value === '' ? undefined : e.target.value) }
  return (
    <label className="field">
      <span>{label} {overridden ? <span className="badge" data-tone="accent">yours</span> : <span className="badge">from GitHub</span>}</span>
      {multiline ? <textarea {...props} rows={3} /> : <input {...props} />}
      <small>
        {overridden ? <>GitHub says: {github || '(nothing)'} · <button type="button" className="btn btn-sm btn-ghost" onClick={() => onChange(undefined)}>Restore GitHub’s value</button></> : hint ?? 'Type to replace GitHub’s value; the sync never overwrites what you type.'}
      </small>
    </label>
  )
}

function RepoDialog({ repo, groups, canUpload, busy, onClose, onSave }: { repo: RepoView; groups: Status['groups']; canUpload: boolean; busy: boolean; onClose: () => void; onSave: (s: RepoSettings) => Promise<void> }) {
  const [settings, setSettings] = useState<RepoSettings>(repo.settings)
  const [uploading, setUploading] = useState<string | null>(null)
  const o = settings.overrides
  const gh = repo.verdict.github
  const set = (patch: Partial<RepoOverrides>) => {
    const next: RepoOverrides = { ...o, ...patch }
    for (const k of Object.keys(next) as (keyof RepoOverrides)[]) if (next[k] === undefined) delete next[k]
    setSettings({ ...settings, overrides: next })
  }
  const linked = !!repo.verdict.linkedTo
  const upload = async (file: File) => {
    setUploading('Uploading…')
    try { set({ image: await uploadImage(file) }) } catch (e) { setUploading((e as Error).message); return }
    setUploading(null)
  }
  return (
    <Dialog
      open
      onClose={onClose}
      title={<>{repo.meta.name} <a href={repo.meta.url} target="_blank" rel="noreferrer" className="a-sub" style={{ fontSize: 13 }}>on GitHub <Icon name="external" size={12} /></a></>}
      actions={<>
        <button type="button" className="btn" onClick={onClose}>Cancel</button>
        <button type="button" className="btn btn-primary" disabled={busy || !!uploading && uploading === 'Uploading…'} onClick={() => void onSave(settings)}>Save</button>
      </>}
    >
      <div className="stack">
        {linked && <Notice tone="info">The handcrafted project <b>{repo.linkedTitle}</b> describes this repository: its own words, pictures and page stay as they are, and it only gains the repository’s facts. Titles and summaries below apply to the catalogue only.</Notice>}
        <div className="field">
          <span>On the site</span>
          <Segmented label="Inclusion" value={settings.mode} onChange={(mode) => setSettings({ ...settings, mode })} options={[
            { value: 'auto', label: 'By the rules' },
            { value: 'include', label: 'Always' },
            { value: 'exclude', label: 'Never' },
          ]} />
          <small>{settings.mode === 'auto' ? (repo.verdict.status === 'excluded' && repo.verdict.reason ? `The rules leave it out: ${repo.verdict.reason}.` : 'The rules include it.') : settings.mode === 'include' ? 'Shown even if a rule would leave it out (it must stay public on GitHub).' : 'Never shown, and lends no facts.'}</small>
        </div>
        {!linked && <div className="grid-2">
          <Switch checked={settings.featured} onChange={(featured) => setSettings({ ...settings, featured })} label="Featured" hint="Shown among the featured projects." />
          <Switch checked={settings.hidden} onChange={(hidden) => setSettings({ ...settings, hidden })} label="Hidden from listings" hint="Its page still answers at its address." />
        </div>}
        {!linked && <>
          <Field label="Title" github={gh?.title} value={o.title} onChange={(title) => set({ title })} />
          <Field label="Summary" github={gh?.summary} value={o.summary} onChange={(summary) => set({ summary })} multiline />
          <label className="field">
            <span>Group {o.group ? <span className="badge" data-tone="accent">yours</span> : <span className="badge">automatic</span>}</span>
            <select className="input" value={o.group ?? ''} onChange={(e) => set({ group: (e.target.value || undefined) as RepoOverrides['group'] })}>
              <option value="">Automatic: {groups.find((g) => g.id === gh?.group)?.label ?? '—'}</option>
              {groups.map((g) => <option key={g.id} value={g.id}>{g.label}</option>)}
            </select>
          </label>
          <Field label="Live demo address" github={gh?.homepage} value={o.liveUrl} onChange={(liveUrl) => set({ liveUrl })} hint="GitHub’s “website” field; an https address." />
          <Field label="Picture" github={gh?.image?.src} value={o.image} onChange={(image) => set({ image })} hint={canUpload ? 'The first picture of the README, unless you give another (an https address, or upload one).' : 'The first picture of the README, unless you give another (an https address). Upload pictures in the deployed admin.'} />
          {canUpload && <div className="row">
            <label className="btn btn-sm">Upload a picture<input type="file" accept={ACCEPT} hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void upload(f); e.target.value = '' }} /></label>
            {uploading && <span className="a-sub">{uploading}</span>}
          </div>}
          {(o.image ?? gh?.image?.src) && <img src={o.image ?? gh?.image?.src} alt="" style={{ maxWidth: 240, maxHeight: 140, objectFit: 'cover', borderRadius: 6, border: '1px solid var(--a-line)' }} />}
          {(o.image || gh?.image) && <Field label="Picture description" github={gh?.image?.alt} value={o.imageAlt} onChange={(imageAlt) => set({ imageAlt })} hint="Read aloud in place of the picture." />}
        </>}
        <details>
          <summary>What the repository says</summary>
          <div className="a-sub" style={{ fontSize: 12.5, display: 'grid', gap: 4, marginTop: 6 }}>
            <span>Technologies: {repo.verdict.technologies.join(', ') || '—'}</span>
            <span>Features from the README: {repo.verdict.features.length || 'none'}</span>
            <span>Topics: {repo.meta.topics.join(', ') || '—'}</span>
            <span>Created {when(Date.parse(repo.meta.createdAt))} · last push {when(Date.parse(repo.meta.pushedAt))}{repo.detailsAt ? ` · README read ${ago(repo.detailsAt)}` : ''}</span>
            {Object.keys(repo.verdict.scores).length > 0 && <span>Group evidence: {Object.entries(repo.verdict.scores).map(([g, n]) => `${g} ${n}`).join(', ')}</span>}
          </div>
        </details>
      </div>
    </Dialog>
  )
}
