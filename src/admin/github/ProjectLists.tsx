'use client'

import { useState } from 'react'
import { selectProjects, SURFACES, type Surface, type Placements } from '@/cms/placements'
import type { SyncStatus } from '@/server/github-sync/status'
import type { SyncConfig } from '@/server/github-sync/config'
import { Panel } from '../ui/kit'
import styles from './ProjectLists.module.css'

const labels: Record<Surface, string> = {
  projects: '/projects', universe: 'Home · Project Universe', world: '/world · Directory', clients: 'Client gallery',
}

export function ProjectLists({ status, busy, save }: {
  status: SyncStatus
  busy: boolean
  save: (config: SyncConfig, message: string) => Promise<boolean>
}) {
  const [surface, choose] = useState<Surface>('projects')
  const [query, search] = useState('')
  const [draft, set] = useState<Placements | null>(null)
  const lists = draft ?? status.config.placements ?? {}
  const choices = status.choices.filter(p => surface !== 'clients' || p.source === 'client')
  const picked = selectProjects(choices, lists[surface] ?? status.defaults[surface])
  const ids = picked.map(p => p.id)
  const available = choices.filter(p => !ids.includes(p.id) && (p.title + ' ' + p.id + ' ' + p.source + ' ' + (p.repository ?? '')).toLowerCase().includes(query.trim().toLowerCase()))
  const change = (next: string[]) => set({ ...lists, [surface]: next })
  function move(i: number, to: number) {
    const next = ids.slice()
    next.splice(to, 0, ...next.splice(i, 1))
    change(next)
  }
  return (
    <Panel id="project-lists" title="Where projects appear"
      description="Choose and order published projects separately for each page. Removing one here keeps its own page online.">
      <fieldset disabled={busy} className={styles.lists}>
        <div className="row">
          {SURFACES.map(key => <button key={key} type="button" aria-pressed={surface === key}
            className={surface === key ? 'btn btn-primary' : 'btn'}
            onClick={() => { choose(key); search('') }}>{labels[key]}</button>)}
        </div>
        <div className="a-sub">
          {surface === 'projects' && 'Each selection gets an animated chapter. Experience sections keep their editorial slots. '}
          {choices.some(p => p.source === 'GitHub only') && '“GitHub only” uses public repository data while the manual entry stays archived. '}
          {surface === 'world' && 'This controls the island directory. Physical signs stay in place. '}
          {lists[surface] ? 'Custom selection. New projects wait for you to add them.' : 'Automatic selection. Editing the list saves a custom order.'}
        </div>
        <div className={styles.columns}>
          <section>
            <div className="row">
              <strong aria-live="polite">Showing {ids.length}</strong>
              <button className="btn btn-sm" type="button" disabled={!lists[surface]} onClick={() => {
                const next = { ...lists }
                delete next[surface]
                set(next)
              }}>Restore automatic</button>
              <button className="btn btn-sm" type="button" disabled={!ids.length} onClick={() => change([])}>Clear</button>
            </div>
            <ol className={styles.rows} key={surface}>
              {picked.map((p, i) => <li key={p.id}>
                <span className="a-sub">{i + 1}</span>
                <span>{p.title}{p.repository && p.repository !== p.title && <small className="a-sub"> · {p.repository}</small>}</span>
                <button type="button" className="btn btn-sm" aria-label={'Move ' + p.title + ' up'} disabled={!i} onClick={() => move(i, i - 1)}>↑</button>
                <button type="button" className="btn btn-sm" aria-label={'Move ' + p.title + ' down'} disabled={i === ids.length - 1} onClick={() => move(i, i + 1)}>↓</button>
                <button type="button" className="btn btn-sm" aria-label={'Remove ' + p.title} onClick={() => change(ids.filter(id => id !== p.id))}>Remove</button>
              </li>)}
              {!ids.length && <li className="a-sub">Add a project from the available list.</li>}
            </ol>
          </section>
          <section>
            <input className="input" aria-label="Find available projects" placeholder="Search GitHub and manual projects" value={query} onChange={e => search(e.target.value)} />
            <ul className={styles.rows}>
              {available.map(p => <li key={p.id}>
                <span className="badge">{p.source}</span><span>{p.title}{p.repository && p.repository !== p.title && <small className="a-sub"> · {p.repository}</small>}</span>
                <button className="btn btn-sm" type="button" aria-label={'Add ' + p.title} onClick={() => change([...ids, p.id])}>+ Add</button>
              </li>)}
              {!available.length && <li className="a-sub">No other matching projects.</li>}
            </ul>
          </section>
        </div>
        <div className="row">
          <button type="button" disabled={!draft} className="btn btn-primary" onClick={async () => {
            if (draft && await save({ ...status.config, placements: draft }, 'Project selections updated')) set(null)
          }}>Save selections</button>
          <button type="button" className="btn" disabled={!draft} onClick={() => set(null)}>Discard changes</button>
          {draft && <span className="a-sub" role="status">Unsaved selections</span>}
        </div>
      </fieldset>
    </Panel>
  )
}
