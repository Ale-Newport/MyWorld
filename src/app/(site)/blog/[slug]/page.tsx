import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { adjacentPosts, linkTo, listedPosts } from '@/cms/blog'
import { BlogIndex } from '@/components/blog/BlogIndex'
import { PostPage } from '@/components/blog/PostPage'
import { postMetadata } from '@/designs/metadata'
import { readPublished } from '../published'

/* One published post, read from the database on every request (no
   static params: a post is here the moment it is published). A draft
   or an unknown address is a 404; without the database, the blog's
   calm "unavailable" page rather than an error. */

export const dynamic = 'force-dynamic'

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params
  return postMetadata(slug, await readPublished())
}

export default async function BlogPostRoute({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const { ok, posts } = await readPublished()
  if (!ok) return <BlogIndex posts={[]} unavailable />
  const list = listedPosts(posts)
  const post = list.find((p) => p.slug === slug)
  if (!post) notFound()
  const { newer, older } = adjacentPosts(list, post.slug)
  return <PostPage post={post} newer={linkTo(newer)} older={linkTo(older)} />
}
