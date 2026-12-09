import { listedPosts, summarisePost } from '@/cms/blog'
import { blogMetadata } from '@/designs/metadata'
import { WritingIndex } from '@/designs/atlas/Writing'
import { readPublished } from '@/app/(site)/blog/published'

/* Read from the database on every request, like the original design's /blog. */
export const dynamic = 'force-dynamic'

export const generateMetadata = blogMetadata

export default async function AtlasBlog() {
  const { ok, posts } = await readPublished()
  return <WritingIndex posts={listedPosts(posts).map(summarisePost)} unavailable={!ok} />
}
