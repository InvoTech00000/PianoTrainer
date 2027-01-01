import { describe, expect, it } from 'vitest'
import { countInStorage } from './memory'

const fakeStorage = () => {
  const data = new Map<string, string>()
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
  }
}

const first = new Date('2027-01-01T10:00:00Z')
const later = new Date('2027-01-02T10:00:00Z')

describe('countInStorage', () => {
  it('counts visits and keeps the first date', () => {
    const storage = fakeStorage()
    expect(countInStorage(() => storage, first)).toEqual({ ok: true, visits: 1, since: first.toISOString() })
    expect(countInStorage(() => storage, later)).toEqual({ ok: true, visits: 2, since: first.toISOString() })
  })

  it('starts again over rubbish', () => {
    const storage = fakeStorage()
    storage.setItem('piano-test-visits', 'not json')
    expect(countInStorage(() => storage, first)).toMatchObject({ ok: true, visits: 1 })
  })

  it('reports a store that throws', () => {
    const result = countInStorage(() => {
      throw new Error('no storage')
    }, first)
    expect(result).toEqual({ ok: false, error: 'no storage' })
  })
})
