import { consent } from '@/components/analytics/consent'

// Read the choice at the point of use, even after a game has already started.
export const progressStorage = {
  getItem(key: string) { return consent()?.preferences ? localStorage.getItem(key) : null },
  setItem(key: string, value: string) { if (consent()?.preferences) localStorage.setItem(key, value) },
}
