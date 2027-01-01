export interface StampSample {
  stampedAt: number | null
  arrivedAt: number
}

export type StampVerdict = 'not-enough' | 'missing' | 'good' | 'other-clock' | 'unreliable'

export interface StampSummary {
  /** Notes looked at, with or without a stamp. */
  count: number
  missing: number
  /** arrivedAt - stampedAt, in ms. Null when no note had a stamp. */
  median: number | null
  min: number | null
  max: number | null
  verdict: StampVerdict
  /** Every difference is the same or next to nothing: the browser stamps on arrival. */
  onArrival: boolean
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
  const onArrival =
    late.length > 1 && (max! - min! < 1e-6 || late.every((ms) => Math.abs(ms) < 0.1))

  let verdict: StampVerdict
  if (count < 10) verdict = 'not-enough'
  else if (median === null || missing > count / 2) verdict = 'missing'
  else if (median >= -1 && median <= 30) verdict = max! < 100 ? 'good' : 'unreliable'
  else verdict = max! - min! < 60 ? 'other-clock' : 'unreliable'

  return { count, missing, median, min, max, verdict, onArrival }
}
