import { AtlasLink as Link } from './AtlasLink'
import type { CSSProperties } from 'react'
import type { SiteContent } from '@/cms/derive'
import a from './atlas.module.css'
import s from './home.module.css'
import { fieldColor, isLightField, onField, Swatch } from './Field'
import { Readout } from './Readout'
import {
  avifOf, careerSpans, fieldLabel, fieldOf, formatDay, FIELD_SHORT, languageMix, languagesOf, madeFor, repoOf, selectedWork, standing,
  syncedAt, toolCounts, workChart, yearOf, type Mark,
} from './data'

/* ============================================================
   ATLAS — HOME

   An atlas opens with its whole territory on one plate. Here the
   name sits beside every project at once, filed by field and by
   year; the plates after it zoom in: a few specimens, the career
   as a measured timeline, the tools by how often they were used,
   the languages across the public repositories. Each plate ends on
   its source, so a reader can tell where every mark came from.
   ============================================================ */

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ')

type Vars = CSSProperties & Record<`--${string}`, string>

function PlateHead({ title, note, id }: { title: string; note?: React.ReactNode; id: string }) {
  return (
    <header className={a.plateHead}>
      <h2 className={a.plateTitle} id={id}>{title}</h2>
      {note ? <p className={a.plateNote}>{note}</p> : null}
    </header>
  )
}

function Foot({ n, children }: { n: number; children: React.ReactNode }) {
  return (
    <p className={a.plateFoot}>
      <b>Plate {n}.</b> {children}
    </p>
  )
}

function source(site: SiteContent) {
  const day = formatDay(syncedAt(site))
  return day ? `Source: the portfolio’s own records, and GitHub as of ${day}.` : 'Source: the portfolio’s own records.'
}

export function Home({ site }: { site: SiteContent }) {
  const mix = languageMix(site)
  let n = 0
  const next = () => ++n
  return (
    <>
      <Opening site={site} plate={next()} />
      <SelectedWork site={site} plate={next()} />
      {site.featuredClientProjects.length ? <ClientSites site={site} plate={next()} /> : null}
      <Career site={site} plate={next()} />
      <Tools site={site} plate={next()} />
      {mix ? <Languages mix={mix} plate={next()} /> : null}
    </>
  )
}

/* ---- the opening ---------------------------------------------------- */

function MarkLink({ m, label }: { m: Mark; label: string }) {
  return (
    <Link
      href={`/projects/${m.slug}`}
      prefetch={false}
      className={cx(s.markLink, isLightField(m.field) && a.edge)}
      style={{ '--c': fieldColor(m.field) } as Vars}
      aria-label={label}
      data-mark=""
      data-title={m.title}
      data-meta={`${FIELD_SHORT[m.field]}, ${m.year}`}
      data-summary={m.summary}
    />
  )
}

function Opening({ site, plate }: { site: SiteContent; plate: number }) {
  const { profile } = site
  const chart = workChart(site)
  const now = standing(site)
  const email = site.contact.find((c) => c.id === 'email')
  const span = chart.years.length > 1 ? `${chart.years[0]}–${chart.years.at(-1)}` : String(chart.years[0])
  const label = (m: Mark) => `${m.title}, ${fieldLabel(m.field)}, ${m.year}`
  return (
    <section className={s.opening} aria-labelledby="atlas-name">
      <div className={s.masthead}>
        <h1 className={s.name} id="atlas-name">{profile.name}</h1>
        <p className={s.role}>{profile.summary}</p>
        <dl className={s.facts}>
          {now.studying ? (<><dt>Studying</dt><dd>{now.studying.degree}, {now.studying.institution}</dd></>) : null}
          {now.working ? (<><dt>Working</dt><dd>{now.working.role}, {now.working.organisation}</dd></>) : null}
          {now.recently ? (<><dt>Most recently</dt><dd>{now.recently.role}, {now.recently.organisation}</dd></>) : null}
          {profile.location ? (<><dt>Based in</dt><dd>{profile.location}</dd></>) : null}
        </dl>
        <div className={s.actions}>
          <Link href="/projects" className={cx(a.action, a.actionSolid)}>All {chart.total + chart.undated} projects</Link>
          {email ? <a href={email.href} className={a.action}>Email me</a> : null}
        </div>
      </div>

      <figure className={s.chartPlate} aria-labelledby="atlas-chart-title">
        <h2 className={s.chartTitle} id="atlas-chart-title">
          {chart.total} projects, {span}, by field and year
        </h2>
        <Readout hint="Each square is one project. Point at a square to name it; select it to open the project.">
          <div className={s.matrix} style={{ gridTemplateColumns: `minmax(10.5em, auto) repeat(${chart.years.length}, minmax(0, 1fr))` }}>
            <span className={s.yearHead} aria-hidden="true" />
            {chart.years.map((y) => <span key={y} className={s.yearHead}>{y}</span>)}
            {chart.fields.map((f) => (
              <div key={f.id} className={s.matrixRow} role="group" aria-label={`${f.label}: ${f.count} ${f.count === 1 ? 'project' : 'projects'}`}>
                <span className={s.fieldName}>
                  <Swatch field={f.id} />
                  {FIELD_SHORT[f.id]}
                  <small>{f.count}</small>
                </span>
                {chart.years.map((y) => (
                  <span key={y} className={s.cell}>
                    {(chart.cells[`${f.id}:${y}`] ?? []).map((m) => <MarkLink key={m.slug} m={m} label={label(m)} />)}
                  </span>
                ))}
              </div>
            ))}
          </div>
        </Readout>
        <div className={s.byYear}>
          {[...chart.years].reverse().map((y) => {
            const marks = chart.fields.flatMap((f) => chart.cells[`${f.id}:${y}`] ?? [])
            return marks.length ? (
              <div key={y} className={s.yearRow} role="group" aria-label={`${y}: ${marks.length} ${marks.length === 1 ? 'project' : 'projects'}`}>
                <span>{y}</span>
                <div className={s.yearMarks}>{marks.map((m) => <MarkLink key={m.slug} m={m} label={label(m)} />)}</div>
              </div>
            ) : null
          })}
          <div className={s.legend} aria-hidden="true">
            {chart.fields.map((f) => <span key={f.id}><Swatch field={f.id} />{FIELD_SHORT[f.id]}</span>)}
          </div>
        </div>
        <figcaption>
          <Foot n={plate}>
            Every published project, filed by its field of work and the year it was made
            {chart.undated ? `; ${chart.undated} without a year are listed in the register only` : ''}. {source(site)}
          </Foot>
        </figcaption>
      </figure>
    </section>
  )
}

/* ---- selected work: specimens -------------------------------------- */

function Specimen({ site, p }: { site: SiteContent; p: SiteContent['projects'][number] }) {
  const field = fieldOf(site, p)
  const langs = languagesOf(site, p)
  const repo = repoOf(site, p.id)
  const measured = langs.some((l) => l.share !== null)
  const tech = p.technologies.slice(0, 6)
  const who = madeFor(p)
  const href = `/projects/${p.slug}`
  const titleId = `specimen-${p.slug}`
  const year = yearOf(p)
  return (
    <article className={s.specimen} aria-labelledby={titleId}>
      {/* The project's square from the first plate, enlarged: its field's colour, its year. */}
      <div className={cx(s.key, isLightField(field) && a.edge)} style={{ '--c': fieldColor(field), '--on': onField(field) } as Vars} aria-hidden="true">
        <span>{year ?? p.year}</span>
        {measured ? (
          <span className={s.langBar}>
            {langs.slice(0, 6).map((l) => <i key={l.name} style={{ flexGrow: Math.max(l.share ?? 0, 0.01) }} />)}
          </span>
        ) : null}
      </div>
      <div className={s.specimenText}>
        <h3 className={s.specimenTitle} id={titleId}><Link href={href}>{p.title}</Link></h3>
        <p className={s.specimenLede}>{p.shortDescription}</p>
        {p.verifiedFacts.length ? (
          <ul className={s.points}>{p.verifiedFacts.slice(0, 3).map((f) => <li key={f}>{f}</li>)}</ul>
        ) : null}
        <Link href={href} className={s.textLink}>Read about {p.shortTitle ?? p.title}</Link>
      </div>
      <div className={s.specimenFacts}>
        <dl className={s.sheet}>
          <dt>Field</dt>
          <dd><Swatch field={field} />{fieldLabel(field)}</dd>
          <dt>When</dt>
          <dd>{p.dates ?? p.year}</dd>
          {who ? (<><dt>Made for</dt><dd>{who}</dd></>) : null}
          {tech.length ? (<><dt>Built with</dt><dd>{tech.join(', ')}</dd></>) : null}
          {measured ? (<><dt>Languages</dt><dd>{langs.slice(0, 4).map((l) => `${l.name} ${Math.round((l.share ?? 0) * 100)}%`).join(', ')}</dd></>) : null}
        </dl>
        {p.metrics.length ? (
          <div className={s.numbers}>
            {p.metrics.slice(0, 2).map((m) => (
              <div key={m.label}><b>{m.value}</b><span>{m.label}</span></div>
            ))}
          </div>
        ) : repo && (repo.stars > 0 || repo.release) ? (
          <div className={s.numbers}>
            {repo.stars > 0 ? <div><b>{repo.stars}</b><span>{repo.stars === 1 ? 'star' : 'stars'} on GitHub</span></div> : null}
            {repo.release ? <div><b>{repo.release.tag}</b><span>latest release</span></div> : null}
          </div>
        ) : null}
      </div>
    </article>
  )
}

function SelectedWork({ site, plate }: { site: SiteContent; plate: number }) {
  const work = selectedWork(site)
  if (!work.length) return null
  return (
    <section className={a.plate} aria-labelledby="atlas-selected">
      <PlateHead
        id="atlas-selected"
        title="Selected work"
        note={<>{work.length} of {site.projects.length} projects, chosen by the author. <Link href="/projects">The register</Link> lists every one.</>}
      />
      <div className={s.specimens}>
        {work.map((p) => <Specimen key={p.id} site={site} p={p} />)}
      </div>
      <Foot n={plate}>
        Each project keeps its square from Plate 1, enlarged: the colour of its field and its year. Where GitHub measured the repository, a bar under the year divides it by language. {source(site)}
      </Foot>
    </section>
  )
}

/* ---- client sites: small multiples --------------------------------- */

function ClientSites({ site, plate }: { site: SiteContent; plate: number }) {
  const sites = site.featuredClientProjects.filter((p) => p.assets.screenshots.length)
  if (!sites.length) return null
  return (
    <section className={a.plate} aria-labelledby="atlas-clients">
      <PlateHead
        id="atlas-clients"
        title="Websites made for clients"
        note={`${sites.length} of ${site.clientProjects.length} sites built for schools, hotels and businesses${sites[0]?.organisation ? `, with ${sites[0].organisation}` : ''}.`}
      />
      <ul className={s.sites}>
        {sites.map((p) => {
          const shot = p.assets.screenshots[0]
          return (
            <li key={p.id}>
              <Link href={`/projects/${p.slug}`} className={s.siteLink} prefetch={false}>
                <picture>
                  {avifOf(shot) ? <source type="image/avif" srcSet={avifOf(shot)!} /> : null}
                  <img className={s.siteShot} src={shot} alt="" width={1200} height={900} loading="lazy" decoding="async" />
                </picture>
                <span className={s.siteName}>{p.title}</span>
              </Link>
              {p.palette?.length ? (
                <span className={s.palette} aria-label={`Brand colours: ${p.palette.join(', ')}`} role="img">
                  {p.palette.slice(0, 5).map((c) => <i key={c} style={{ background: c }} />)}
                </span>
              ) : null}
            </li>
          )
        })}
      </ul>
      <Foot n={plate}>Each site is shown at the top of its home page, with the brand colours it was built in. {source(site)}</Foot>
    </section>
  )
}

/* ---- career -------------------------------------------------------- */

function Career({ site, plate }: { site: SiteContent; plate: number }) {
  const { spans, startYear, endYear, nowMonth } = careerSpans(site)
  if (!spans.length) return null
  // The page is prerendered: the marker names the month it was built in, never a "today" that could go stale.
  const asOf = new Date().toLocaleDateString('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' })
  const total = (endYear - startYear + 1) * 12
  const pct = (m: number) => `${(m / total) * 100}%`
  const years = Array.from({ length: endYear - startYear + 1 }, (_, i) => startYear + i)
  return (
    <section className={a.plate} aria-labelledby="atlas-career">
      <PlateHead id="atlas-career" title={`Work and study since ${startYear}`} note="Each bar runs from the month a role or degree began to the month it ended." />
      <div className={s.timeline} aria-hidden="true">
        <div className={s.ticks}>
          {years.map((y) => <span key={y} style={{ left: pct((y - startYear) * 12) }}>{y}</span>)}
        </div>
        {spans.map((sp) => {
          const end = sp.from / total > 0.55
          return (
            <div key={sp.id} className={s.spanRow}>
              <span className={cx(s.spanBar, sp.kind === 'study' && s.study)} style={{ left: pct(sp.from), width: pct(sp.to - sp.from) }} />
              <span className={cx(s.spanText, end && s.anchorEnd)} style={{ left: end ? pct(sp.to) : pct(sp.from) }}>
                <b>{sp.title}</b> <span>{sp.place}</span>
              </span>
            </div>
          )
        })}
        <span className={s.today} style={{ left: pct(nowMonth) }}><span>{asOf}</span></span>
      </div>
      <ol className={s.careerList}>
        {[...spans].reverse().map((sp) => (
          <li key={sp.id}>
            <i className={sp.kind === 'study' ? s.study : undefined} aria-hidden="true" />
            <div>
              <b>{sp.title}</b>
              {sp.place}
              <br />
              <span>{sp.dates}{sp.kind === 'study' ? ', study' : ''}</span>
            </div>
          </li>
        ))}
      </ol>
      <div className={s.keyRow} aria-hidden="true">
        <span><i />Work</span>
        <span><i className={s.study} />Study</span>
      </div>
      <Foot n={plate}>Dates as given on each role and degree; the red line marks when this page was published ({asOf}), and a bar past it is a planned end date. {source(site)}</Foot>
    </section>
  )
}

/* ---- tools --------------------------------------------------------- */

function Tools({ site, plate }: { site: SiteContent; plate: number }) {
  const groups = toolCounts(site)
  if (!groups.length) return null
  const max = Math.max(1, ...groups.flatMap((g) => g.tools.map((t) => t.count)))
  return (
    <section className={a.plate} aria-labelledby="atlas-tools">
      <PlateHead id="atlas-tools" title="Tools, by how many projects used them" note="The longest bar is the tool used most often across the published work." />
      <div className={s.toolGroups}>
        {groups.map((g) => (
          <div key={g.id} className={s.toolGroup}>
            <h3>{g.label}</h3>
            <ul>
              {g.tools.slice(0, 8).map((t) => (
                <li key={t.id} className={s.tool}>
                  <span>{t.name}</span>
                  <i style={{ width: `${(t.count / max) * 100}%` }} aria-hidden="true" />
                  <span>{t.count}<span className={a.hidden}> {t.count === 1 ? 'project' : 'projects'}</span></span>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      <Foot n={plate}>Counted from the technologies each published project lists; at most eight tools per group are drawn. {source(site)}</Foot>
    </section>
  )
}

/* ---- languages ----------------------------------------------------- */

const INKS = ['var(--n10)', 'var(--n8)', 'var(--n6)', 'var(--n5)', 'var(--n4)', 'var(--n3)', 'var(--n2)']

function Languages({ mix, plate }: { mix: NonNullable<ReturnType<typeof languageMix>>; plate: number }) {
  const top = mix.languages.slice(0, INKS.length - 1)
  const rest = mix.languages.slice(INKS.length - 1).reduce((sum, l) => sum + l.share, 0)
  const rows = rest > 0.0005 ? [...top, { name: 'Others', share: rest }] : top
  const day = formatDay(mix.syncedAt)
  return (
    <section className={a.plate} aria-labelledby="atlas-languages">
      <PlateHead id="atlas-languages" title={`Languages across ${mix.repos} public repositories`} note="Each repository counts once, divided by the languages in it." />
      <div className={s.mix} aria-hidden="true">
        {rows.map((l, i) => <span key={l.name} style={{ flexGrow: l.share, background: INKS[i] }} />)}
      </div>
      <ul className={s.mixList}>
        {rows.map((l, i) => (
          <li key={l.name}>
            <i style={{ background: INKS[i] }} aria-hidden="true" />
            <b>{l.name}</b>
            <span>{(l.share * 100).toFixed(l.share < 0.1 ? 1 : 0)}%</span>
          </li>
        ))}
      </ul>
      <Foot n={plate}>Shares of code as GitHub measures it, by bytes, in each repository the sync includes.{day ? ` Source: GitHub, ${day}.` : ''}</Foot>
    </section>
  )
}
