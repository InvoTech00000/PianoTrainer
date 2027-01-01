import { afterEach, describe, expect, it, vi } from 'vitest'
import type { PianoNote } from '../../types/contract'
import { createWebMidiLink } from './web-midi'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

function input(id: string, over: Record<string, unknown> = {}) {
  return {
    id,
    name: 'FP-30X',
    manufacturer: 'Roland',
    state: 'connected',
    open: vi.fn(() => Promise.resolve()),
    onmidimessage: null as null | ((event: unknown) => void),
    ...over,
  }
}

function output(id: string, over: Record<string, unknown> = {}) {
  return { ...input(id), send: vi.fn(), clear: vi.fn(), ...over }
}

function access(inputs: ReturnType<typeof input>[], outputs: ReturnType<typeof output>[]) {
  return {
    inputs: new Map(inputs.map((p) => [p.id, p])),
    outputs: new Map(outputs.map((p) => [p.id, p])),
    onstatechange: null as null | (() => void),
  }
}

function browser(midiAccess: unknown) {
  const request = vi.fn(async () => midiAccess)
  vi.stubGlobal('navigator', { requestMIDIAccess: request })
  return request
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0))

async function connected(midiAccess: unknown) {
  browser(midiAccess)
  const link = createWebMidiLink()
  const notes: PianoNote[] = []
  link.onNote((n) => notes.push(n))
  expect(await link.connect()).toEqual({ ok: true })
  return { link, notes }
}

describe('connect', () => {
  it('says not-supported without requestMIDIAccess', async () => {
    vi.stubGlobal('navigator', {})
    expect(await createWebMidiLink().connect()).toMatchObject({ ok: false, problem: 'not-supported' })
  })

  it.each([
    ['SecurityError', 'denied'],
    ['NotAllowedError', 'denied'],
    ['InvalidStateError', 'unknown'],
  ])('maps %s to %s', async (name, problem) => {
    const error = Object.assign(new Error('browser words'), { name })
    vi.stubGlobal('navigator', { requestMIDIAccess: () => Promise.reject(error) })
    expect(await createWebMidiLink().connect()).toEqual({ ok: false, problem, detail: 'browser words' })
  })

  it('asks without sysex, opens every port and lists them', async () => {
    const a = input('a')
    const b = output('b')
    const request = browser(access([a], [b]))
    const link = createWebMidiLink()
    await link.connect()
    expect(request).toHaveBeenCalledWith()
    expect(a.open).toHaveBeenCalled()
    expect(b.open).toHaveBeenCalled()
    expect(link.devices()).toEqual([
      { id: 'a', kind: 'input', name: 'FP-30X', maker: 'Roland', connected: true },
      { id: 'b', kind: 'output', name: 'FP-30X', maker: 'Roland', connected: true },
    ])
  })

  it('marks a port in-use when it will not open, and keeps the others working', async () => {
    const bad = input('bad', { open: () => Promise.reject(new Error('busy')) })
    const good = input('good')
    const { link, notes } = await connected(access([bad, good], []))
    expect(link.devices().map((d) => d.problem)).toEqual(['in-use', undefined])
    good.onmidimessage!({ data: [0x90, 60, 80], timeStamp: 12 })
    expect(notes).toHaveLength(1)
  })

  it('works with an old add-on that has almost nothing', async () => {
    const port = { onmidimessage: null as null | ((event: unknown) => void) }
    const values = () => {
      let done = false
      return { next: () => (done ? { done: true } : ((done = true), { done: false, value: port })) }
    }
    const out = { id: 'o', send: vi.fn() }
    const { link, notes } = await connected({
      inputs: { values },
      outputs: { forEach: (f: (p: unknown) => void) => f(out) },
    })
    expect(link.devices()).toMatchObject([
      { kind: 'input', name: '', maker: '', connected: true },
      { kind: 'output', id: 'o', connected: true },
    ])
    port.onmidimessage!({ data: [0x90, 60, 80], receivedTime: 55 })
    port.onmidimessage!({ data: [0x90, 61, 80] })
    expect(notes.map((n) => n.stampedAt)).toEqual([55, null])
    link.noteOn('o', 1, 60, 80)
    link.silence()
    expect(out.send).toHaveBeenCalledWith([0x80, 60, 0])
  })
})

describe('incoming notes', () => {
  it('reads note on and note off, with channels as people count them', async () => {
    const port = input('a')
    const { notes } = await connected(access([port], []))
    vi.spyOn(performance, 'now').mockReturnValue(500)
    port.onmidimessage!({ data: new Uint8Array([0x93, 60, 81]), timeStamp: 490 })
    port.onmidimessage!({ data: [0x93, 60, 0], timeStamp: 0 })
    port.onmidimessage!({ data: [0x80, 62, 64], timeStamp: NaN })
    expect(notes).toEqual([
      { midi: 60, velocity: 81, channel: 4, on: true, stampedAt: 490, arrivedAt: 500, inputId: 'a' },
      { midi: 60, velocity: 0, channel: 4, on: false, stampedAt: null, arrivedAt: 500, inputId: 'a' },
      { midi: 62, velocity: 0, channel: 1, on: false, stampedAt: null, arrivedAt: 500, inputId: 'a' },
    ])
  })

  it('ignores clock, active sensing, pedals and empty messages', async () => {
    const port = input('a')
    const { notes } = await connected(access([port], []))
    for (const data of [[0xf8], [0xfe], [0xb0, 64, 127], [], undefined, [0x90], [0x90, 60]]) {
      port.onmidimessage!({ data })
    }
    expect(notes).toEqual([])
  })

  it('stops telling a listener that left', async () => {
    const port = input('a')
    const { link } = await connected(access([port], []))
    const listener = vi.fn()
    link.onNote(listener)()
    port.onmidimessage!({ data: [0x90, 60, 80] })
    expect(listener).not.toHaveBeenCalled()
  })
})

describe('plugging and unplugging', () => {
  it('handles a device added and removed later without attaching twice', async () => {
    const first = input('a')
    const midiAccess = access([first], [])
    const { link, notes } = await connected(midiAccess)
    const changed = vi.fn()
    link.onDevicesChanged(changed)

    const second = input('b')
    midiAccess.inputs.set('b', second)
    midiAccess.onstatechange!()
    midiAccess.onstatechange!()
    await settle()
    expect(second.open).toHaveBeenCalledTimes(1)
    expect(first.open).toHaveBeenCalledTimes(1)
    second.onmidimessage!({ data: [0x90, 60, 80] })
    expect(notes).toHaveLength(1)
    expect(changed).toHaveBeenCalled()

    midiAccess.inputs.delete('b')
    first.state = 'disconnected'
    midiAccess.onstatechange!()
    await settle()
    expect(link.devices().map((d) => d.connected)).toEqual([false, false])

    first.state = 'connected'
    midiAccess.onstatechange!()
    await settle()
    expect(first.open).toHaveBeenCalledTimes(2)
    first.onmidimessage!({ data: [0x90, 60, 80] })
    expect(notes).toHaveLength(2)
  })
})

describe('sending', () => {
  it('sends on the right channel, now or at a time', async () => {
    const out = output('o')
    const { link } = await connected(access([], [out]))
    link.noteOn('o', 4, 60, 80)
    link.noteOff('o', 4, 60)
    link.noteOn('o', 10, 76, 100, 9999)
    expect(out.send.mock.calls).toEqual([[[0x93, 60, 80]], [[0x83, 60, 0]], [[0x99, 76, 100], 9999]])
  })

  it('throws for an output that is not there', async () => {
    const { link } = await connected(access([], []))
    expect(() => link.noteOn('gone', 1, 60, 80)).toThrow()
  })

  it('silences only what this app used', async () => {
    const out = output('o')
    const other = output('p')
    const { link } = await connected(access([], [out, other]))
    vi.spyOn(performance, 'now').mockReturnValue(1000)
    link.noteOn('o', 4, 60, 80)
    link.noteOn('o', 10, 76, 100, 1300)
    link.noteOff('o', 10, 76, 1400)
    link.noteOn('o', 10, 77, 100)
    link.noteOff('o', 10, 77)
    out.send.mockClear()
    link.silence()
    expect(out.clear).toHaveBeenCalled()
    expect(out.send.mock.calls.map((c) => c[0])).toEqual([
      [0x83, 60, 0],
      [0x89, 76, 0],
      [0xb3, 120, 0],
      [0xb3, 123, 0],
      [0xb9, 120, 0],
      [0xb9, 123, 0],
    ])
    expect(other.send).not.toHaveBeenCalled()
    out.send.mockClear()
    link.silence()
    expect(out.send).not.toHaveBeenCalled()
  })

  it('carries on silencing when one send throws', async () => {
    const out = output('o')
    const other = output('p')
    const { link } = await connected(access([], [out, other]))
    link.noteOn('o', 1, 60, 80)
    link.noteOn('p', 1, 60, 80)
    out.send.mockImplementation(() => {
      throw new Error('unplugged')
    })
    other.send.mockClear()
    link.silence()
    expect(other.send).toHaveBeenCalledWith([0x80, 60, 0])
  })
})
