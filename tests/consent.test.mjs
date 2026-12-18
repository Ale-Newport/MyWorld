import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseConsent, saveChoices } from '../src/components/analytics/consent.ts'
import { progressStorage } from '../public/archipelago/preview/portfolio/world2/progress-storage.js'

test('optional consent is opt-in, versioned and independent for each purpose', () => {
  for (const v of [undefined, '', 'yes', 'v1.1.2', 'v2.1.1', 'v1.1.1-extra']) assert.equal(parseConsent(v), null)
  assert.deepEqual(parseConsent('v1.0.1'), { preferences:false, analytics:true })
  assert.deepEqual(parseConsent('v1.1.0'), { preferences:true, analytics:false })
})

test('island progress requires preferences permission on every read and write, including after revocation', t => {
  const prev = Object.fromEntries(['document','location','localStorage'].map(k => [k, Object.getOwnPropertyDescriptor(globalThis, k)]))
  t.after(() => {
    for (const [key, d] of Object.entries(prev)) {
      if (d) Object.defineProperty(globalThis, key, d)
      else delete globalThis[key]
    }
  })
  const data = new Map([['theme','dark']])
  let reads = 0
  const store = { getItem(key) { reads++; return data.get(key) }, setItem(key,val) { data.set(key,val) }, removeItem(key) { data.delete(key) } }
  for (const [key, value] of Object.entries({document:{cookie:''}, location:{protocol:'https:'}, localStorage:store})) {
    Object.defineProperty(globalThis, key, { value, configurable:true })
  }
  const key = 'archipelago-activities-v1'
  for (const cookie of ['', 'an_consent=v1.0.1']) {
    document.cookie = cookie
    progressStorage.setItem(key, 'a')
    assert.equal(progressStorage.getItem(key), null)
    assert.equal(data.has(key), false)
    assert.equal(reads, 0)
  }
  saveChoices({preferences:true,analytics:false})
  assert.match(document.cookie, /SameSite=Lax; Secure/)
  progressStorage.setItem(key,'b')
  assert.equal(progressStorage.getItem(key),'b')
  saveChoices({preferences:false,analytics:false})
  progressStorage.setItem(key,'c')
  assert.equal(progressStorage.getItem(key),null)
  assert.equal(reads,1)
  assert.equal(data.size,0)
})
