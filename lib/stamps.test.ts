import { describe, expect, it } from 'vitest'
import { summariseStamps } from './stamps'

/** Notes whose arrival is `late[i]` ms after the stamp; null means no stamp. */
const notes = (late: (number | null)[]) =>
  late.map((ms, i) => ({
    stampedAt: ms === null ? null : 1000 * (i + 1),
    arrivedAt: 1000 * (i + 1) + (ms ?? 0),
  }))

describe('summariseStamps', () => {
  it('needs 10 notes', () => {
    expect(summariseStamps([]).verdict).toBe('not-enough')
    const nine = summariseStamps(notes([1, 2, 3, 4, 5, 6, 7, 8, 9]))
    expect(nine).toMatchObject({ count: 9, verdict: 'not-enough', median: 5, min: 1, max: 9 })
  })

  it('says missing when most notes have no stamp', () => {
    const s = summariseStamps(notes([null, null, null, null, null, null, 1, 2, 3, 4]))
    expect(s.verdict).toBe('missing')
  })

  it('has no numbers when no note has a stamp', () => {
    const s = summariseStamps(notes(Array(10).fill(null)))
    expect(s).toMatchObject({ verdict: 'missing', median: null, min: null, max: null, onArrival: false })
  })

  it('says good for small delays', () => {
    const s = summariseStamps(notes([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]))
    expect(s).toMatchObject({ count: 10, verdict: 'good', median: 5.5, min: 1, max: 10, onArrival: false })
  })

  it('accepts the edges of good', () => {
    expect(summariseStamps(notes([-1, -1, -1, -1, -1, -1, -1, -1, -1, 99])).verdict).toBe('good')
    expect(summariseStamps(notes([30, 30, 30, 30, 30, 30, 30, 30, 30, 99])).verdict).toBe('good')
  })

  it('says other-clock for a steady offset', () => {
    const s = summariseStamps(notes([5000, 5010, 5020, 5030, 5040, 5050, 5005, 5015, 5025, 5035]))
    expect(s.verdict).toBe('other-clock')
  })

  it('says unreliable when the numbers jump', () => {
    expect(summariseStamps(notes([1, 2, 3, 4, 5, 6, 7, 8, 9, 150])).verdict).toBe('unreliable')
    expect(summariseStamps(notes([40, 41, 42, 43, 44, 45, 46, 47, 48, 200])).verdict).toBe('unreliable')
  })

  it('notices a browser that stamps on arrival', () => {
    expect(summariseStamps(notes(Array(10).fill(0))).onArrival).toBe(true)
    expect(summariseStamps(notes([0.01, 0.05, 0, 0.02, 0.09, 0.03, 0, 0.01, 0.02, 0.04])).onArrival).toBe(true)
    expect(summariseStamps(notes(Array(10).fill(7))).onArrival).toBe(true)
    expect(summariseStamps(notes([7])).onArrival).toBe(false)
  })
})
