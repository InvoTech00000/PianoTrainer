import { describe, expect, it } from 'vitest'
import { noDevicesMessage, platformOf, problemMessage } from './messages'

const IPAD = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15'
const WINDOWS = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/130.0'

describe('platformOf', () => {
  it('tells an iPad from a Mac by touch points', () => {
    expect(platformOf(IPAD, 5)).toBe('ipad')
    expect(platformOf(IPAD, 0)).toBe('computer')
    expect(platformOf('Mozilla/5.0 (iPad; CPU OS 12_0)', 5)).toBe('ipad')
    expect(platformOf(WINDOWS, 10)).toBe('windows')
  })
})

describe('messages', () => {
  it('gives the fix for a browser without MIDI', () => {
    expect(problemMessage('not-supported', 'ipad')).toContain('MIDIWeb Browser')
    expect(problemMessage('not-supported', 'windows')).toContain('Chrome or Edge')
  })
  it('gives the fix for denied and in use', () => {
    expect(problemMessage('denied', 'computer')).toContain('Allow MIDI')
    expect(problemMessage('in-use', 'computer')).toContain('unplug')
  })
  it('keeps the browser text for other errors', () => {
    expect(problemMessage('unknown', 'computer', 'boom')).toContain('boom')
  })
  it('mentions the Roland driver on Windows only', () => {
    expect(noDevicesMessage('windows')).toContain('Roland USB driver')
    expect(noDevicesMessage('ipad')).not.toContain('driver')
  })
})
