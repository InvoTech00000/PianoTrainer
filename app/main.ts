import '../styles/app.css'
import type { ConnectResult, MidiDevice, PianoNote } from '../types/contract'
import { countInDatabase, countInStorage, type MemoryResult } from '../lib/memory'
import { NO_ANSWER_MESSAGE, noDevicesMessage, platformOf, problemMessage } from '../lib/messages'
import { createWebMidiLink } from '../lib/midi/web-midi'
import { noteName } from '../lib/notes'
import { chooseOutput } from '../lib/outputs'
import { buildReport, isEcho, type SentNote, type SoundTry } from '../lib/report'
import { summariseStamps, verdictLine } from '../lib/stamps'

const NOTE_ANSWERS = ['Heard it', 'Nothing']
const CLICK_ANSWERS = ['Four even clicks', 'All at once or uneven', 'Nothing']

const link = createWebMidiLink()
const platform = platformOf(navigator.userAgent, navigator.maxTouchPoints || 0)

/** How long a Connect may take before the page says there is no answer. */
const ANSWER_WAIT = 10_000

let connection: ConnectResult | null = null
let everConnected = false
/** A Connect is out, and `slow` once it has taken too long. */
let waiting = false
let slow = false
let attempts = 0
let slowTimer: number | undefined
let chosen: string | null = null
/** The output the person tapped, if they did. */
let picked: string | null = null
let sendFailed = false
let noteTry: SoundTry | null = null
let clicksTry: SoundTry | null = null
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
  chosen = chooseOutput(devices, picked)

  const box = el('devices')
  const focused = (document.activeElement as HTMLElement | null)?.dataset.output
  box.replaceChildren()

  if (waiting && !slow) box.append(make('p', 'Looking for the piano...', 'muted'))
  else if (!everConnected) box.append(make('p', 'Connect to see what is plugged in.', 'muted'))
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
            picked = device.id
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
  if (slow) {
    message = NO_ANSWER_MESSAGE
  } else if (connection && !connection.ok) {
    message = problemMessage(connection.problem, platform, connection.detail)
    if (connection.problem === 'not-supported' && !window.isSecureContext) {
      message = 'This browser only allows MIDI on a secure page. Open the address that starts with https://.'
    }
  } else if (everConnected) {
    if (devices.some((d) => d.connected && d.problem)) message = problemMessage('in-use', platform)
    else if (!devices.some((d) => d.connected)) message = noDevicesMessage(platform)
    else if (sendFailed) message = 'The sound could not be sent. Check the cable, then press Look again.'
  }
  // Only touch the alert when it changes, so it is not read out twice.
  if (el('problem').textContent !== message) el('problem').textContent = message
}

function renderConnect() {
  const button = el('connect')
  const busy = waiting && !slow
  button.textContent = busy
    ? 'Connecting...'
    : slow || (connection && !connection.ok)
      ? 'Try again'
      : connection
        ? 'Look again'
        : 'Connect'
  button.setAttribute('aria-disabled', String(busy))
  const found = link.devices().some((d) => d.connected)
  el('status').textContent = busy
    ? 'If the browser asks to use MIDI, choose Allow.'
    : !slow && connection?.ok && found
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
  el('note-hint').textContent = last ? '' : everConnected ? 'Press a key on the piano.' : 'Connect, then press a key.'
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
    ? `${ons.length} ${ons.length === 1 ? 'note' : 'notes'} so far. Time stamps: ${verdictLine(stamps.verdict)}.`
    : ''
}

function renderAnswers(id: string, attempt: SoundTry | null, options: string[]) {
  const group = el(id)
  group.hidden = !attempt || attempt.failed
  if (!group.children.length) {
    group.append(make('p', 'What did you hear?'))
    for (const option of options) {
      const button = make('button', option)
      button.type = 'button'
      group.append(button)
    }
  }
  group.querySelectorAll('button').forEach((button) => {
    button.setAttribute('aria-pressed', String(button.textContent === attempt?.answer))
    button.onclick = () => {
      if (attempt) attempt.answer = button.textContent
      renderSound()
    }
  })
}

function renderSound() {
  const ready = chosen !== null
  for (const id of ['play-note', 'play-clicks']) el(id).setAttribute('aria-disabled', String(!ready))
  el('sound-hint').textContent = ready ? '' : everConnected ? 'There is no output to send sound to.' : 'Connect the piano first.'
  renderAnswers('note-answers', noteTry, NOTE_ANSWERS)
  renderAnswers('click-answers', clicksTry, CLICK_ANSWERS)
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

function renderAll() {
  renderConnect()
  renderDevices()
  renderNote()
}

async function connect() {
  if (waiting && !slow) return
  const attempt = ++attempts
  waiting = true
  slow = false
  sendFailed = false
  clearTimeout(slowTimer)
  slowTimer = window.setTimeout(() => {
    slow = true
    renderAll()
  }, ANSWER_WAIT)
  renderAll()
  let result: ConnectResult
  try {
    result = await link.connect()
  } catch (error) {
    result = { ok: false, problem: 'unknown', detail: String(error) }
  }
  // A late failure from a Connect that was given up on says nothing new.
  if (attempt !== attempts && !result.ok) return
  clearTimeout(slowTimer)
  waiting = slow = false
  connection = result
  everConnected ||= result.ok
  renderAll()
}

const outputName = (id: string) => link.devices().find((d) => d.kind === 'output' && d.id === id)?.name ?? ''

/** Sends to the chosen output. Returns what to record, or null when there is none. */
function play(action: (outputId: string) => void): SoundTry | null {
  if (chosen === null) return null
  const attempt: SoundTry = { output: outputName(chosen), failed: false, answer: null }
  try {
    action(chosen)
  } catch {
    attempt.failed = true
  }
  sendFailed = attempt.failed
  renderProblem()
  return attempt
}

let noteTimer: number | undefined
/** Sends the note-off still owed by Play a note, to the output the note went to. */
let stopNote: (() => void) | null = null

function endNote() {
  clearTimeout(noteTimer)
  try {
    stopNote?.()
  } catch {
    // Unplugged in the meantime.
  }
  stopNote = null
}

function playNote() {
  const attempt = play((output) => {
    endNote()
    link.noteOn(output, 4, 60, 80)
    sent.push({ midi: 60, channel: 4, at: performance.now() })
    stopNote = () => link.noteOff(output, 4, 60)
    noteTimer = window.setTimeout(endNote, 1000)
  })
  if (!attempt) return
  noteTry = attempt
  renderSound()
}

function playClicks() {
  const attempt = play((output) => {
    const start = performance.now() + 300
    for (let i = 0; i < 4; i++) {
      const midi = i === 0 ? 76 : 77
      const at = start + i * 500
      link.noteOn(output, 10, midi, 100, at)
      link.noteOff(output, 10, midi, at + 100)
      sent.push({ midi, channel: 10, at })
    }
  })
  if (!attempt) return
  clicksTry = attempt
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
    connection: waiting ? 'no-answer' : connection,
    everConnected,
    devices: link.devices(),
    notes: received,
    echoes,
    chosenOutput: chosen === null ? null : outputName(chosen),
    noteTry,
    clicksTry,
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
  if (waiting && !slow) return
  renderConnect()
  renderDevices()
})

el('connect').onclick = () => void connect()
el('play-note').onclick = playNote
el('play-clicks').onclick = playClicks
el('copy').onclick = () => void copy()

function hush() {
  clearTimeout(noteTimer)
  stopNote = null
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
