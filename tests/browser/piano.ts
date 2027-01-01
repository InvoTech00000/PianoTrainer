// A pretend piano: a fake navigator.requestMIDIAccess, put in before the page's own code.
import { expect, type Page } from '@playwright/test'

export interface FakePort {
  id: string
  kind: 'input' | 'output'
  name: string
  maker?: string
  openFails?: boolean
  connected?: boolean
}

export const PIANO: FakePort[] = [
  { id: 'in1', kind: 'input', name: 'Roland Digital Piano', maker: 'Roland' },
  { id: 'synth', kind: 'output', name: 'Microsoft GS Wavetable Synth', maker: 'Microsoft' },
  { id: 'out1', kind: 'output', name: 'Roland Digital Piano', maker: 'Roland' },
]

export interface FakeOptions {
  ports?: FakePort[]
  /** 'late': each request waits until the test calls answer(). */
  mode?: 'ok' | 'none' | 'denied' | 'hang' | 'late'
  /** An old add-on: no open(), no clear(). */
  old?: boolean
}

export interface Sent {
  id: string
  data: number[]
  at: number | undefined
  now: number
}

/** 'now' = a true stamp; {late} = ms before arrival; 'date' = Date.now clock; 'none' = no stamp. */
export type Stamp = 'now' | 'none' | 'zero' | 'date' | { late: number }

export async function fakePiano(page: Page, options: FakeOptions = {}) {
  await page.addInitScript(
    ({ ports, mode, old }) => {
      const w = window as any
      const sent: unknown[] = []
      const inputs = new Map<string, any>()
      const outputs = new Map<string, any>()
      const pending: { resolve: (a: unknown) => void; reject: (e: unknown) => void }[] = []
      const access: any = { inputs, outputs, onstatechange: null }
      const add = (p: any) => {
        const port: any = {
          id: p.id,
          name: p.name,
          manufacturer: p.maker ?? '',
          state: p.connected === false ? 'disconnected' : 'connected',
          onmidimessage: null,
        }
        if (!old) {
          port.open = () => (p.openFails ? Promise.reject(new Error('busy')) : Promise.resolve(port))
          port.clear = () => sent.push({ id: p.id, data: [], now: performance.now() })
        }
        if (p.kind === 'output')
          port.send = (data: number[], at?: number) =>
            sent.push({ id: p.id, data: [...data], at, now: performance.now() })
        ;(p.kind === 'input' ? inputs : outputs).set(p.id, port)
      }
      ports.forEach(add)
      if (mode === 'none') {
        Object.defineProperty(navigator, 'requestMIDIAccess', { value: undefined, configurable: true })
      } else {
        Object.defineProperty(navigator, 'requestMIDIAccess', {
          configurable: true,
          writable: true,
          value: () => {
            w.__piano.requests++
            if (mode === 'hang') return new Promise(() => {})
            if (mode === 'late') return new Promise((resolve, reject) => pending.push({ resolve, reject }))
            if (mode === 'denied') return Promise.reject(new DOMException('Permission denied', 'SecurityError'))
            return Promise.resolve(access)
          },
        })
      }
      w.__piano = {
        sent,
        requests: 0,
        /** Answers the nth request (from 0) made in 'late' mode. */
        answer(n: number, ok: boolean) {
          if (ok) pending[n]!.resolve(access)
          else pending[n]!.reject(new DOMException('Permission denied', 'SecurityError'))
        },
        emit(data: number[], stamp: any = 'now', id = 'in1') {
          const port = inputs.get(id)
          if (!port?.onmidimessage) return false
          const now = performance.now()
          const timeStamp =
            stamp === 'none' ? undefined : stamp === 'zero' ? 0 : stamp === 'date' ? Date.now()
            : stamp === 'now' ? now : now - stamp.late
          port.onmidimessage({ data: Uint8Array.from(data), timeStamp })
          return true
        },
        plug(id: string, on: boolean) {
          for (const map of [inputs, outputs]) {
            const port = map.get(id)
            if (port) port.state = on ? 'connected' : 'disconnected'
          }
          access.onstatechange?.()
        },
        add(p: any) {
          add(p)
          access.onstatechange?.()
        },
      }
    },
    { ports: options.ports ?? PIANO, mode: options.mode ?? 'ok', old: options.old ?? false },
  )
}

export async function connect(page: Page) {
  await page.locator('#connect').click()
  await expect(page.locator('#connect')).toHaveText(/Look again|Try again/)
}

export async function open(page: Page, options: FakeOptions = {}) {
  await fakePiano(page, options)
  await page.goto('/')
  await connect(page)
}

export const emit = (page: Page, data: number[], stamp: Stamp = 'now', id = 'in1') =>
  page.evaluate(([d, s, i]) => (window as any).__piano.emit(d, s, i), [data, stamp, id] as const)

export const plug = (page: Page, id: string, on: boolean) =>
  page.evaluate(([i, o]) => (window as any).__piano.plug(i, o), [id, on] as const)

export const sentMessages = (page: Page): Promise<Sent[]> => page.evaluate(() => (window as any).__piano.sent)

/** Presses Copy results and returns what landed on the (pretend) clipboard. */
export async function copyResults(page: Page): Promise<string> {
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: async (t: string) => void ((window as any).__copied = t) },
    })
  })
  await page.locator('#copy').click()
  await expect(page.locator('#copy-status')).toHaveText('Copied. Paste it into the chat.')
  return page.evaluate(() => (window as any).__copied)
}

export const line = (report: string, start: string) => report.split('\n').find((l) => l.startsWith(start))
