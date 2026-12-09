import { blogMetadata } from '@/designs/metadata'
import { listedPosts, summarisePost } from '@/cms/blog'
import { BlogIndex } from '@/components/blog/BlogIndex'
import { readPublished } from './published'

/* ============================================================
   /blog
   The posts written in the deployed admin, newest first, read
   from the database on every request (server/blog.ts): a post is
   here as soon as it is published, with no build. The rest of the
   site stays prerendered from the repository. Without the
   database the page says the blog is unavailable, calmly.
   ============================================================ */

export const dynamic = 'force-dynamic'

export const generateMetadata = blogMetadata

export default async function BlogRoute() {
  const { ok, posts } = await readPublished()
  return <BlogIndex posts={listedPosts(posts).map(summarisePost)} unavailable={!ok} />
}
