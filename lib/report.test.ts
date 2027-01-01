import { describe, expect, it } from 'vitest'
import type { PianoNote } from '../types/contract'
import { buildReport, isEcho, type ReportInput } from './report'

const empty: ReportInput = {
  date: new Date('2027-01-01T12:00:00Z'),
  userAgent: 'TestBrowser/1.0',
  screen: { width: 1180, height: 820 },
  window: { width: 1180, height: 750 },
  touchPoints: 5,
  https: true,
  connection: null,
  everConnected: false,
  devices: [],
  notes: [],
  echoes: 0,
  chosenOutput: null,
  noteTry: null,
  clicksTry: null,
  localStore: null,
  database: null,
  wakeLock: false,
}

const note = (over: Partial<PianoNote> = {}): PianoNote => ({
  midi: 60,
  velocity: 40,
  channel: 1,
  on: true,
  stampedAt: 1000,
  arrivedAt: 1004,
  inputId: 'in',
  ...over,
})

describe('buildReport', () => {
  it('says Not tested where nothing was tried, and leaves no blanks', () => {
    const text = buildReport(empty)
    expect(text).toContain('Date: 2027-01-01T12:00:00.000Z')
    expect(text).toContain('Browser: TestBrowser/1.0')
    expect(text).toContain('Screen: 1180 x 820')
    expect(text).toContain('HTTPS: yes')
    expect(text).toContain('Connect: Not tested')
    expect(text).toContain('Inputs: Not tested')
    expect(text).toContain('Outputs: Not tested')
    expect(text).toContain('Notes received: Not tested')
    expect(text).toContain('Play a note: Not tested')
    expect(text).toContain('Play 4 clicks: Not tested')
    expect(text).toContain('localStorage: Not tested')
    expect(text).toContain('IndexedDB: Not tested')
    expect(text).toContain('Wake lock: no')
    for (const line of text.split('\n')) expect(line).not.toMatch(/:\s*$/)
    expect(text).not.toMatch(/undefined|null|NaN/)
  })

  it('lists devices, notes, answers and stores', () => {
    const text = buildReport({
      ...empty,
      connection: { ok: true },
      everConnected: true,
      devices: [
        { id: 'in', kind: 'input', name: 'FP-30X', maker: 'Roland', connected: true },
        { id: 'out', kind: 'output', name: '', maker: '', connected: false, problem: 'in-use' },
      ],
      notes: [note(), note({ velocity: 100, channel: 4 }), note({ on: false, velocity: 0 })],
      echoes: 1,
      chosenOutput: 'FP-30X',
      noteTry: { output: 'FP-30X', failed: false, answer: 'Heard it' },
      clicksTry: { output: '', failed: false, answer: null },
      localStore: { ok: true, visits: 2, since: '2027-01-01T11:00:00.000Z' },
      database: { ok: false, error: 'blocked here' },
      wakeLock: true,
      https: false,
    })
    expect(text).toContain('Connect: worked')
    expect(text).toContain('- FP-30X | maker: Roland | connected')
    expect(text).toContain('- no name | maker: not given | disconnected | problem: in-use')
    expect(text).toContain('Notes received: 2')
    expect(text).toContain('Channels seen: 1, 4')
    expect(text).toContain('Velocity: lowest 40, highest 100')
    expect(text).toContain('Echoes: 1')
    expect(text).toContain('median 4.0 ms')
    expect(text).toContain('Verdict: not-enough (under 10 notes, play more)')
    expect(text).not.toContain('Stamped on arrival')
    expect(text).toContain('Play a note: Heard it (output: FP-30X)')
    expect(text).toContain('Play 4 clicks: played, no answer given (output: no name)')
    expect(text).toContain('localStorage: visit 2, remembers since 2027-01-01T11:00:00.000Z')
    expect(text).toContain('IndexedDB: failed (blocked here)')
    expect(text).toContain('Wake lock: yes')
    expect(text).toContain('HTTPS: no')
  })

  it('reports why connecting failed', () => {
    const text = buildReport({ ...empty, connection: { ok: false, problem: 'unknown', detail: 'boom' } })
    expect(text).toContain('Connect: failed, unknown (boom)')
    expect(text).toContain('Inputs: Not tested')
  })

  it('says none when connected and nothing is there', () => {
    const text = buildReport({ ...empty, connection: { ok: true }, everConnected: true })
    expect(text).toContain('Inputs: none found')
    expect(text).toContain('Notes received: 0')
    expect(text).toContain('Channels seen: none')
    expect(text).toContain('Velocity: no notes yet')
  })
})

describe('buildReport, when things go wrong', () => {
  it('says a Connect with no answer was tried', () => {
    const text = buildReport({ ...empty, connection: 'no-answer' })
    expect(text).toContain('Connect: tried, no answer')
    expect(text).toContain('Inputs: Not tested')
  })

  it('keeps earlier results when a later Connect fails', () => {
    const text = buildReport({
      ...empty,
      connection: { ok: false, problem: 'unknown', detail: 'gone' },
      everConnected: true,
      devices: [{ id: 'in', kind: 'input', name: 'FP-30X', maker: 'Roland', connected: true }],
      notes: [note()],
    })
    expect(text).toContain('Connect: failed, unknown (gone). It worked earlier in this visit')
    expect(text).toContain('- FP-30X | maker: Roland | connected')
    expect(text).toContain('Notes received: 1')
  })

  it('says a send failed', () => {
    const text = buildReport({ ...empty, noteTry: { output: 'Synth', failed: true, answer: null } })
    expect(text).toContain('Play a note: failed to send (output: Synth)')
  })

  it('does not claim memory on visit 1', () => {
    const text = buildReport({ ...empty, localStore: { ok: true, visits: 1, since: '2027-01-01T11:00:00.000Z' } })
    expect(text).toContain('localStorage: visit 1, not proven yet')
    expect(text).not.toContain('remembers since')
  })
})

describe('isEcho', () => {
  const sent = [{ midi: 60, channel: 4, at: 1000 }]

  it('matches the same note and channel within 300 ms of sending', () => {
    expect(isEcho(note({ channel: 4, arrivedAt: 1300 }), sent)).toBe(true)
    expect(isEcho(note({ channel: 4, arrivedAt: 1301 }), sent)).toBe(false)
    expect(isEcho(note({ channel: 4, arrivedAt: 999 }), sent)).toBe(false)
    expect(isEcho(note({ channel: 1, arrivedAt: 1100 }), sent)).toBe(false)
    expect(isEcho(note({ channel: 4, midi: 61, arrivedAt: 1100 }), sent)).toBe(false)
    expect(isEcho(note({ channel: 4, on: false, arrivedAt: 1100 }), sent)).toBe(false)
  })
})
