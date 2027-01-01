// What to tell the person when something goes wrong, with the fix.

import type { MidiProblem } from '../types/contract'

export type Platform = 'ipad' | 'windows' | 'computer'

/** iPadOS calls itself a Mac, so the touch points tell them apart. */
export function platformOf(userAgent: string, touchPoints: number): Platform {
  if (/iPad|iPhone|iPod/.test(userAgent) || (/Macintosh/.test(userAgent) && touchPoints > 1)) return 'ipad'
  return /Windows/.test(userAgent) ? 'windows' : 'computer'
}

export function problemMessage(problem: MidiProblem, platform: Platform, detail = ''): string {
  switch (problem) {
    case 'not-supported':
      return platform === 'ipad'
        ? 'This browser has no MIDI. Open this page in MIDIWeb Browser from the App Store.'
        : 'This browser has no MIDI. Open this page in Chrome or Edge.'
    case 'denied':
      return platform === 'ipad'
        ? 'MIDI was not allowed. Allow MIDI for this site in the browser or iPad settings, then reload the page.'
        : 'MIDI was not allowed. Click the icon beside the address, open Site settings, Allow MIDI devices, then reload the page.'
    case 'in-use':
      return 'The piano is in use by another program. Close the other music program, then unplug and replug the cable.'
    case 'unknown':
      return `MIDI did not start. Reload the page and try again. The browser said: ${detail || 'nothing'}`
  }
}

export const NO_ANSWER_MESSAGE =
  'No answer yet. If the browser asked to use MIDI, allow it. If not, reload the page.'

export function noDevicesMessage(platform: Platform): string {
  const driver = platform === 'windows' ? ' Also check that the Roland USB driver is installed.' : ''
  return `Connected, but no piano was found. Check that the piano is on and the USB cable is in.${driver}`
}
