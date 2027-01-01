import { describe, expect, it } from 'vitest'
import { noteName } from './notes'

describe('noteName', () => {
  it('names middle C, sharps and the ends of the piano', () => {
    expect(noteName(60)).toBe('C4')
    expect(noteName(61)).toBe('C#4')
    expect(noteName(59)).toBe('B3')
    expect(noteName(21)).toBe('A0')
    expect(noteName(108)).toBe('C8')
    expect(noteName(0)).toBe('C-1')
  })
})
