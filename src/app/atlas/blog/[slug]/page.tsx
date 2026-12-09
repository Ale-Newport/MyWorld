import { notFound } from 'next/navigation'
import { adjacentPosts, linkTo, listedPosts } from '@/cms/blog'
import { postMetadata } from '@/designs/metadata'
import { Post, WritingIndex } from '@/designs/atlas/Writing'
import { readPublished } from '@/app/(site)/blog/published'

export const dynamic = 'force-dynamic'

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  return postMetadata((await params).slug, await readPublished())
}

export default async function AtlasPost({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const { ok, posts } = await readPublished()
  if (!ok) return <WritingIndex posts={[]} unavailable />
  const list = listedPosts(posts)
  const post = list.find((p) => p.slug === slug)
  if (!post) notFound()
  const { newer, older } = adjacentPosts(list, post.slug)
  return <Post post={post} newer={linkTo(newer)} older={linkTo(older)} />
}
