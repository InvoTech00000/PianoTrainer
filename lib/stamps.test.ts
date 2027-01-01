import { describe, expect, it } from 'vitest'
import { summariseStamps, verdictLine } from './stamps'

/** Notes whose arrival is `late[i]` ms after the stamp; null means no stamp. */
const notes = (late: (number | null)[]) =>
  late.map((ms, i) => ({
    stampedAt: ms === null ? null : 1000 * (i + 1),
    arrivedAt: 1000 * (i + 1) + (ms ?? 0),
  }))

const verdict = (late: (number | null)[]) => summariseStamps(notes(late)).verdict
const ten = (f: (i: number) => number | null) => Array.from({ length: 10 }, (_, i) => f(i))

describe('summariseStamps', () => {
  it('needs 10 notes', () => {
    expect(verdict([])).toBe('not-enough')
    const nine = summariseStamps(notes([1, 2, 3, 4, 5, 6, 7, 8, 9]))
    expect(nine).toMatchObject({ count: 9, verdict: 'not-enough', median: 5, min: 1, max: 9 })
  })

  it('says missing when more than half have no stamp', () => {
    expect(verdict(ten((i) => (i < 6 ? null : 3)))).toBe('missing')
    const none = summariseStamps(notes(ten(() => null)))
    expect(none).toMatchObject({ verdict: 'missing', median: null, min: null, max: null })
  })

  it('says partly-missing when any stamp is missing', () => {
    expect(verdict(ten((i) => (i < 5 ? null : 10)))).toBe('partly-missing')
    expect(verdict(ten((i) => (i === 0 ? null : 10)))).toBe('partly-missing')
  })

  it('says other-clock only for a steady median below -1 or above 1000', () => {
    expect(verdict(ten((i) => 5000 + i * 5))).toBe('other-clock')
    expect(verdict(ten((i) => -5000 - i))).toBe('other-clock')
    expect(verdict(ten((i) => 5000 + i * 20))).toBe('unreliable')
    expect(verdict(ten(() => 200))).toBe('late')
    expect(verdict(ten(() => 50))).toBe('late')
  })

  it('says unreliable when any note is stamped after it arrived', () => {
    expect(verdict(ten((i) => (i === 0 ? -2 : 10)))).toBe('unreliable')
  })

  it('says close when the median is under 5 ms, which proves nothing either way', () => {
    expect(verdict(ten(() => 0))).toBe('close')
    expect(verdict(ten((i) => (i % 7 === 0 ? 1 : 0)))).toBe('close')
    expect(verdict(ten((i) => (i % 5 === 0 ? 0.3 : 0.02)))).toBe('close')
    expect(verdict(ten((i) => (i === 0 ? -1 : 4.9)))).toBe('close')
  })

  it('does not let one slow note turn arrival stamps into good or late', () => {
    expect(verdict([...Array(19).fill(0.05), 6])).toBe('close')
    expect(verdict([...Array(199).fill(1), 120])).toBe('close')
  })

  it('says good from a median of 5 to 30 with the 95th percentile under 100', () => {
    expect(verdict(ten(() => 5))).toBe('good')
    expect(verdict(ten((i) => (i === 0 ? 99 : 30)))).toBe('good')
    expect(verdict([...Array(19).fill(10), 500])).toBe('good')
  })

  it('says late for a median over 30, or a 95th percentile of 100 or more', () => {
    expect(verdict(ten(() => 30.1))).toBe('late')
    expect(verdict(ten((i) => 50 + i * 5))).toBe('late')
    // Nearest rank: of 20 notes the 95th percentile is the 19th.
    expect(verdict([...Array(18).fill(10), 100, 100])).toBe('late')
    expect(verdict([...Array(18).fill(1), 100, 100])).toBe('late')
    expect(verdict(ten((i) => (i === 0 ? 100 : 10)))).toBe('late')
  })
})

describe('verdictLine', () => {
  it('puts the word and its plain sentence together', () => {
    expect(verdictLine('close')).toBe(
      'close (within a few ms of arriving. Cannot tell if the browser stamped the key press or the arrival)',
    )
    expect(verdictLine('other-clock')).toBe('other-clock (steady, but off by a fixed amount)')
    expect(verdictLine('good')).toBe('good (made before the note reached the page)')
    expect(verdictLine('late')).toBe('late (notes reach the page late, or the stamps are off)')
  })
})
