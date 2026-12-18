import { projectsMetadata } from '@/designs/metadata'
import { atlasSite } from '@/designs/atlas/load'
import { fieldLabel, fieldOf, madeFor, workChart, yearOf } from '@/designs/atlas/data'
import { Register, type RegisterRow } from '@/designs/atlas/Register'
import a from '@/designs/atlas/atlas.module.css'

export const generateMetadata = projectsMetadata

export default async function AtlasProjects() {
  const { site } = await atlasSite()
  const rows: RegisterRow[] = (site.catalog?.placements?.projects ? site.showcase : site.projects).map((p) => {
    const field = fieldOf(site, p)
    return {
      slug: p.slug,
      title: p.title,
      summary: p.shortDescription,
      year: yearOf(p),
      when: p.year,
      field,
      fieldName: fieldLabel(field),
      tech: (site.techByProject[p.id]?.map((id) => site.techById[id]?.name ?? id) ?? p.technologies).slice(0, 8),
      madeFor: madeFor(p),
    }
  })
  const counts = new Map<string, number>()
  for (const r of rows) counts.set(r.field, (counts.get(r.field) ?? 0) + 1)
  const fields = workChart(site).fields.map((f) => ({ ...f, count: counts.get(f.id) ?? 0 })).filter((f) => f.count > 0)
  for (const r of rows) if (!fields.some((f) => f.id === r.field)) fields.push({ id: r.field, label: r.fieldName, count: counts.get(r.field) ?? 0 })
  return (
    <section className={a.plate} aria-labelledby="register">
      <header className={a.plateHead}>
        <h1 className={a.plateTitle} id="register">Projects</h1>
        <p className={a.plateNote}>Selected projects. Choose a field under the bar, or search by name, tool or client.</p>
      </header>
      <Register rows={rows} fields={fields} />
    </section>
  )
}
