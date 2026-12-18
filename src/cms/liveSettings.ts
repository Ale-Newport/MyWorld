import type { SiteDocument } from './schema.ts'

export type LiveSettings = { settings?: unknown; opening?: unknown }

const openingOf = (doc: SiteDocument | null) => doc?.journeys.home.sections.find(s => s.id === 'prelude')?.opening

/** Send only what changed since the last publish. An opening change alone
    must not restore stale settings from a previous deployment. */
export function liveSettings(doc: SiteDocument, published: SiteDocument | null): LiveSettings {
  const changes: LiveSettings = {}
  if (JSON.stringify(doc.settings) !== JSON.stringify(published?.settings)) changes.settings = doc.settings
  if (openingOf(doc) !== openingOf(published)) changes.opening = openingOf(doc)
  return changes
}

/** Merge only the permitted fields into the latest repository document.
    The result still goes through full site validation before committing. */
export function withLiveSettings(doc: SiteDocument, changes: LiveSettings) {
  const settings = changes.settings === undefined ? doc.settings : changes.settings
  if (changes.opening === undefined) return { ...doc, settings }
  const home = doc.journeys.home
  const sections = home.sections.map(s => s.id === 'prelude' ? { ...s, opening: changes.opening } : s)
  return { ...doc, settings, journeys: { ...doc.journeys, home: { ...home, sections } } }
}
