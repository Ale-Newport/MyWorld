import { GitHubAdmin } from '@/admin/github/GitHubAdmin'

export const metadata = { title: 'GitHub projects' }

/* The daily GitHub synchronisation (server/github-sync): in the deployed admin and in the editor, each with its own store. */
export default function GitHubPage() {
  return <GitHubAdmin />
}
