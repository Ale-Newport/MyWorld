import type { SiteContent } from '@/cms/derive'
import { onRequest } from './data'
import { Mail } from './Field'
import a from './atlas.module.css'
import s from './pages.module.css'

/* How to reach the author, on the first screen: the address large
   enough to read across a room, every other channel in one list. */
export function Contact({ site }: { site: SiteContent }) {
  const email = site.contact.find((c) => c.href.startsWith('mailto:'))
  const others = site.contact.filter((c) => c !== email)
  return (
    <section className={cx(a.plate, s.contact)} aria-labelledby="contact">
      <header className={a.plateHead}>
        <h1 className={a.plateTitle} id="contact">Contact</h1>
        <p className={a.plateNote}>{site.profile.location ? `Based in ${site.profile.location}.` : null}</p>
      </header>
      <div className={s.contactGrid}>
        <div>
          <p className={s.contactLead}>For roles, collaborations or a question about any of the work, email is quickest.</p>
          {email ? <a className={s.contactMail} href={email.href} translate="no"><Mail value={email.value} /></a> : null}
        </div>
        <ul className={s.channels}>
          {others.map((c) => (
            <li key={c.id}>
              {onRequest(c) ? (
                <p><span>{c.label}</span><span>On request</span></p>
              ) : (
                <a href={c.href} {...(c.href.startsWith('http') ? { target: '_blank', rel: 'noopener noreferrer' } : {})}>
                  <span>{c.label}</span>
                  <span>{c.value}</span>
                </a>
              )}
            </li>
          ))}
        </ul>
      </div>
    </section>
  )
}

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ')
