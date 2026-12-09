import { atlasSite } from '@/designs/atlas/load'
import { Home } from '@/designs/atlas/Home'

export default async function AtlasHome() {
  const { site } = await atlasSite()
  return <Home site={site} />
}
