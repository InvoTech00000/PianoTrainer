import type { MidiDevice } from '../types/contract'

/** Where sound goes: what the person picked while it is usable, else the Roland, else the first. */
export function chooseOutput(devices: readonly MidiDevice[], picked: string | null): string | null {
  const usable = devices.filter((d) => d.kind === 'output' && d.connected && !d.problem)
  const best =
    usable.find((d) => d.id === picked) ?? usable.find((d) => /roland|fp-?30/i.test(d.name)) ?? usable[0]
  return best?.id ?? null
}
