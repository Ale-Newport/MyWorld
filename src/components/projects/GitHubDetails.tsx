import { renderMarkdown } from '@/cms/markdown'
import type { CatalogRepo } from '@/cms/catalog'
import page from './ProjectPage.module.css'
import styles from './GitHubDetails.module.css'

/* ============================================================
   WHAT A REPOSITORY SAYS, ON ITS PROJECT'S PAGE

   For a project made from a GitHub repository (the daily sync,
   server/github-sync): its feature lines, verbatim from the README,
   the facts GitHub reports, and the README itself. Rendered on the
   server from the published catalogue: the README is Markdown the
   sync already sanitised, and it becomes React elements here
   (cms/markdown), never HTML — nothing in it can run on the page.
   ============================================================ */

const date = (iso: string) => {
  const t = Date.parse(iso)
  return Number.isFinite(t) ? new Date(t).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }) : null
}

export function GitHubDetails({ repo }: { repo: CatalogRepo & { readme: string | null } }) {
  const facts = [
    repo.stars > 0 && `${repo.stars} star${repo.stars === 1 ? '' : 's'}`,
    repo.forks > 0 && `${repo.forks} fork${repo.forks === 1 ? '' : 's'}`,
    repo.license && (repo.license.spdx ?? repo.license.name),
    repo.release && `Latest release ${repo.release.tag}`,
    date(repo.pushedAt) && `Updated ${date(repo.pushedAt)}`,
  ].filter(Boolean) as string[]
  const languages = repo.languages.filter((l) => l.share >= 0.01).slice(0, 6)
  return (
    <>
      {repo.features.length > 0 && (
        <section className={page.section} aria-labelledby="features-title">
          <h2 id="features-title" className={page.sectionTitle}>Features</h2>
          <ul className={page.facts}>{repo.features.map((f, i) => <li key={i}>{f}</li>)}</ul>
        </section>
      )}
      <section className={page.section} aria-labelledby="github-title">
        <h2 id="github-title" className={page.sectionTitle}>On GitHub</h2>
        {facts.length > 0 && <p className={styles.facts}>{facts.join(' · ')}</p>}
        {languages.length > 0 && (
          <ul className={styles.languages} aria-label="Languages">
            {languages.map((l) => <li key={l.name}><span>{l.name}</span> <span className={styles.share}>{(l.share * 100).toFixed(l.share < 0.1 ? 1 : 0)}%</span></li>)}
          </ul>
        )}
        {repo.readme && <div className={styles.readme}>{renderMarkdown(repo.readme, { firstHeading: 3, remoteImagesAsLinks: true })}</div>}
        <p className={styles.source}>From <a href={repo.url} target="_blank" rel="noopener noreferrer">{repo.fullName}</a>{repo.readme ? '’s README' : ''}, synchronised daily.</p>
      </section>
    </>
  )
}
