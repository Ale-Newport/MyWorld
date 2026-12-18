/** A missing selection follows the catalogue. A saved selection is an ordered
 * allow-list of stable site ids, independent of GitHub names or sync order. */
export const SURFACES = ['projects', 'universe', 'world', 'clients'] as const
export type Surface = typeof SURFACES[number]
export type Placements = Partial<Record<Surface, string[]>>
export type Choice = { id: string; title: string; source: string; repository?: string }
// A separate key ensures that archiving a previously selected page never
// opts it into a GitHub-only listing. An admin must add it explicitly.
export const publicRepoId = (id: number) => 'github:' + id
export function canListRepoOnly(
  p: { status: string; privateSource?: boolean; hidden?: boolean } | undefined,
  repo: { linked: boolean; hidden: boolean },
) {
  return repo.linked && !repo.hidden && p?.status === 'archived' && !p.hidden && !p.privateSource
}

export const chapterProjects: Record<string, string> = {
  focus: 'gh-wyllex-web', gym: 'gym-app', chess: 'chess-assistant', stock: 'stock-market-simulator',
}

// The chapter anchor is still #focus. Older saved lists may include the
// former project as well as Wyllex. Prefer the editor's explicit Wyllex slot.
export function canonicalProjects(ids: string[]) {
  if (!ids.includes('focus')) return ids
  const wyllex = chapterProjects.focus
  return ids.includes(wyllex) ? ids.filter(id => id !== 'focus') : ids.map(id => id === 'focus' ? wyllex : id)
}

export function selectProjects<T extends { id: string }>(list: T[], ids?: string[]): T[] {
  if (!ids) return list
  const byId = new Map(list.map(p => [p.id, p]))
  return [...new Set(canonicalProjects(ids))].flatMap(id => byId.get(id) ?? [])
}

export function defaultShows(sections: { id: string; hidden?: boolean }[], ids: Set<string>) {
  return sections.flatMap(s => {
    if (s.hidden || !chapterProjects[s.id]) return []
    const id = chapterProjects[s.id]
    return ids.has(id) ? [id] : []
  })
}
