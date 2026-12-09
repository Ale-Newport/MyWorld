import { DesignAdmin } from '@/admin/DesignAdmin'
import { EDITOR } from '@/server/mode'

export const metadata = { title: 'Design' }

/* Both admins choose the design: the editor saves and publishes it with the draft, the deployed admin commits the
   settings to the repository. Either way the website rebuilds with it. */
export default function DesignPage() {
  return <DesignAdmin editor={EDITOR} />
}
