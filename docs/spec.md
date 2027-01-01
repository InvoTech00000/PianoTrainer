# Spec

This repository is public. No practice data, imported scores or personal details go in it, this file included.

**Status:** the test page is approved. The version 1 plan is written after the test results are in, and waits for the product owner's yes.

## Now: the MIDI test page

One page that answers one question: can this browser talk to the piano well enough to build on? It is opened on an iPad, a MacBook and a Windows laptop, each connected to a Roland FP-30X by USB.

**On the page**

1. **Connect** button. Then a list of every MIDI input and output. Tap an output to choose where sound goes.
2. **The last note played**, large: name, velocity, channel, time stamp, and how late it reached the page. Under it, the last few notes.
3. **Play a note** on channel 4, and **Play 4 clicks** on channel 10. After each, two or three large buttons ask what was heard.
4. **Does it remember?** The page counts visits, so closing and reopening it shows whether this browser keeps saved data.
5. **Copy results**, to paste into the chat. If copying fails, the text is shown so that it can be selected by hand.

**Rules**

- The four clicks are sent all at once with future times. Four even clicks mean that scheduling works. One burst means that it does not.
- When something fails, one plain message says what to do: no MIDI in this browser, permission denied, or the piano is in use by another program. On Windows, it also says to check the Roland USB driver.
- Leaving the page stops all sound.
- Results stay on the device until the person copies them.

**Finished means:** it works with a pretend piano in tests, it is published over HTTPS, and results have come back from the iPad.

## After that

If MIDI does not work on the iPad at all, building stops and the product owner gets the options: a native iPad app, or Chrome on a computer.

## Decisions

| Date | Decision | Why |
| --- | --- | --- |
| 2027-01-01 | Vite and TypeScript, not Next.js | The product owner asked for it. A static site needs no server |
| 2027-01-01 | GitHub Pages, public repository | Free, HTTPS, one address for every device |
| 2027-01-01 | On iPad, try MIDIWeb Browser first, and Web MIDI Browser second | The second was last updated in 2016 and has reports of crashes |
| 2027-01-01 | Version 1 saves on each device. Sync comes right after it | If the iPad browser forgets saved data, sync moves into version 1 |
| 2027-01-01 | Screens use the piano only through `MidiLink` in `types/contract.ts` | So that the app can move into a native iPad app later |
