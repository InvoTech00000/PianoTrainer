// Behaviour added with the fixes: a Connect that is slow to answer, the chosen output, the verdicts.
import { expect, test, type Page } from '@playwright/test'
import { copyResults, emit, fakePiano, line, open, plug, sentMessages, type FakeOptions, type Stamp } from './piano'

const answer = (page: Page, n: number, ok: boolean) =>
  page.evaluate(([i, o]) => (window as any).__piano.answer(i, o), [n, ok] as const)
const button = (page: Page) => page.locator('#connect')

/** Presses Connect with the page's clock under the test's control. */
async function slowConnect(page: Page, options: FakeOptions = { mode: 'late' }) {
  await page.clock.install()
  await fakePiano(page, options)
  await page.goto('/')
  await button(page).click()
}

async function oneNoteCountedOnce(page: Page) {
  await emit(page, [0x90, 60, 64])
  const report = await copyResults(page)
  expect(line(report, 'Notes received')).toBe('Notes received: 1')
  return report
}

test('after 10 seconds with no answer: says so and offers Try again', async ({ page }) => {
  await slowConnect(page)
  await page.clock.fastForward(9000)
  await expect(button(page)).toHaveText('Connecting...')
  await expect(page.locator('#problem')).toBeEmpty()
  await page.clock.fastForward(1500)
  await expect(button(page)).toHaveText('Try again')
  await expect(button(page)).toHaveAttribute('aria-disabled', 'false')
  await expect(page.locator('#problem')).toContainText('No answer yet')
  const report = await copyResults(page)
  expect(line(report, 'Connect:')).toBe('Connect: tried, no answer')
  expect(line(report, 'Inputs')).toBe('Inputs: Not tested')
})

test('an answer that comes after 10 seconds still works', async ({ page }) => {
  await slowConnect(page)
  await page.clock.fastForward(11000)
  await answer(page, 0, true)
  await expect(button(page)).toHaveText('Look again')
  await expect(page.locator('#problem')).toBeEmpty()
  await expect(page.locator('#status')).toHaveText('Connected.')
  expect(line(await oneNoteCountedOnce(page), 'Connect:')).toBe('Connect: worked')
})

test('Try again, then both requests answer: each note counted once', async ({ page }) => {
  await slowConnect(page)
  await page.clock.fastForward(11000)
  await button(page).click()
  await expect(button(page)).toHaveText('Connecting...')
  await answer(page, 0, true)
  await answer(page, 1, true)
  await expect(button(page)).toHaveText('Look again')
  expect(line(await oneNoteCountedOnce(page), 'Connect:')).toBe('Connect: worked')
})

test('a late failure of the given-up Connect changes nothing', async ({ page }) => {
  await slowConnect(page)
  await page.clock.fastForward(11000)
  await button(page).click()
  await answer(page, 0, false)
  await expect(button(page)).toHaveText('Connecting...')
  await expect(page.locator('#problem')).toBeEmpty()
  await answer(page, 1, true)
  await expect(button(page)).toHaveText('Look again')
})

test('Try again succeeds, then the first one fails late: still connected', async ({ page }) => {
  await slowConnect(page)
  await page.clock.fastForward(11000)
  await button(page).click()
  await answer(page, 1, true)
  await expect(button(page)).toHaveText('Look again')
  await answer(page, 0, false)
  expect(line(await copyResults(page), 'Connect:')).toBe('Connect: worked')
})

test('a Look again with no answer keeps the earlier results', async ({ page }) => {
  await slowConnect(page)
  await answer(page, 0, true)
  await expect(button(page)).toHaveText('Look again')
  await emit(page, [0x90, 60, 64])
  await button(page).click()
  await page.clock.fastForward(11000)
  const report = await copyResults(page)
  expect(line(report, 'Connect:')).toBe('Connect: tried, no answer. It worked earlier in this visit')
  expect(line(report, 'Notes received')).toBe('Notes received: 1')
})

test('a picked output is used again once it is plugged back in', async ({ page }) => {
  await open(page)
  await page.getByRole('button', { name: /Wavetable/ }).click()
  await plug(page, 'synth', false)
  await expect(page.locator('button.output[aria-pressed="true"]')).toContainText('Roland')
  await plug(page, 'synth', true)
  await page.locator('#play-note').click()
  expect((await sentMessages(page))[0]!.id).toBe('synth')
})

test('visit 1 is not reported as remembered, visit 2 is', async ({ context }) => {
  for (const expected of [/^localStorage: visit 1, not proven yet$/, /^localStorage: visit 2, remembers since /]) {
    const page = await context.newPage()
    await page.goto('/')
    await expect(page.locator('#memory-local')).toContainText('visit')
    expect(line(await copyResults(page), 'localStorage')).toMatch(expected)
    await page.close()
  }
})

const verdicts: [string, (i: number) => Stamp][] = [
  ['good', () => ({ late: 10 })],
  ['late', () => ({ late: 200 })],
  ['missing', () => 'none'],
  ['partly-missing', (i) => (i ? { late: 10 } : 'none')],
  ['other-clock', () => 'date'],
  ['unreliable', (i) => ({ late: i ? 10 : -20 })],
]
for (const [verdict, stamp] of verdicts) {
  test(`verdict ${verdict}`, async ({ page }) => {
    await open(page)
    await page.evaluate((stamps) => {
      const real = performance.now.bind(performance)
      for (const s of stamps) {
        const t = real()
        performance.now = () => t
        ;(window as any).__piano.emit([0x90, 60, 64], s)
      }
      performance.now = real
    }, Array.from({ length: 12 }, (_, i) => stamp(i)))
    expect(line(await copyResults(page), 'Verdict')).toMatch(new RegExp(`^Verdict: ${verdict} \\(`))
  })
}
