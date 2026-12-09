'use client'

import { AtlasLink as Link } from './AtlasLink'
import { useDeferredValue, useMemo, useState, type CSSProperties } from 'react'
import { fieldColor, isLightField } from './Field'
import type { Field } from './data'
import a from './atlas.module.css'
import s from './pages.module.css'

/* ============================================================
   THE REGISTER

   Every project in one table, the way an atlas ends on its
   gazetteer. The strip above it is the register's own chart: the
   whole body of work as one bar, divided by field; its legend
   filters the table and the bar shows the filter. The
   whole table is server-rendered, so it reads (and is indexed)
   without a script; filtering, searching and sorting only hide
   and reorder rows that are already there.
   ============================================================ */

export interface RegisterRow {
  slug: string
  title: string
  summary: string
  year: number | null
  when: string
  field: Field
  fieldName: string
  tech: string[]
  madeFor: string | null
}

type Sort = 'newest' | 'oldest' | 'title'

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ')

export function Register({ rows, fields }: { rows: RegisterRow[]; fields: { id: Field; label: string; count: number }[] }) {
  const [field, setField] = useState<Field | null>(null)
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState<Sort>('newest')
  const q = useDeferredValue(query.trim().toLowerCase())

  const shown = useMemo(() => {
    const hit = rows.filter(
      (r) =>
        (!field || r.field === field) &&
        (!q || [r.title, r.summary, r.madeFor ?? '', r.fieldName, ...r.tech].some((t) => t.toLowerCase().includes(q))),
    )
    const byTitle = (x: RegisterRow, y: RegisterRow) => x.title.localeCompare(y.title)
    if (sort === 'title') return hit.sort(byTitle)
    const dir = sort === 'newest' ? -1 : 1
    return hit.sort((x, y) => ((x.year ?? 0) - (y.year ?? 0)) * dir || byTitle(x, y))
  }, [rows, field, q, sort])

  const total = rows.length
  const toggle = (f: Field) => setField((cur) => (cur === f ? null : f))
  const label = fields.find((f) => f.id === field)?.label

  return (
    <div className={s.register}>
      <div className={s.strip} aria-hidden="true">
        {fields.map((f) => (
          <span
            key={f.id}
            className={cx(s.stripPart, isLightField(f.id) && a.edge, field && field !== f.id && s.dim)}
            style={{ flexGrow: f.count, background: fieldColor(f.id) } as CSSProperties}
          />
        ))}
      </div>
      <div className={s.legend} role="group" aria-label="Filter by field">
        {fields.map((f) => (
          <button key={f.id} type="button" className={s.legendItem} aria-pressed={field === f.id} onClick={() => toggle(f.id)}>
            <i className={cx(isLightField(f.id) && a.edge)} style={{ background: fieldColor(f.id) }} aria-hidden="true" />
            {f.label}
            <span>{f.count}</span>
          </button>
        ))}
      </div>

      <div className={s.controls}>
        <label className={s.search}>
          <span>Search</span>
          <input type="search" name="q" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="A name, a tool, a client…" autoComplete="off" spellCheck={false} />
        </label>
        <label className={s.sort}>
          <span>Order</span>
          <select value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
            <option value="newest">Newest first</option>
            <option value="oldest">Oldest first</option>
            <option value="title">By name</option>
          </select>
        </label>
        <p className={s.count} aria-live="polite">
          {shown.length === total ? `${total} projects` : `${shown.length} of ${total} projects${label ? ` in ${label}` : ''}`}
        </p>
      </div>

      {shown.length ? (
        <table className={s.table}>
          <caption className={a.hidden}>Projects{label ? `, ${label}` : ''}</caption>
          <thead>
            <tr>
              <th scope="col">Project</th>
              <th scope="col">Field</th>
              <th scope="col">Year</th>
              <th scope="col">Built with</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((r) => (
              <tr key={r.slug} style={{ '--c': fieldColor(r.field) } as CSSProperties}>
                <th scope="row">
                  <Link href={`/projects/${r.slug}`} prefetch={false}>{r.title}</Link>
                  <p>{r.summary}</p>
                  {r.madeFor ? <p className={s.for}>For {r.madeFor}</p> : null}
                </th>
                <td className={s.fieldCell}>
                  <i className={cx(isLightField(r.field) && a.edge)} aria-hidden="true" />
                  {r.fieldName}
                </td>
                <td className={s.yearCell}>{r.when}</td>
                <td className={s.techCell}>{r.tech.slice(0, 5).join(', ')}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <div className={s.empty}>
          <p>No project matches {q ? <>“{query.trim()}”</> : 'this filter'}{label ? ` in ${label}` : ''}.</p>
          <button type="button" className={a.action} onClick={() => { setField(null); setQuery('') }}>Show every project</button>
        </div>
      )}
    </div>
  )
}
