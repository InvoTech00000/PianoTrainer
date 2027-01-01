export interface StampSample {
  stampedAt: number | null
  arrivedAt: number
}

// A small lateness cannot tell a stamp made at the key press from one made on
// arrival, so the verdict is the only claim made, and it claims no more than that.
const VERDICT_TEXT = {
  'not-enough': 'under 10 notes, play more',
  missing: 'most notes have no time stamp',
  'partly-missing': 'some notes have no time stamp',
  'other-clock': 'steady, but off by a fixed amount',
  unreliable: 'the time stamps cannot be trusted',
  close: 'within a few ms of arriving. Cannot tell if the browser stamped the key press or the arrival',
  good: 'made before the note reached the page',
  late: 'notes reach the page late, or the stamps are off',
}

export type StampVerdict = keyof typeof VERDICT_TEXT

export const verdictLine = (verdict: StampVerdict) => `${verdict} (${VERDICT_TEXT[verdict]})`

export interface StampSummary {
  /** Notes looked at, with or without a stamp. */
  count: number
  missing: number
  /** arrivedAt - stampedAt, in ms. Null when no note had a stamp. */
  median: number | null
  min: number | null
  max: number | null
  verdict: StampVerdict
}

function judge(
  count: number,
  missing: number,
  median: number,
  min: number,
  max: number,
  p95: number,
): StampVerdict {
  if (count < 10) return 'not-enough'
  if (missing > count / 2) return 'missing'
  if (missing > 0) return 'partly-missing'
  if (median < -1 || median > 1000) return max - min < 60 ? 'other-clock' : 'unreliable'
  if (min < -1) return 'unreliable'
  // The 95th percentile, not the worst note: one slow note must not decide a whole run.
  if (median > 30 || p95 >= 100) return 'late'
  return median < 5 ? 'close' : 'good'
}

export function summariseStamps(samples: readonly StampSample[]): StampSummary {
  const late = samples
    .flatMap((s) => (s.stampedAt === null ? [] : [s.arrivedAt - s.stampedAt]))
    .sort((a, b) => a - b)
  const count = samples.length
  const missing = count - late.length
  const half = Math.floor(late.length / 2)
  const median = late.length === 0 ? null : late.length % 2 ? late[half]! : (late[half - 1]! + late[half]!) / 2
  const min = late[0] ?? null
  const max = late[late.length - 1] ?? null
  // With no stamps at all, the count rules answer before the numbers are read.
  const p95 = late[Math.ceil((late.length * 95) / 100) - 1] // nearest rank
  const verdict = judge(count, missing, median ?? 0, min ?? 0, max ?? 0, p95 ?? 0)

  return { count, missing, median, min, max, verdict }
}
