import { AtlasLink as Link } from './AtlasLink'
import type { CSSProperties, ReactNode } from 'react'
import type { SiteContent } from '@/cms/derive'
import type { ProjectSection } from '@/cms/schema'
import { renderRich } from '@/cms/rich'
import { fieldColor, isLightField, onField, Swatch } from './Field'
import a from './atlas.module.css'
import { avifOf, fieldLabel, fieldOf, formatDay, languagesOf, madeFor, repoOf, yearOf } from './data'
import s from './pages.module.css'

/* ============================================================
   ONE PROJECT: ITS SHEET

   The facts first and side by side with the picture, the account
   after, at one measure. GitHub's facts are shown where the
   project has a repository the sync knows, and say so; nothing on
   the sheet is inferred. Handcrafted sections follow in the order
   the author gave them.
   ============================================================ */

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ')

type Vars = CSSProperties & Record<`--${string}`, string>
type P = SiteContent['projects'][number]

const external = (href: string) => (href.startsWith('http') ? { target: '_blank', rel: 'noopener noreferrer' } : {})

function paragraphs(text: string): ReactNode {
  return text.split(/\n{2,}/).map((t, i) => <p key={i}>{renderRich(t)}</p>)
}

function Section({ section }: { section: ProjectSection }) {
  if (section.hidden) return null
  const items = section.items ?? []
  return (
    <section className={s.block} aria-labelledby={`section-${section.id}`}>
      <h2 id={`section-${section.id}`}>{section.title}</h2>
      {section.type === 'text' && section.body !== undefined ? <div className={s.prose}><p>{renderRich(section.body)}</p></div> : null}
      {section.type === 'facts' ? <ul className={s.factList}>{items.map((it, i) => <li key={i}>{it.value}</li>)}</ul> : null}
      {section.type === 'metrics' ? (
        <dl className={s.metricRow}>{items.map((it, i) => <div key={i}><dt>{it.label}</dt><dd>{it.value}</dd></div>)}</dl>
      ) : null}
      {section.type === 'gallery' ? (
        <div className={s.gallery}>
          {items.filter((it) => it.src).map((it, i) => (
            <figure key={i}>
              <img src={it.src} alt={it.alt ?? ''} loading="lazy" decoding="async" />
              {it.label ? <figcaption>{it.label}</figcaption> : null}
            </figure>
          ))}
        </div>
      ) : null}
      {section.type === 'video'
        ? items.filter((it) => it.src).map((it, i) => (
            <figure key={i} className={s.video}>
              <video src={it.src} controls playsInline preload="metadata" aria-label={it.alt || it.label || section.title} />
              {it.label ? <figcaption>{it.label}</figcaption> : null}
            </figure>
          ))
        : null}
      {section.type === 'links' ? (
        <ul className={s.linkList}>
          {items.filter((it) => it.href).map((it, i) => <li key={i}><a href={it.href} {...external(it.href!)}>{it.label || it.href}</a></li>)}
        </ul>
      ) : null}
      {section.type === 'table' && section.table ? (
        <div className={s.tableWrap}>
          <table className={s.dataTable}>
            {section.table.caption ? <caption>{section.table.caption}</caption> : null}
            {section.table.header ? (
              <thead><tr>{section.table.columns.map((c) => <th key={c.id} scope="col" style={{ textAlign: c.align, width: c.width }}>{c.label}</th>)}</tr></thead>
            ) : null}
            <tbody>
              {section.table.rows.map((r) => (
                <tr key={r.id}>
                  {section.table!.columns.map((c, i) =>
                    i === 0 && section.table!.header ? <th key={c.id} scope="row" style={{ textAlign: c.align }}>{r.cells[c.id]}</th> : <td key={c.id} style={{ textAlign: c.align }}>{r.cells[c.id]}</td>,
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </section>
  )
}

function Picture({ src, alt, className, width, height }: { src: string; alt: string; className?: string; width: number; height: number }) {
  const avif = avifOf(src)
  return (
    <picture>
      {avif ? <source type="image/avif" srcSet={avif} /> : null}
      {/* Above the fold on every sheet. */}
      <img className={className} src={src} alt={alt} width={width} height={height} fetchPriority="high" decoding="async" />
    </picture>
  )
}

export function ProjectSheet({ site, p, readme, features = [] }: { site: SiteContent; p: P; readme?: ReactNode; features?: string[] }) {
  const field = fieldOf(site, p)
  const repo = repoOf(site, p.id)
  const langs = languagesOf(site, p)
  const measured = langs.some((l) => l.share !== null)
  const tech = site.techByProject[p.id]?.map((id) => site.techById[id]?.name ?? id) ?? []
  const built = tech.length ? tech : p.technologies
  const who = madeFor(p)
  const [desktop, mobile] = p.assets.screenshots
  const repoUrl = p.repository ?? repo?.url ?? null
  const live = p.liveUrl ?? repo?.homepage ?? null
  const list = site.projects
  const at = list.findIndex((x) => x.id === p.id)
  const prev = at > 0 ? list[at - 1] : null
  const next = at >= 0 && at < list.length - 1 ? list[at + 1] : null
  const links = p.links.filter((l) => l.href !== repoUrl && l.href !== live)

  return (
    <article className={s.sheet}>
      <header className={s.sheetHead}>
        <p className={s.trail}>
          <Link href="/projects">Projects</Link>
          <span aria-hidden="true">/</span>
          <span><Swatch field={field} /> {fieldLabel(field)}</span>
        </p>
        <h1 className={s.sheetTitle}>{p.title}</h1>
        <p className={s.lede}>{p.shortDescription}</p>
      </header>

      <div className={cx(s.sheetGrid, !desktop && s.sheetGridPlain)}>
        {desktop ? (
          <figure className={s.sheetFigure} style={{ '--c': fieldColor(field), '--on': onField(field) } as Vars}>
            <div className={cx(s.shots, mobile && s.withPhone)}>
              <Picture src={desktop} alt={`${p.title}, the home page on a desktop screen`} className={s.desktopShot} width={1200} height={750} />
              {mobile ? <Picture src={mobile} alt={`${p.title}, the home page on a phone`} className={s.phoneShot} width={390} height={760} /> : null}
            </div>
          </figure>
        ) : (
          /* No picture: the project's square from the home page's first plate stands for it. */
          <div className={cx(s.sheetKey, isLightField(field) && a.edge)} style={{ '--c': fieldColor(field), '--on': onField(field) } as Vars} aria-hidden="true">
            <span>{yearOf(p) ?? p.year}</span>
          </div>
        )}

        <aside className={s.facts} aria-label="Facts">
          <dl>
            <dt>Field</dt>
            <dd><Swatch field={field} /> {fieldLabel(field)}</dd>
            <dt>When</dt>
            <dd>{p.dates ?? p.year}</dd>
            {who ? (<><dt>Made for</dt><dd>{who}</dd></>) : null}
            {built.length ? (<><dt>Built with</dt><dd>{built.join(', ')}</dd></>) : null}
            {repoUrl ? (<><dt>Repository</dt><dd><a href={repoUrl} {...external(repoUrl)}>{repoUrl.replace(/^https?:\/\/(www\.)?/, '')}</a></dd></>) : null}
            {live ? (<><dt>Live</dt><dd><a href={live} {...external(live)}>{live.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '')}</a></dd></>) : null}
          </dl>
          {measured ? (
            <div className={s.langs}>
              <p>Languages, by share of code</p>
              <ul>
                {langs.slice(0, 6).map((l) => (
                  <li key={l.name}>
                    <span>{l.name}</span>
                    <i style={{ width: `${Math.max(2, (l.share ?? 0) * 100)}%` }} aria-hidden="true" />
                    <span>{Math.round((l.share ?? 0) * 100)}%</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          {repo ? (
            <dl className={s.github}>
              {repo.stars ? (<><dt>Stars</dt><dd>{repo.stars}</dd></>) : null}
              {repo.forks ? (<><dt>Forks</dt><dd>{repo.forks}</dd></>) : null}
              {repo.release ? (<><dt>Release</dt><dd><a href={repo.release.url} {...external(repo.release.url)}>{repo.release.name || repo.release.tag}</a></dd></>) : null}
              {repo.license ? (<><dt>Licence</dt><dd>{repo.license.spdx ?? repo.license.name}</dd></>) : null}
              {repo.pushedAt ? (<><dt>Last change</dt><dd>{formatDay(repo.pushedAt)}</dd></>) : null}
            </dl>
          ) : null}
          {repo ? <p className={s.factSource}>Repository facts from GitHub{site.catalog?.syncedAt ? `, ${formatDay(site.catalog.syncedAt)}` : ''}.</p> : null}
        </aside>
      </div>

      <div className={s.account}>
        {p.description ? (
          <section className={s.block} aria-labelledby="about">
            <h2 id="about">About</h2>
            <div className={s.prose}>{paragraphs(p.description)}</div>
          </section>
        ) : null}
        {p.contribution ? (
          <section className={s.block} aria-labelledby="contribution">
            <h2 id="contribution">My part</h2>
            <div className={s.prose}>{paragraphs(p.contribution)}</div>
          </section>
        ) : null}
        {p.verifiedFacts.length ? (
          <section className={s.block} aria-labelledby="facts">
            <h2 id="facts">What it does</h2>
            <ul className={s.factList}>{p.verifiedFacts.map((f, i) => <li key={i}>{f}</li>)}</ul>
          </section>
        ) : null}
        {!p.verifiedFacts.length && features.length ? (
          <section className={s.block} aria-labelledby="features">
            <h2 id="features">Features</h2>
            <ul className={s.factList}>{features.map((f, i) => <li key={i}>{f}</li>)}</ul>
            <p className={s.factSource}>As listed in the repository’s README.</p>
          </section>
        ) : null}
        {p.metrics.length ? (
          <section className={s.block} aria-labelledby="numbers">
            <h2 id="numbers">In numbers</h2>
            <dl className={s.metricRow}>
              {p.metrics.map((m) => (
                <div key={m.label}><dt>{m.label}{m.note ? <small>{m.note}</small> : null}</dt><dd>{m.value}</dd></div>
              ))}
            </dl>
          </section>
        ) : null}
        {p.sections.map((sec) => <Section key={sec.id} section={sec} />)}
        {readme ? (
          <section className={s.block} aria-labelledby="readme">
            <h2 id="readme">From the repository’s README</h2>
            <div className={cx(s.prose, s.readme)}>{readme}</div>
          </section>
        ) : null}
        {links.length ? (
          <section className={s.block} aria-labelledby="links">
            <h2 id="links">Links</h2>
            <ul className={s.linkList}>{links.map((l) => <li key={l.href}><a href={l.href} {...external(l.href)}>{l.label}</a></li>)}</ul>
          </section>
        ) : null}
      </div>

      {prev || next ? (
        <nav className={s.pager} aria-label="More projects">
          {prev ? <Link href={`/projects/${prev.slug}`} rel="prev"><span>Previous</span>{prev.title}</Link> : <span />}
          {next ? <Link href={`/projects/${next.slug}`} rel="next" className={s.pagerNext}><span>Next</span>{next.title}</Link> : null}
        </nav>
      ) : null}
    </article>
  )
}
