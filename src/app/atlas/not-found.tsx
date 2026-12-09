import { AtlasLink as Link } from '@/designs/atlas/AtlasLink'
import a from '@/designs/atlas/atlas.module.css'

export default function AtlasNotFound() {
  return (
    <section className={a.plate} aria-labelledby="missing">
      <header className={a.plateHead}>
        <h1 className={a.plateTitle} id="missing">This page is not on the map</h1>
      </header>
      <p style={{ marginTop: 24, maxWidth: '60ch' }}>
        The address may have changed, or the project may no longer be published. <Link href="/projects">Every published project</Link> is in the register.
      </p>
    </section>
  )
}
