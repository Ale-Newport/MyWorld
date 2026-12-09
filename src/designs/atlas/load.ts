import { cache } from 'react'
import { loadSite } from '@/server/site'
import { deriveSite } from '@/cms/derive'

/** The published site as the Atlas pages read it: derived once per request, shared by the layout and the page. */
export const atlasSite = cache(async () => {
  const { doc, preview } = await loadSite()
  return { doc, preview, site: deriveSite(doc, { preview }) }
})
