// Counts visits in the two stores a browser offers, to see what it keeps.

export type MemoryResult = { ok: true; visits: number; since: string } | { ok: false; error: string }

interface Record_ {
  visits: number
  since: string
}

const KEY = 'piano-test-visits'

function next(saved: unknown, now: Date): Record_ {
  const old = saved as Partial<Record_> | null | undefined
  return old && typeof old.visits === 'number' && typeof old.since === 'string'
    ? { visits: old.visits + 1, since: old.since }
    : { visits: 1, since: now.toISOString() }
}

const failed = (error: unknown): MemoryResult => ({
  ok: false,
  error: (error as Error | null)?.message || (error as Error | null)?.name || 'no reason given',
})

/** `storage` is a function, because merely reading window.localStorage can throw. */
export function countInStorage(
  storage: () => Pick<Storage, 'getItem' | 'setItem'>,
  now = new Date(),
): MemoryResult {
  try {
    const store = storage()
    let saved: unknown = null
    const text = store.getItem(KEY)
    try {
      saved = text === null ? null : JSON.parse(text)
    } catch {
      // Rubbish in the store: start again.
    }
    const record = next(saved, now)
    store.setItem(KEY, JSON.stringify(record))
    return { ok: true, ...record }
  } catch (error) {
    return failed(error)
  }
}

export function countInDatabase(now = new Date(), timeout = 5000): Promise<MemoryResult> {
  return new Promise((resolve) => {
    // Some in-app browsers never answer, so do not wait for ever.
    const timer = setTimeout(() => resolve(failed(new Error('it did not answer'))), timeout)
    const done = (result: MemoryResult) => {
      clearTimeout(timer)
      resolve(result)
    }
    try {
      const opening = indexedDB.open('piano-test', 1)
      opening.onupgradeneeded = () => void opening.result.createObjectStore('visits')
      opening.onerror = () => done(failed(opening.error))
      opening.onsuccess = () => {
        try {
          const db = opening.result
          const transaction = db.transaction('visits', 'readwrite')
          const store = transaction.objectStore('visits')
          const reading = store.get(KEY)
          let record: Record_
          reading.onsuccess = () => {
            record = next(reading.result, now)
            store.put(record, KEY)
          }
          transaction.oncomplete = () => {
            db.close()
            done({ ok: true, ...record })
          }
          transaction.onabort = () => {
            db.close()
            done(failed(transaction.error))
          }
        } catch (error) {
          done(failed(error))
        }
      }
    } catch (error) {
      done(failed(error))
    }
  })
}
