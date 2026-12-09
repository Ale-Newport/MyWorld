import { contactMetadata } from '@/designs/metadata'
import { atlasSite } from '@/designs/atlas/load'
import { Contact } from '@/designs/atlas/Contact'

export const generateMetadata = contactMetadata

export default async function AtlasContact() {
  const { site } = await atlasSite()
  return <Contact site={site} />
}
