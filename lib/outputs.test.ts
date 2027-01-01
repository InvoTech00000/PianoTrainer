import { describe, expect, it } from 'vitest'
import type { MidiDevice } from '../types/contract'
import { chooseOutput } from './outputs'

const out = (id: string, name: string, over: Partial<MidiDevice> = {}): MidiDevice => ({
  id,
  kind: 'output',
  name,
  maker: '',
  connected: true,
  ...over,
})
const synth = out('synth', 'Microsoft GS Wavetable Synth')
const roland = out('r', 'Roland Digital Piano')

describe('chooseOutput', () => {
  it('prefers the Roland, else the first', () => {
    expect(chooseOutput([synth, roland], null)).toBe('r')
    expect(chooseOutput([synth, out('f', 'FP-30X')], null)).toBe('f')
    expect(chooseOutput([synth], null)).toBe('synth')
    expect(chooseOutput([], null)).toBeNull()
  })

  it('keeps what the person picked', () => {
    expect(chooseOutput([synth, roland], 'synth')).toBe('synth')
  })

  it('goes elsewhere while the picked one is away or busy, and ignores inputs', () => {
    expect(chooseOutput([synth, { ...roland, connected: false }], 'r')).toBe('synth')
    expect(chooseOutput([synth, { ...roland, problem: 'in-use' }], 'r')).toBe('synth')
    expect(chooseOutput([{ ...roland, kind: 'input' }], null)).toBeNull()
  })
})
