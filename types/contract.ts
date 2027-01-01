// The one door to the piano. Screens use only this, never the browser's MIDI
// directly, so the app can later move into a native iPad app.
// Every time is in milliseconds on the performance.now() clock.

export type MidiProblem =
  | 'not-supported' // this browser has no MIDI
  | 'denied' // the person, or the browser, said no
  | 'in-use' // another program is holding the piano
  | 'unknown'

export interface MidiDevice {
  id: string
  kind: 'input' | 'output'
  name: string
  maker: string
  connected: boolean
  /** Set when this one device could not be opened. */
  problem?: MidiProblem
}

export interface PianoNote {
  /** 60 is middle C, C4. */
  midi: number
  /** 1 to 127. Always 0 when `on` is false. */
  velocity: number
  /** 1 to 16, as people count them. */
  channel: number
  on: boolean
  /** The time the browser put on the note. Null when it gave none. */
  stampedAt: number | null
  /** The time our own code received the note. */
  arrivedAt: number
  inputId: string
}

export type ConnectResult = { ok: true } | { ok: false; problem: MidiProblem; detail: string }

export interface MidiLink {
  connect(): Promise<ConnectResult>
  devices(): MidiDevice[]
  /** Both return a function that stops listening. */
  onNote(listener: (note: PianoNote) => void): () => void
  onDevicesChanged(listener: () => void): () => void
  /** Leave `at` out to play now. Both throw when that output is missing or unplugged. */
  noteOn(outputId: string, channel: number, midi: number, velocity: number, at?: number): void
  noteOff(outputId: string, channel: number, midi: number, at?: number): void
  /** Stops everything this app is sounding, on every output. */
  silence(): void
}
