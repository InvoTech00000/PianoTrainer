// The product owner decides what to build from the copied results, so they must never claim
// more than the page saw. A failing test here is a bug in the page: do not weaken it.
import { expect, test, type Page } from '@playwright/test'
import { connect, copyResults, emit, fakePiano, line, open, PIANO, plug, sentMessages, type Stamp } from './piano'

/** Plays notes inside the page with a chosen kind of time stamp. */
async function notes(page: Page, stamps: Stamp[]) {
  // The page's clock is held still while each note arrives, so lateness is exactly as asked.
  await page.evaluate((list) => {
    const real = performance.now.bind(performance)
    for (const stamp of list) {
      const t = real()
      performance.now = () => t
      ;(window as any).__piano.emit([0x90, 60, 64], stamp)
    }
    performance.now = real
  }, stamps)
  return copyResults(page)
}
const CLOSE =
  'Verdict: close (usually within a few ms of arriving. Cannot tell if the browser stamped the key press or the arrival)'

const many = (n: number, f: (i: number) => Stamp): Stamp[] => Array.from({ length: n }, (_, i) => f(i))

test.describe('time stamps that are plainly bad are not called good', () => {
  const cases: [string, Stamp[]][] = [
    ['missing', many(20, () => 'none')],
    ['zero', many(20, () => 'zero')],
    ['on the Date.now clock', many(20, () => 'date')],
    ['constantly 200 ms late', many(20, () => ({ late: 200 }))],
    ['jittery by 50 to 200 ms', many(20, (i) => ({ late: 50 + ((i * 37) % 151) }))],
  ]
  for (const [title, stamps] of cases) {
    test(title, async ({ page }) => {
      await open(page)
      expect(line(await notes(page, stamps), 'Verdict')).not.toBe('Verdict: good')
    })
  }
})

test('half of the notes without a stamp is not "good"', async ({ page }) => {
  await open(page)
  const report = await notes(page, many(20, (i) => (i % 2 ? 'none' : { late: 3 })))
  expect(line(report, 'Verdict')).toBe('Verdict: partly-missing (some notes have no time stamp)')
})

// Safari rounds performance.now() to 1 ms. A browser that only stamps on arrival then gives
// differences of 0 ms, and now and then 1 ms.
test('stamp-on-arrival on a 1 ms clock: the page says it cannot tell', async ({ page }) => {
  await open(page)
  const report = await notes(page, many(20, (i) => ({ late: i % 7 === 0 ? 1 : 0 })))
  expect(line(report, 'Verdict')).toBe(CLOSE)
  expect(report).not.toContain('Stamped on arrival')
  await expect(page.locator('#stamps')).toContainText('Cannot tell')
})

test('stamp-on-arrival with 0.3 ms of handling time: the page says it cannot tell', async ({ page }) => {
  await open(page)
  const report = await notes(page, many(20, (i) => ({ late: i % 5 === 0 ? 0.3 : 0.02 })))
  expect(line(report, 'Verdict')).toBe(CLOSE)
  expect(report).not.toContain('Stamped on arrival')
})

test('stamps made on arrival are "close", never "good"', async ({ page }) => {
  await open(page)
  const report = await notes(page, many(20, () => ({ late: 0 })))
  expect(line(report, 'Verdict')).toBe(CLOSE)
})

test('a Connect that never answers is not reported as "Not tested"', async ({ page }) => {
  await fakePiano(page, { mode: 'hang' })
  await page.goto('/')
  await page.locator('#connect').click()
  await expect(page.locator('#connect')).toHaveText('Connecting...')
  expect(line(await copyResults(page), 'Connect:')).toBe('Connect: tried, no answer')
})

test('the Roland plugged in after Connect takes over from the computer synth', async ({ page }) => {
  await open(page, { ports: [PIANO[1]!] })
  await page.evaluate((p) => (window as any).__piano.add(p), PIANO[2]!)
  await expect(page.locator('button.output[aria-pressed="true"]')).toContainText('Roland')
})

test('after unplug and replug, sound goes to the Roland again', async ({ page }) => {
  await open(page)
  await plug(page, 'out1', false)
  await plug(page, 'out1', true)
  await page.locator('#play-note').click()
  expect((await sentMessages(page))[0]!.id).toBe('out1')
})

test('an answer is reported with the output it was heard on', async ({ page }) => {
  await open(page)
  await page.getByRole('button', { name: /Wavetable/ }).click()
  await page.locator('#play-note').click()
  await page.getByRole('button', { name: 'Heard it' }).click()
  await page.getByRole('button', { name: /Roland/ }).click()
  const report = await copyResults(page)
  expect(line(report, 'Play a note')).toBe('Play a note: Heard it (output: Microsoft GS Wavetable Synth)')
})

test('a send that fails is not reported as "Not tested"', async ({ page }) => {
  await open(page)
  await page.evaluate(async () => {
    const access: any = await navigator.requestMIDIAccess()
    access.outputs.get('out1').send = () => {
      throw new Error('broken')
    }
  })
  await page.locator('#play-note').click()
  await expect(page.locator('#problem')).toContainText('could not be sent')
  expect(line(await copyResults(page), 'Play a note')).toBe('Play a note: failed to send (output: Roland Digital Piano)')
  await expect(page.locator('#note-answers')).toBeHidden()
})

test('notes already received stay in the report when Look again fails', async ({ page }) => {
  await open(page)
  await emit(page, [0x90, 60, 64])
  await page.evaluate(() => {
    navigator.requestMIDIAccess = () => Promise.reject(new DOMException('gone', 'InvalidStateError'))
  })
  await connect(page)
  // First prove that the second Connect really failed, or this test checks nothing.
  await expect(page.locator('#problem')).toContainText('gone')
  const report = await copyResults(page)
  expect(line(report, 'Notes received')).toBe('Notes received: 1')
  expect(line(report, 'Connect:')).toBe('Connect: failed, unknown (gone). It worked earlier in this visit')
  expect(report).toContain('- Roland Digital Piano')
  await emit(page, [0x90, 62, 64])
  await expect(page.locator('#note-name')).toHaveText('D4')
})

test('changing output within a second of Play a note leaves no note sounding', async ({ page }) => {
  await open(page)
  await page.locator('#play-note').click()
  await page.getByRole('button', { name: /Wavetable/ }).click()
  await page.locator('#play-note').click()
  await page.waitForTimeout(1300)
  const offs = (await sentMessages(page)).filter((m) => (m.data[0]! & 0xf0) === 0x80).map((m) => m.id)
  expect(offs).toContain('out1')
})

// 50 to 100 ms late, on the page's own clock: neither steady nor another clock.
test('jittery stamps are not called "other-clock" (shown as "steady")', async ({ page }) => {
  await open(page)
  const report = await notes(page, many(20, (i) => ({ late: 50 + ((i * 13) % 51) })))
  expect(line(report, 'Verdict')).not.toBe('Verdict: other-clock')
})

// A browser that stamps on arrival, with one note our code picked up 6 ms later. The other 19
// still say nothing about the key press, so one note must not turn "cannot tell" into "good".
test('one slower note among stamps made on arrival does not make them "good"', async ({ page }) => {
  await open(page)
  const report = await notes(page, many(20, (i) => ({ late: i === 0 ? 6 : 0.05 })))
  expect(line(report, 'Verdict')).toBe(CLOSE)
})

// 9 of 20 notes 90 ms late must not read as on time.
test('a run with 9 of 20 notes 90 ms late is "late"', async ({ page }) => {
  await open(page)
  const report = await notes(page, many(20, (i) => ({ late: i < 9 ? 90 : 1 })))
  expect(line(report, 'Verdict')).toBe('Verdict: late (notes reach the page late, or the stamps are off)')
})

const limits: [string, number, Stamp[]][] = [
  ['close', 20, many(20, () => ({ late: 4.9 }))],
  ['good', 20, many(20, () => ({ late: 5 }))],
  ['good', 20, many(20, () => ({ late: 30 }))],
  ['late', 20, many(20, () => ({ late: 31 }))],
  ['close', 20, many(20, (i) => ({ late: i < 1 ? 500 : 1 }))],
  // The 95th percentile: with 20 notes, the second worst. Over 30 ms is late.
  ['close', 20, many(20, (i) => ({ late: i < 2 ? 30 : 1 }))],
  ['late', 20, many(20, (i) => ({ late: i < 2 ? 31 : 1 }))],
]
for (const [verdict, count, stamps] of limits) {
  const late = stamps.map((s) => (s as { late: number }).late)
  test(`${count} notes, ${late.filter((ms) => ms === late[0]).length} at ${late[0]} ms, rest ${late.at(-1)} ms late: ${verdict}`, async ({ page }) => {
    await open(page)
    const report = await notes(page, stamps)
    expect(line(report, 'Verdict')).toMatch(new RegExp(`^Verdict: ${verdict} \\(`))
  })
}
