// What the test page promises to do.
import { expect, test } from '@playwright/test'
import { connect, copyResults, emit, fakePiano, line, open, PIANO, plug, sentMessages } from './piano'

const pressed = (page: import('@playwright/test').Page) => page.locator('button.output[aria-pressed="true"]')

test('lists devices, picks the Roland, and sends only to the chosen output', async ({ page }) => {
  await open(page)
  await expect(page.locator('#devices')).toContainText('Microsoft GS Wavetable Synth')
  await expect(page.locator('#devices')).toContainText('Roland Digital Piano')
  await expect(pressed(page)).toContainText('Roland')
  await page.locator('#play-note').click()
  expect((await sentMessages(page)).map((m) => m.id)).toEqual(['out1'])
  await page.waitForTimeout(1200)
  await page.getByRole('button', { name: /Wavetable/ }).click()
  const before = (await sentMessages(page)).length
  await page.locator('#play-note').click()
  await page.locator('#play-clicks').click()
  await page.waitForTimeout(1200)
  expect(new Set((await sentMessages(page)).slice(before).map((m) => m.id))).toEqual(new Set(['synth']))
})

for (const [midi, name] of [[60, 'C4'], [21, 'A0'], [108, 'C8']] as const) {
  test(`shows note ${midi} as ${name} with velocity and channel`, async ({ page }) => {
    await open(page)
    await emit(page, [0x92, midi, 77])
    await expect(page.locator('#note-name')).toHaveText(name)
    await expect(page.locator('#velocity')).toHaveText('77')
    await expect(page.locator('#channel')).toHaveText('3')
  })
}

test('note-off, clock, active sensing and pedal are not counted as notes', async ({ page }) => {
  await open(page)
  await emit(page, [0x90, 60, 90])
  for (const data of [[0x90, 60, 0], [0x80, 60, 40], [0xf8], [0xfe], [0xb0, 64, 127], [0xe0, 0, 64]]) {
    await emit(page, data)
  }
  await expect(page.locator('#stamps')).toContainText('1 note so far')
  expect(line(await copyResults(page), 'Notes received')).toBe('Notes received: 1')
})

test('Play a note: channel 4 now, note-off about a second later', async ({ page }) => {
  await open(page)
  await page.locator('#play-note').click()
  await page.waitForTimeout(1300)
  const [on, off, ...rest] = await sentMessages(page)
  expect(rest).toEqual([])
  expect(on!.data).toEqual([0x93, 60, 80])
  expect(on!.at).toBeUndefined()
  expect(off!.data.slice(0, 2)).toEqual([0x83, 60])
  expect(off!.now - on!.now).toBeGreaterThan(900)
  expect(off!.now - on!.now).toBeLessThan(1300)
})

test('Play 4 clicks: channel 10, all sent at once, 500 ms apart in the future', async ({ page }) => {
  await open(page)
  await page.locator('#play-clicks').click()
  const sent = await sentMessages(page)
  const ons = sent.filter((m) => m.data[0] === 0x99)
  expect(ons).toHaveLength(4)
  expect(sent).toHaveLength(8)
  expect(Math.max(...sent.map((m) => m.now)) - Math.min(...sent.map((m) => m.now))).toBeLessThan(50)
  for (const m of ons) expect(m.at!).toBeGreaterThan(m.now)
  expect(ons.slice(1).map((m, i) => Math.round(m.at! - ons[i]!.at!))).toEqual([500, 500, 500])
})

const errors = [
  { title: 'no MIDI, computer', mode: 'none', ua: 'Mozilla/5.0 (X11; Linux x86_64)', says: 'Chrome or Edge' },
  { title: 'no MIDI, iPad', mode: 'none', ua: 'Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X)', says: 'MIDIWeb Browser' },
  { title: 'denied', mode: 'denied', ua: 'Mozilla/5.0 (X11; Linux x86_64)', says: 'MIDI was not allowed' },
] as const
for (const e of errors) {
  test.describe(e.title, () => {
    test.use({ userAgent: e.ua })
    test('says what to do', async ({ page }) => {
      await open(page, { mode: e.mode })
      await expect(page.locator('#problem')).toContainText(e.says)
      expect(line(await copyResults(page), 'Connect:')).toMatch(/failed/)
    })
  })
}

test('one port in use: says so, and the other port still works', async ({ page }) => {
  await open(page, { ports: [...PIANO, { id: 'busy', kind: 'input', name: 'Busy port', openFails: true }] })
  await expect(page.locator('#problem')).toContainText('in use by another program')
  await emit(page, [0x90, 60, 50])
  await expect(page.locator('#note-name')).toHaveText('C4')
  await page.locator('#play-note').click()
  expect((await sentMessages(page))[0]!.id).toBe('out1')
})

for (const [system, ua, driver] of [
  ['Windows', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)', true],
  ['Mac', 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', false],
] as const) {
  test.describe(`no devices, ${system}`, () => {
    test.use({ userAgent: ua })
    test(`driver hint: ${driver}`, async ({ page }) => {
      await open(page, { ports: [] })
      await expect(page.locator('#problem')).toContainText('no piano was found')
      expect((await page.locator('#problem').textContent())!.includes('driver')).toBe(driver)
    })
  })
}

test('unplug, replug and Look again: each note still counted once', async ({ page }) => {
  await open(page)
  for (let i = 0; i < 3; i++) {
    await plug(page, 'in1', false)
    await plug(page, 'in1', true)
    await connect(page)
  }
  await emit(page, [0x90, 60, 50])
  expect(line(await copyResults(page), 'Notes received')).toBe('Notes received: 1')
})

test('old add-on without open, clear or time stamps still works', async ({ page }) => {
  await open(page, { old: true })
  await emit(page, [0x90, 60, 50], 'none')
  await expect(page.locator('#stamp')).toHaveText('none')
  await expect(page.locator('#late')).toHaveText('unknown')
  await page.locator('#play-clicks').click()
  await page.evaluate(() => window.dispatchEvent(new Event('pagehide')))
})

test('counts visit 1, then 2 after reopening, in both stores', async ({ context }) => {
  for (const visit of [1, 2]) {
    const page = await context.newPage()
    await page.goto('/')
    await expect(page.locator('#memory-local')).toContainText(`visit ${visit}`)
    await expect(page.locator('#memory-database')).toContainText(`visit ${visit}`)
    await page.close()
  }
})

test('untouched page reports Not tested', async ({ page }) => {
  await fakePiano(page)
  await page.goto('/')
  const report = await copyResults(page)
  for (const start of ['Connect:', 'Inputs', 'Outputs', 'Chosen output', 'Notes received', 'Play a note', 'Play 4 clicks']) {
    expect(line(report, start)).toContain('Not tested')
  }
})

test('the copied report matches what happened', async ({ page }) => {
  await open(page)
  await emit(page, [0x90, 60, 12])
  await emit(page, [0x91, 62, 110])
  await page.locator('#play-note').click()
  await page.getByRole('button', { name: 'Heard it' }).click()
  await page.locator('#play-clicks').click()
  const report = await copyResults(page)
  expect(line(report, 'Notes received')).toBe('Notes received: 2')
  expect(line(report, 'Channels seen')).toBe('Channels seen: 1, 2')
  expect(line(report, 'Velocity')).toBe('Velocity: lowest 12, highest 110')
  expect(line(report, 'Play a note')).toBe('Play a note: Heard it (output: Roland Digital Piano)')
  expect(line(report, 'Play 4 clicks')).toBe('Play 4 clicks: played, no answer given (output: Roland Digital Piano)')
})

for (const how of ['refuses', 'never answers'] as const) {
  test(`clipboard ${how}: the text is shown and selected`, async ({ page }) => {
    await open(page)
    await page.evaluate((h) => {
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: { writeText: () => (h === 'refuses' ? Promise.reject(new Error('no')) : new Promise(() => {})) },
      })
    }, how)
    await page.locator('#copy').click()
    await expect(page.locator('#copy-text')).toBeVisible()
    await expect(page.locator('#copy-text')).toHaveValue(/Piano test results[\s\S]*Wake lock/)
    expect(
      await page.locator('#copy-text').evaluate((t: HTMLTextAreaElement) => t.selectionEnd - t.selectionStart === t.value.length),
    ).toBe(true)
  })
}

test('leaving the page silences only channels 4 and 10', async ({ page }) => {
  await open(page)
  await page.locator('#play-note').click()
  await page.locator('#play-clicks').click()
  const before = (await sentMessages(page)).length
  await page.evaluate(() => window.dispatchEvent(new Event('pagehide')))
  const after = (await sentMessages(page)).slice(before).filter((m) => m.data.length)
  expect(new Set(after.map((m) => m.data[0]! & 0x0f))).toEqual(new Set([3, 9]))
  expect(after.some((m) => m.data[0] === 0x83 && m.data[1] === 60)).toBe(true)
  for (const channel of [3, 9]) expect(after.some((m) => m.data[0] === (0xb0 | channel) && m.data[1] === 120)).toBe(true)
})

test('a device name with HTML is shown as text', async ({ page }) => {
  const name = '<img src=x onerror="window.__ran=1">'
  await open(page, { ports: [{ id: 'out1', kind: 'output', name, maker: name }] })
  await expect(page.locator('#devices')).toContainText(name)
  expect(await page.locator('#devices img').count()).toBe(0)
  expect(await page.evaluate(() => (window as any).__ran)).toBeUndefined()
})

for (const [width, height] of [[360, 740], [390, 844], [768, 1024], [1024, 768], [1180, 820], [1280, 800], [1366, 1024], [1440, 900]]) {
  test(`${width}x${height}: no sideways scroll, big buttons, no errors, no outside requests`, async ({ page }, info) => {
    const problems: string[] = []
    const outside: string[] = []
    page.on('pageerror', (e) => problems.push(e.message))
    page.on('console', (m) => m.type() === 'error' && problems.push(m.text()))
    page.on('request', (r) => !/^(http:\/\/localhost:4173\/|data:)/.test(r.url()) && outside.push(r.url()))
    await page.setViewportSize({ width: width!, height: height! })
    await open(page, { ports: [...PIANO, { id: 'long', kind: 'output', name: 'Very'.repeat(60), maker: 'x'.repeat(200) }] })
    await emit(page, [0x90, 60, 50])
    await page.locator('#play-note').click()
    await page.locator('#play-clicks').click()
    await page.evaluate(() => {
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: () => Promise.reject() } })
    })
    await page.locator('#copy').click()
    await expect(page.locator('#copy-text')).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
    const small = await page.locator('button:visible').evaluateAll((all) =>
      all.filter((b) => b.getBoundingClientRect().height < 44).map((b) => b.textContent),
    )
    expect(small).toEqual([])
    expect(problems).toEqual([])
    expect(outside).toEqual([])
    await info.attach('page', { body: await page.screenshot({ fullPage: true }), contentType: 'image/png' })
    await page.screenshot({ fullPage: true, path: `${process.env.SHOTS ?? info.outputDir}/${width}x${height}.png` })
  })
}

test('the built site works from a sub-folder, as on GitHub Pages', async ({ page }) => {
  const missing: string[] = []
  await page.route('**/*', (route) => {
    const path = new URL(route.request().url()).pathname
    const file = path.startsWith('/PianoTrainer/') ? `dist/${path.slice('/PianoTrainer/'.length) || 'index.html'}` : ''
    if (!file) {
      missing.push(path)
      return route.fulfill({ status: 404 })
    }
    return route.fulfill({ path: file })
  })
  await fakePiano(page)
  await page.goto('/PianoTrainer/')
  await connect(page)
  await expect(page.locator('#devices')).toContainText('Roland')
  await expect(page.locator('button.primary').first()).toHaveCSS('min-height', '56px')
  expect(missing).toEqual([])
})

test('pressing Connect twice quickly asks the browser once', async ({ page }) => {
  await fakePiano(page, { mode: 'hang' })
  await page.goto('/')
  await page.locator('#connect').click()
  await page.locator('#connect').click({ force: true })
  expect(await page.evaluate(() => (window as any).__piano.requests)).toBe(1)
})
