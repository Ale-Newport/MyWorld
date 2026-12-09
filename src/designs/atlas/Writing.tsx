import { AtlasLink as Link } from './AtlasLink'
import { formatPostDate, readingMinutes, type PostLink, type PostSummary } from '@/cms/blog'
import { renderMarkdown } from '@/cms/markdown'
import type { BlogPost } from '@/cms/schema'
import a from './atlas.module.css'
import s from './pages.module.css'

/* The blog, set as an atlas sets its essays: a dated index, then
   each piece at one measure with nothing beside it. */

export function WritingIndex({ posts, unavailable }: { posts: PostSummary[]; unavailable: boolean }) {
  return (
    <section className={a.plate} aria-labelledby="writing">
      <header className={a.plateHead}>
        <h1 className={a.plateTitle} id="writing">Blog</h1>
        <p className={a.plateNote}>{unavailable ? 'The posts cannot be read just now.' : `${posts.length} ${posts.length === 1 ? 'post' : 'posts'}, newest first.`}</p>
      </header>
      {unavailable ? (
        <p className={s.notice}>The blog is unavailable for a moment. The rest of the site is unaffected; please come back a little later.</p>
      ) : posts.length ? (
        <ol className={s.posts}>
          {posts.map((p) => (
            <li key={p.slug}>
              <time dateTime={p.date}>{formatPostDate(p.date)}</time>
              <div>
                <h2><Link href={`/blog/${p.slug}`}>{p.title}</Link></h2>
                {p.excerpt ? <p>{p.excerpt}</p> : null}
              </div>
              <span className={s.minutes}>{p.minutes} min read</span>
            </li>
          ))}
        </ol>
      ) : (
        <p className={s.notice}>Nothing published yet.</p>
      )}
    </section>
  )
}

export function Post({ post, newer, older }: { post: BlogPost; newer: PostLink | null; older: PostLink | null }) {
  return (
    <article className={s.post}>
      <header className={s.postHead}>
        <p className={s.trail}><Link href="/blog">Blog</Link></p>
        <h1 className={s.postTitle}>{post.title}</h1>
        <p className={s.postMeta}>
          <time dateTime={post.date}>{formatPostDate(post.date)}</time>
          <span>{readingMinutes(post.body)} min read</span>
          {post.tags.length ? <span>{post.tags.join(', ')}</span> : null}
        </p>
        {post.excerpt ? <p className={s.lede}>{post.excerpt}</p> : null}
      </header>
      {post.cover ? (
        <figure className={s.cover}>
          <img src={post.cover} alt={post.coverAlt ?? ''} decoding="async" />
        </figure>
      ) : null}
      <div className={s.prose}>{renderMarkdown(post.body, { firstHeading: 2 })}</div>
      {newer || older ? (
        <nav className={s.pager} aria-label="More posts">
          {older ? <Link href={`/blog/${older.slug}`} rel="prev"><span>Older</span>{older.title}</Link> : <span />}
          {newer ? <Link href={`/blog/${newer.slug}`} rel="next" className={s.pagerNext}><span>Newer</span>{newer.title}</Link> : null}
        </nav>
      ) : null}
    </article>
  )
}
