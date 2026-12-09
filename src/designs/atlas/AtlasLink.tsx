'use client'

import Link from 'next/link'
import { useSyncExternalStore, type ComponentProps } from 'react'
import { PREVIEW_QUERY } from '../registry'

/* A link between Atlas pages. While Atlas is shown as a query preview (?design=atlas, the admin's frames), the
   next page must be asked for in Atlas too, or its prefetch and the navigation would fetch the published design
   (and its scripts). The page is prerendered without the query, so the server renders the plain address and the
   browser adds the query right after hydration, never during it. */
const never = () => () => {}
const previewing = () => new URLSearchParams(window.location.search).get(PREVIEW_QUERY) === 'atlas'

export function AtlasLink({ href, prefetch, ...rest }: Omit<ComponentProps<typeof Link>, 'href'> & { href: string }) {
  // null while hydrating: the address is not final yet, so nothing is prefetched until it is.
  const keep = useSyncExternalStore(never, previewing, () => null)
  return (
    <Link
      href={keep ? `${href}${href.includes('?') ? '&' : '?'}${PREVIEW_QUERY}=atlas` : href}
      prefetch={keep === null ? false : prefetch}
      {...rest}
    />
  )
}
