// MidiLink on top of the browser's Web MIDI. The only file that asks the browser
// for MIDI. Old add-ons have only parts of it, so every part is checked.

import type { ConnectResult, MidiDevice, MidiLink, MidiProblem, PianoNote } from '../../types/contract'

interface Port {
  id?: string
  name?: string | null
  manufacturer?: string | null
  state?: string
  open?: () => unknown
  onmidimessage?: ((event: MidiEvent) => void) | null
  send?: (data: number[], at?: number) => void
  clear?: () => void
}

interface MidiEvent {
  data?: ArrayLike<number> | null
  timeStamp?: number
  receivedTime?: number
}

interface Access {
  inputs?: unknown
  outputs?: unknown
  onstatechange?: (() => void) | null
}

interface Entry {
  port: Port
  device: MidiDevice
  opening: Promise<void>
}

/** How long to wait for a port to open before listening to it anyway. */
const OPEN_WAIT = 3000

function listPorts(map: unknown): Port[] {
  const m = map as { forEach?: (each: (port: Port) => void) => void; values?: () => unknown } | null | undefined
  const ports: Port[] = []
  if (typeof m?.forEach === 'function') {
    m.forEach((port) => ports.push(port))
  } else if (typeof m?.values === 'function') {
    const values = m.values() as Iterator<Port> | ArrayLike<Port>
    if ('next' in values) {
      for (let step = values.next(); !step.done; step = values.next()) ports.push(step.value)
    } else {
      ports.push(...Array.from(values))
    }
  }
  return ports
}

const stamp = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) && value !== 0 ? value : null

export function createWebMidiLink(): MidiLink {
  let access: Access | null = null
  const entries = new Map<string, Entry>()
  const noteListeners = new Set<(note: PianoNote) => void>()
  const deviceListeners = new Set<() => void>()
  /** Per output: notes that may still be sounding (with when they stop) and channels used. */
  const used = new Map<string, { notes: Map<string, number>; channels: Set<number> }>()

  const changed = () => deviceListeners.forEach((listener) => listener())

  function receive(event: MidiEvent, inputId: string) {
    const arrivedAt = performance.now()
    const [status, midi, velocity] = [event.data?.[0], event.data?.[1], event.data?.[2]]
    if (status === undefined || midi === undefined || velocity === undefined) return
    const kind = status & 0xf0
    if (kind !== 0x90 && kind !== 0x80) return
    const on = kind === 0x90 && velocity > 0
    const note: PianoNote = {
      midi,
      velocity: on ? velocity : 0,
      channel: (status & 0x0f) + 1,
      on,
      stampedAt: stamp(event.timeStamp) ?? stamp(event.receivedTime),
      arrivedAt,
      inputId,
    }
    noteListeners.forEach((listener) => listener(note))
  }

  function listen(entry: Entry) {
    if (entry.device.kind === 'input') entry.port.onmidimessage = (event) => receive(event, entry.device.id)
  }

  function open(entry: Entry): Promise<void> {
    const failed = () => {
      entry.device.problem = 'in-use'
      entry.port.onmidimessage = null
      changed()
    }
    let result: unknown
    try {
      result = entry.port.open?.()
    } catch {
      failed()
      return Promise.resolve()
    }
    const then = (result as PromiseLike<unknown> | undefined)?.then
    if (typeof then !== 'function') {
      listen(entry)
      return Promise.resolve()
    }
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        listen(entry)
        resolve()
      }, OPEN_WAIT)
      const settle = (after: () => void) => {
        clearTimeout(timer)
        // A port that was unplugged while opening is left alone.
        if (entry.device.connected) after()
        resolve()
      }
      then.call(
        result,
        () => settle(() => listen(entry)),
        () => settle(failed),
      )
    })
  }

  /** Brings our list up to date with the browser's. Safe to call often. */
  function sync() {
    if (!access) return
    const seen = new Set<string>()
    for (const kind of ['input', 'output'] as const) {
      listPorts(kind === 'input' ? access.inputs : access.outputs).forEach((port, index) => {
        const id = port.id || `${kind}-${index}`
        const key = `${kind}:${id}`
        seen.add(key)
        const connected = port.state !== 'disconnected'
        const old = entries.get(key)
        const entry: Entry = old ?? {
          port,
          device: { id, kind, name: '', maker: '', connected: false },
          opening: Promise.resolve(),
        }
        entries.set(key, entry)
        const fresh = !old || old.port !== port || !old.device.connected
        if (old && old.port !== port) old.port.onmidimessage = null
        entry.port = port
        entry.device.name = port.name || ''
        entry.device.maker = port.manufacturer || ''
        entry.device.connected = connected
        if (!connected) {
          port.onmidimessage = null
        } else if (fresh) {
          // Set connected before open(), which may fire another state change.
          delete entry.device.problem
          entry.opening = open(entry)
        }
      })
    }
    for (const [key, entry] of entries) {
      if (!seen.has(key)) {
        entry.device.connected = false
        entry.port.onmidimessage = null
      }
    }
    changed()
  }

  async function connect(): Promise<ConnectResult> {
    if (typeof navigator.requestMIDIAccess !== 'function') {
      return { ok: false, problem: 'not-supported', detail: 'requestMIDIAccess is missing' }
    }
    try {
      const next = (await navigator.requestMIDIAccess()) as unknown as Access
      if (access) access.onstatechange = null
      access = next
    } catch (error) {
      const { name, message } = (error ?? {}) as Partial<Error>
      const problem: MidiProblem = name === 'SecurityError' || name === 'NotAllowedError' ? 'denied' : 'unknown'
      return { ok: false, problem, detail: message || name || String(error) }
    }
    access.onstatechange = sync
    // Asking again retries ports that would not open.
    for (const entry of entries.values()) if (entry.device.problem) entry.device.connected = false
    sync()
    await Promise.all([...entries.values()].map((entry) => entry.opening))
    return { ok: true }
  }

  function outputPort(outputId: string): Port {
    const entry = entries.get(`output:${outputId}`)
    if (!entry?.device.connected) throw new Error('That output is not connected')
    return entry.port
  }

  function send(port: Port, data: number[], at?: number) {
    // Old add-ons may not cope with an undefined time.
    if (at === undefined) port.send!(data)
    else port.send!(data, at)
  }

  function usedBy(outputId: string) {
    let record = used.get(outputId)
    if (!record) used.set(outputId, (record = { notes: new Map(), channels: new Set() }))
    return record
  }

  return {
    connect,
    devices: () => [...entries.values()].map((entry) => ({ ...entry.device })),
    onNote(listener) {
      noteListeners.add(listener)
      return () => void noteListeners.delete(listener)
    },
    onDevicesChanged(listener) {
      deviceListeners.add(listener)
      return () => void deviceListeners.delete(listener)
    },
    noteOn(outputId, channel, midi, velocity, at) {
      send(outputPort(outputId), [0x90 | (channel - 1), midi, velocity], at)
      const record = usedBy(outputId)
      record.channels.add(channel)
      record.notes.set(`${channel}:${midi}`, Infinity)
    },
    noteOff(outputId, channel, midi, at) {
      send(outputPort(outputId), [0x80 | (channel - 1), midi, 0], at)
      const notes = used.get(outputId)?.notes
      const key = `${channel}:${midi}`
      if (at === undefined || at <= performance.now()) notes?.delete(key)
      else if (notes?.has(key)) notes.set(key, at)
    },
    silence() {
      const now = performance.now()
      for (const [outputId, { notes, channels }] of used) {
        const port = entries.get(`output:${outputId}`)?.port
        if (!port) continue
        const attempt = (action: () => void) => {
          try {
            action()
          } catch {
            // An unplugged piano cannot be told anything. Carry on with the rest.
          }
        }
        attempt(() => port.clear?.())
        for (const [key, stopsAt] of notes) {
          const [channel, midi] = key.split(':').map(Number) as [number, number]
          if (stopsAt > now) attempt(() => send(port, [0x80 | (channel - 1), midi, 0]))
        }
        for (const channel of channels) {
          for (const control of [120, 123]) attempt(() => send(port, [0xb0 | (channel - 1), control, 0]))
        }
      }
      used.clear()
    },
  }
}
