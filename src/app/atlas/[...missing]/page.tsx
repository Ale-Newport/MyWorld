import { notFound } from 'next/navigation'

/* Every address no page answers while Atlas serves the site (designFallbacks in src/designs/registry.ts) lands here,
   so the visitor gets Atlas's own not-found page, in its own frame, with a 404 status. */
export default function Missing(): never {
  notFound()
}
