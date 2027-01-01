import '../styles/app.css'
import type { ConnectResult, MidiDevice, PianoNote } from '../types/contract'
import { countInDatabase, countInStorage, type MemoryResult } from '../lib/memory'
import { noDevicesMessage, platformOf, problemMessage } from '../lib/messages'
import { createWebMidiLink } from '../lib/midi/web-midi'
import { noteName } from '../lib/notes'
import { buildReport, isEcho, type SentNote } from '../lib/report'
import { summariseStamps, type StampVerdict } from '../lib/stamps'

const NOTE_ANSWERS = ['Heard it', 'Nothing']
const CLICK_ANSWERS = ['Four even clicks', 'All at once or uneven', 'Nothing']
const VERDICTS: Record<StampVerdict, string> = {
  'not-enough': 'not enough yet, play at least 10 notes',
  missing: 'missing, the browser gives none',
  good: 'good',
  'other-clock': 'steady, but counted on another clock',
  unreliable: 'unreliable',
}

const link = createWebMidiLink()
const platform = platformOf(navigator.userAgent, navigator.maxTouchPoints || 0)

let connection: ConnectResult | null = null
let connecting = false
let chosen: string | null = null
let sendFailed = false
let notePlayed = false
let noteHeard: string | null = null
let clicksPlayed = false
let clicksHeard: string | null = null
let localStore: MemoryResult | null = null
let database: MemoryResult | null = null
const received: PianoNote[] = []
const sent: SentNote[] = []
let echoes = 0

const app = document.querySelector<HTMLElement>('#app')!
app.innerHTML = `
  <h1>Piano test</h1>
  <div class="column">
    <section aria-labelledby="h-connect">
      <h2 id="h-connect">Connect</h2>
      <p>Plug the piano in with USB and switch it on.</p>
      <button type="button" id="connect" class="primary">Connect</button>
      <p id="status" role="status"></p>
      <div id="problem" class="problem" role="alert"></div>
    </section>
    <section aria-labelledby="h-devices">
      <h2 id="h-devices">Devices</h2>
      <div id="devices"></div>
    </section>
  </div>
  <div class="column">
    <section aria-labelledby="h-note">
      <h2 id="h-note">Last note</h2>
      <p id="note-name" class="note-name"></p>
      <p id="note-hint" class="muted"></p>
      <dl>
        <div><dt>Velocity</dt><dd id="velocity"></dd></div>
        <div><dt>Channel</dt><dd id="channel"></dd></div>
        <div><dt>Time stamp</dt><dd id="stamp"></dd></div>
        <div><dt>Late by</dt><dd id="late"></dd></div>
      </dl>
      <ul id="recent" class="recent" aria-label="Notes before this one"></ul>
      <p id="stamps" class="muted"></p>
    </section>
  </div>
  <div class="column">
    <section aria-labelledby="h-sound">
      <h2 id="h-sound">Sound</h2>
      <p id="sound-hint" class="muted"></p>
      <button type="button" id="play-note" class="primary">Play a note</button>
      <div id="note-answers" class="answers" role="group" aria-label="What did you hear after the note?" hidden></div>
      <button type="button" id="play-clicks" class="primary">Play 4 clicks</button>
      <div id="click-answers" class="answers" role="group" aria-label="What did you hear after the clicks?" hidden></div>
    </section>
  </div>
  <div class="column">
    <section aria-labelledby="h-memory">
      <h2 id="h-memory">Does it remember?</h2>
      <p id="memory-summary"></p>
      <p id="memory-local"></p>
      <p id="memory-database"></p>
    </section>
    <section aria-labelledby="h-copy">
      <h2 id="h-copy">Results</h2>
      <button type="button" id="copy" class="primary">Copy results</button>
      <p id="copy-status" role="status"></p>
      <textarea id="copy-text" readonly rows="12" aria-label="Test results" hidden></textarea>
    </section>
  </div>
`

const el = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T

function make<K extends keyof HTMLElementTagNameMap>(tag: K, text = '', className = '') {
  const node = document.createElement(tag)
  node.textContent = text
  if (className) node.className = className
  return node
}

const usable = (d: MidiDevice) => d.kind === 'output' && d.connected && !d.problem

function renderDevices() {
  const devices = link.devices()
  const outputs = devices.filter(usable)
  if (!outputs.some((d) => d.id === chosen)) {
    chosen = (outputs.find((d) => /roland|fp-?30/i.test(d.name)) ?? outputs[0])?.id ?? null
  }

  const box = el('devices')
  const focused = (document.activeElement as HTMLElement | null)?.dataset.output
  box.replaceChildren()

  if (connecting) box.append(make('p', 'Looking for the piano...', 'muted'))
  else if (!connection?.ok) box.append(make('p', 'Connect to see what is plugged in.', 'muted'))
  else {
    for (const kind of ['input', 'output'] as const) {
      box.append(make('h3', kind === 'input' ? 'Inputs (from the piano)' : 'Outputs (tap where sound should go)'))
      const list = make('ul', '', 'devices')
      for (const device of devices.filter((d) => d.kind === kind)) {
        const item = make('li')
        const name = device.name || 'No name'
        const state = !device.connected ? 'unplugged' : device.problem ? 'in use by another program' : ''
        const about = [device.maker, state].filter(Boolean).join(', ')
        if (usable(device)) {
          const button = make('button', '', 'output')
          button.type = 'button'
          button.dataset.output = device.id
          button.setAttribute('aria-pressed', String(device.id === chosen))
          button.append(make('span', name), make('small', device.id === chosen ? 'Sound goes here' : about))
          button.onclick = () => {
            chosen = device.id
            renderDevices()
          }
          item.append(button)
        } else {
          item.append(make('span', name), make('small', about))
        }
        list.append(item)
      }
      if (!list.children.length) list.append(make('li', 'None found', 'muted'))
      box.append(list)
    }
    if (focused) box.querySelector<HTMLElement>(`[data-output="${CSS.escape(focused)}"]`)?.focus()
  }
  renderProblem()
  renderSound()
}

function renderProblem() {
  const devices = link.devices()
  let message = ''
  if (connection && !connection.ok) {
    message = problemMessage(connection.problem, platform, connection.detail)
    if (connection.problem === 'not-supported' && !window.isSecureContext) {
      message = 'This browser only allows MIDI on a secure page. Open the address that starts with https://.'
    }
  } else if (connection?.ok) {
    if (devices.some((d) => d.connected && d.problem)) message = problemMessage('in-use', platform)
    else if (!devices.some((d) => d.connected)) message = noDevicesMessage(platform)
    else if (sendFailed) message = 'The sound could not be sent. Check the cable, then press Look again.'
  }
  // Only touch the alert when it changes, so it is not read out twice.
  if (el('problem').textContent !== message) el('problem').textContent = message
}

function renderConnect() {
  const button = el('connect')
  button.textContent = connecting ? 'Connecting...' : connection?.ok ? 'Look again' : connection ? 'Try again' : 'Connect'
  button.setAttribute('aria-disabled', String(connecting))
  const found = link.devices().some((d) => d.connected)
  el('status').textContent = connecting
    ? 'If the browser asks to use MIDI, choose Allow.'
    : connection?.ok && found
      ? 'Connected.'
      : ''
}

const time = (ms: number | null) => (ms === null ? 'none' : `${ms.toFixed(1)} ms`)

function renderNote() {
  const ons = received.filter((n) => n.on)
  const last = ons[ons.length - 1]
  const name = el('note-name')
  name.textContent = last ? noteName(last.midi) : 'No note yet'
  name.classList.toggle('empty', !last)
  el('note-hint').textContent = last ? '' : connection?.ok ? 'Press a key on the piano.' : 'Connect, then press a key.'
  el('velocity').textContent = last ? String(last.velocity) : '–'
  el('channel').textContent = last ? String(last.channel) : '–'
  el('stamp').textContent = last ? time(last.stampedAt) : '–'
  el('late').textContent = !last ? '–' : last.stampedAt === null ? 'unknown' : time(last.arrivedAt - last.stampedAt)
  el('recent').replaceChildren(
    ...ons
      .slice(-6, -1)
      .reverse()
      .map((n) => make('li', `${noteName(n.midi)}, velocity ${n.velocity}, channel ${n.channel}`)),
  )
  const stamps = summariseStamps(ons)
  el('stamps').textContent = ons.length
    ? `${ons.length} ${ons.length === 1 ? 'note' : 'notes'} so far. Time stamps: ${VERDICTS[stamps.verdict]}.` +
      (stamps.onArrival ? ' The browser only stamps notes when they arrive.' : '')
    : ''
}

function renderAnswers(id: string, played: boolean, options: string[], chosenAnswer: string | null, choose: (a: string) => void) {
  const group = el(id)
  group.hidden = !played
  if (!group.children.length) {
    group.append(make('p', 'What did you hear?'))
    for (const option of options) {
      const button = make('button', option)
      button.type = 'button'
      group.append(button)
    }
  }
  group.querySelectorAll('button').forEach((button) => {
    button.setAttribute('aria-pressed', String(button.textContent === chosenAnswer))
    button.onclick = () => choose(button.textContent!)
  })
}

function renderSound() {
  const ready = chosen !== null
  for (const id of ['play-note', 'play-clicks']) el(id).setAttribute('aria-disabled', String(!ready))
  el('sound-hint').textContent = ready ? '' : connection?.ok ? 'There is no output to send sound to.' : 'Connect the piano first.'
  renderAnswers('note-answers', notePlayed, NOTE_ANSWERS, noteHeard, (answer) => {
    noteHeard = answer
    renderSound()
  })
  renderAnswers('click-answers', clicksPlayed, CLICK_ANSWERS, clicksHeard, (answer) => {
    clicksHeard = answer
    renderSound()
  })
}

function memoryLine(name: string, result: MemoryResult | null) {
  if (!result) return `${name}: checking...`
  if (!result.ok) return `${name}: could not be used (${result.error}).`
  if (result.visits < 2) return `${name}: visit 1.`
  const since = new Date(result.since).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })
  return `${name}: visit ${result.visits}. It remembers, since ${since}.`
}

function renderMemory() {
  el('memory-local').textContent = memoryLine('Simple store (localStorage)', localStore)
  el('memory-database').textContent = memoryLine('Database (IndexedDB)', database)
  const results = [localStore, database]
  const visits = results.flatMap((r) => (r?.ok ? [r.visits] : []))
  el('memory-summary').textContent = results.includes(null)
    ? ''
    : !visits.length
      ? 'This browser would not let the page save anything.'
      : Math.max(...visits) < 2
        ? 'First visit. Close the app completely, reopen this page and check that it says visit 2.'
        : 'This browser kept data since your first visit.'
}

async function connect() {
  if (connecting) return
  connecting = true
  sendFailed = false
  renderConnect()
  renderDevices()
  try {
    connection = await link.connect()
  } catch (error) {
    connection = { ok: false, problem: 'unknown', detail: String(error) }
  }
  connecting = false
  renderConnect()
  renderDevices()
  renderNote()
}

/** Runs something that sends to the chosen output. */
function play(action: (outputId: string) => void): boolean {
  if (chosen === null) return false
  try {
    action(chosen)
    sendFailed = false
  } catch {
    sendFailed = true
  }
  renderProblem()
  return !sendFailed
}

let noteTimer: number | undefined

function playNote() {
  const ok = play((output) => {
    link.noteOn(output, 4, 60, 80)
    sent.push({ midi: 60, channel: 4, at: performance.now() })
    clearTimeout(noteTimer)
    noteTimer = window.setTimeout(() => {
      try {
        link.noteOff(output, 4, 60)
      } catch {
        // Unplugged in the meantime.
      }
    }, 1000)
  })
  if (!ok) return
  notePlayed = true
  noteHeard = null
  renderSound()
}

function playClicks() {
  const ok = play((output) => {
    const start = performance.now() + 300
    for (let i = 0; i < 4; i++) {
      const midi = i === 0 ? 76 : 77
      const at = start + i * 500
      link.noteOn(output, 10, midi, 100, at)
      link.noteOff(output, 10, midi, at + 100)
      sent.push({ midi, channel: 10, at })
    }
  })
  if (!ok) return
  clicksPlayed = true
  clicksHeard = null
  renderSound()
}

function report() {
  return buildReport({
    date: new Date(),
    userAgent: navigator.userAgent,
    screen: { width: screen.width, height: screen.height },
    window: { width: innerWidth, height: innerHeight },
    touchPoints: navigator.maxTouchPoints || 0,
    https: location.protocol === 'https:',
    connection,
    devices: link.devices(),
    notes: received,
    echoes,
    chosenOutput: link.devices().find((d) => d.kind === 'output' && d.id === chosen)?.name ?? null,
    notePlayed,
    noteHeard,
    clicksPlayed,
    clicksHeard,
    localStore,
    database,
    wakeLock: 'wakeLock' in navigator,
  })
}

async function copy() {
  const text = report()
  const status = el('copy-status')
  const box = el<HTMLTextAreaElement>('copy-text')
  try {
    // Some in-app browsers never answer, so give up after a moment.
    await Promise.race([
      navigator.clipboard.writeText(text),
      new Promise((_, reject) => setTimeout(reject, 2000)),
    ])
    box.hidden = true
    status.textContent = 'Copied. Paste it into the chat.'
  } catch {
    status.textContent =
      platform === 'ipad'
        ? 'Copy this by hand: press and hold the text, choose Select All, then Copy.'
        : 'Copy this by hand: the text is selected, so press Ctrl+C (Cmd+C on a Mac).'
    box.value = text
    box.hidden = false
    box.focus()
    box.setSelectionRange(0, text.length)
  }
}

let drawing = false
link.onNote((note) => {
  received.push(note)
  if (isEcho(note, sent)) echoes++
  if (!note.on || drawing) return
  drawing = true
  requestAnimationFrame(() => {
    drawing = false
    renderNote()
  })
})
link.onDevicesChanged(() => {
  if (connecting) return
  renderConnect()
  renderDevices()
})

el('connect').onclick = () => void connect()
el('play-note').onclick = playNote
el('play-clicks').onclick = playClicks
el('copy').onclick = () => void copy()

function hush() {
  clearTimeout(noteTimer)
  link.silence()
}
addEventListener('pagehide', hush)
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') hush()
})

renderConnect()
renderDevices()
renderNote()
renderMemory()
localStore = countInStorage(() => window.localStorage)
renderMemory()
void countInDatabase().then((result) => {
  database = result
  renderMemory()
})
