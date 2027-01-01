import type { ConnectResult, MidiDevice, PianoNote } from '../types/contract'
import type { MemoryResult } from './memory'
import { summariseStamps, verdictLine } from './stamps'

export interface SentNote {
  midi: number
  channel: number
  /** When it was due to sound, on the performance.now() clock. */
  at: number
}

/** A note that came back within 300 ms of the app sending the same one. */
export function isEcho(note: PianoNote, sent: readonly SentNote[]): boolean {
  return (
    note.on &&
    sent.some(
      (s) =>
        s.midi === note.midi && s.channel === note.channel && note.arrivedAt >= s.at && note.arrivedAt - s.at <= 300,
    )
  )
}

/** The latest press of a sound button, with the output it went to. */
export interface SoundTry {
  output: string
  failed: boolean
  answer: string | null
}

interface Size {
  width: number
  height: number
}

export interface ReportInput {
  date: Date
  userAgent: string
  screen: Size
  window: Size
  touchPoints: number
  https: boolean
  /** The latest Connect. Null until it was tried. */
  connection: ConnectResult | 'no-answer' | null
  everConnected: boolean
  devices: readonly MidiDevice[]
  notes: readonly PianoNote[]
  echoes: number
  chosenOutput: string | null
  noteTry: SoundTry | null
  clicksTry: SoundTry | null
  localStore: MemoryResult | null
  database: MemoryResult | null
  wakeLock: boolean
}

const NOT_TESTED = 'Not tested'

export function buildReport(r: ReportInput): string {
  const ons = r.notes.filter((n) => n.on)

  const latest = !r.connection
    ? NOT_TESTED
    : r.connection === 'no-answer'
      ? 'tried, no answer'
      : r.connection.ok
        ? 'worked'
        : `failed, ${r.connection.problem} (${r.connection.detail || 'no detail given'})`
  const connection = r.everConnected && latest !== 'worked' ? `${latest}. It worked earlier in this visit` : latest

  const devices = (title: string, kind: MidiDevice['kind']) => {
    if (!r.everConnected) return [`${title}: ${NOT_TESTED}`]
    const list = r.devices.filter((d) => d.kind === kind)
    if (list.length === 0) return [`${title}: none found`]
    return [
      `${title} (${list.length}):`,
      ...list.map(
        (d) =>
          `- ${d.name || 'no name'} | maker: ${d.maker || 'not given'} | ` +
          `${d.connected ? 'connected' : 'disconnected'}${d.problem ? ` | problem: ${d.problem}` : ''}`,
      ),
    ]
  }

  const notes = () => {
    if (!r.everConnected) return [`Notes received: ${NOT_TESTED}`]
    const channels = [...new Set(ons.map((n) => n.channel))].sort((a, b) => a - b)
    const velocities = ons.map((n) => n.velocity)
    const stamps = summariseStamps(ons)
    const ms = (value: number | null) => (value === null ? 'none' : `${value.toFixed(1)} ms`)
    return [
      `Notes received: ${ons.length}`,
      `Channels seen: ${channels.join(', ') || 'none'}`,
      ons.length
        ? `Velocity: lowest ${velocities.reduce((a, b) => Math.min(a, b))}, highest ${velocities.reduce((a, b) => Math.max(a, b))}`
        : 'Velocity: no notes yet',
      `Echoes: ${r.echoes}`,
      `Time stamps: ${stamps.count} notes, ${stamps.missing} without a stamp`,
      `Late by: median ${ms(stamps.median)}, min ${ms(stamps.min)}, max ${ms(stamps.max)}`,
      `Verdict: ${verdictLine(stamps.verdict)}`,
    ]
  }

  const heard = (attempt: SoundTry | null) => {
    if (!attempt) return NOT_TESTED
    const what = attempt.failed ? 'failed to send' : (attempt.answer ?? 'played, no answer given')
    return `${what} (output: ${attempt.output || 'no name'})`
  }

  const memory = (result: MemoryResult | null) =>
    !result
      ? NOT_TESTED
      : !result.ok
        ? `failed (${result.error})`
        : result.visits < 2
          ? `visit ${result.visits}, not proven yet`
          : `visit ${result.visits}, remembers since ${result.since}`

  return [
    'Piano test results',
    `Date: ${r.date.toISOString()}`,
    `Browser: ${r.userAgent || 'not given'}`,
    `Screen: ${r.screen.width} x ${r.screen.height}, window ${r.window.width} x ${r.window.height}, touch points ${r.touchPoints}`,
    `HTTPS: ${r.https ? 'yes' : 'no'}`,
    '',
    `Connect: ${connection}`,
    ...devices('Inputs', 'input'),
    ...devices('Outputs', 'output'),
    `Chosen output: ${r.chosenOutput === null ? NOT_TESTED : r.chosenOutput || 'no name'}`,
    '',
    ...notes(),
    '',
    `Play a note: ${heard(r.noteTry)}`,
    `Play 4 clicks: ${heard(r.clicksTry)}`,
    '',
    `localStorage: ${memory(r.localStore)}`,
    `IndexedDB: ${memory(r.database)}`,
    `Wake lock: ${r.wakeLock ? 'yes' : 'no'}`,
  ].join('\n')
}
