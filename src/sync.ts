import { addRequests, dueRequests, type Requests, type Result, type Results } from './actualTimes'
import { checkExpenses, checkSignatures, checkTracks, createBackup, mergeBackup, mergeExpenses, mergeSignatures, mergeTracks, parseBackup } from './backup'
import { importCalendar } from './calendar'
import { db, saveTracks } from './db'
import { belongs, newTracks } from './track'

/*
 * Abgleich über ein eigenes privates GitHub-Repository. Dort liegen die Einträge in flugbuch.json
 * und optional der regelmäßig abgerufene Kalender in kalender.ics.
 */
const DATA = 'flugbuch.json'
const SIGNATURES = 'signatures.json'
const EXPENSES = 'expenses.json'
const TRACKS = 'tracks.json'
const CALENDAR = 'kalender.ics'
const CALENDAR_URL = 'kalender-url.txt'
const TIMES = 'flugzeiten.json'
const TIMES_REQUEST = 'flugzeiten-anfrage.json'

class HttpError extends Error {
  constructor(public status: number) { super(`GitHub returned error ${status}.`) }
}

async function github(path: string, token: string, init: RequestInit = {}, accept = 'application/vnd.github+json') {
  const res = await fetch(`https://api.github.com/repos/${path}`, {
    ...init,
    cache: 'no-store',
    headers: { Authorization: `Bearer ${token}`, Accept: accept },
    signal: AbortSignal.timeout(30_000),
  })
  if (!res.ok) throw new HttpError(res.status)
  return res
}

/** Liest eine Datei. Der Inhalt kommt über die Blob-Schnittstelle, weil `contents` ab 1 MB keinen liefert. */
async function read(repo: string, token: string, file: string): Promise<{ sha: string; text: string } | null> {
  try {
    const { sha } = await (await github(`${repo}/contents/${file}`, token)).json()
    const text = await (await github(`${repo}/git/blobs/${sha}`, token, {}, 'application/vnd.github.raw+json')).text()
    return { sha, text }
  } catch (e) {
    if (e instanceof HttpError && e.status === 404) return null
    throw e
  }
}

function toBase64(text: string) {
  let binary = ''
  for (const byte of new TextEncoder().encode(text)) binary += String.fromCharCode(byte)
  return btoa(binary)
}

const write = (repo: string, token: string, file: string, text: string, sha?: string) =>
  github(`${repo}/contents/${file}`, token, {
    method: 'PUT',
    body: JSON.stringify({ message: 'Sync', content: toBase64(text), sha }),
  })

// 409/422: Ein anderes Gerät oder der Kalenderabruf war schneller.
const isConflict = (e: unknown) => e instanceof HttpError && (e.status === 409 || e.status === 422)

/** Legt den Kalender-Link im privaten Repository ab. Dort startet das den Abruf. */
export async function saveCalendarUrl(input: string) {
  const c = await db.connection.get('github')
  if (!c) throw new Error('Please connect sync first.')
  const url = input.trim().replace(/^webcal:/i, 'https:')
  if (!/^https:\/\/[^\s"\\]+$/.test(url) || !URL.canParse(url))
    throw new Error('Please enter a full link starting with https://.')
  for (let attempt = 1; ; attempt++) {
    try {
      const old = await read(c.repo, c.token, CALENDAR_URL)
      if (old?.text.trim() !== url) await write(c.repo, c.token, CALENDAR_URL, `${url}\n`, old?.sha)
      break
    } catch (e) {
      if (isConflict(e) && attempt < 4) continue
      throw new Error(e instanceof HttpError ? e.message : 'GitHub cannot be reached right now.')
    }
  }
  // Der Abruf bei GitHub dauert etwa eine Minute.
  for (const seconds of [45, 90, 180]) setTimeout(() => void sync(), seconds * 1000)
}

const readJson = async <T>(repo: string, token: string, file: string) => {
  const found = await read(repo, token, file)
  return { sha: found?.sha, value: (found ? JSON.parse(found.text) : {}) as T }
}

/** Zeiten von FlightAware, die der Abruf im privaten Repository abgelegt hat. Ohne Verbindung keine. */
export async function readActualTimes(): Promise<Results> {
  const c = await db.connection.get('github')
  return c ? (await readJson<Results>(c.repo, c.token, TIMES)).value : {}
}

/** Fordert die Zeiten eines Flugs an und wartet auf das Ergebnis. Der Abruf läuft bei GitHub, weil der Schlüssel dort liegt. */
export async function requestActualTimes(key: string, signal: AbortSignal): Promise<Result> {
  const c = await db.connection.get('github')
  if (!c) throw new Error('Please connect sync first.')
  try {
    let asked = ''
    for (let attempt = 1; !asked; attempt++) {
      const old = await readJson<Requests>(c.repo, c.token, TIMES_REQUEST)
      const next = addRequests(old.value, [key], Date.now())
      try {
        await write(c.repo, c.token, TIMES_REQUEST, JSON.stringify(next, null, 1), old.sha)
        asked = next[key]
      } catch (e) {
        if (!isConflict(e) || attempt >= 4) throw e
      }
    }
    for (let i = 0; i < 24 && !signal.aborted; i++) {
      await new Promise(done => setTimeout(done, 5000))
      const result = (await readActualTimes())[key]
      if (result?.asked === asked) return result
    }
  } catch (e) {
    throw new Error(e instanceof HttpError ? e.message : 'GitHub cannot be reached right now.')
  }
  throw new Error('No answer yet. Please open this entry again in a few minutes.')
}

/** Übernimmt neue Flugspuren und fordert Zeiten und Spuren für gelandete Flüge an. Ein Fehler hier darf den Abgleich nicht aufhalten. */
async function requestDue(repo: string, token: string) {
  try {
    const flights = await db.flights.toArray()
    const withTrack = async () => {
      const tracks = new Map((await db.tracks.toArray()).map(t => [t.id, t]))
      return new Set(flights.filter(f => belongs(tracks.get(f.id), f)).map(f => f.id))
    }
    if (!dueRequests(flights, {}, {}, Date.now(), await withTrack()).length) return
    const results = await readJson<Results>(repo, token, TIMES)
    await saveTracks(newTracks(flights, await db.tracks.toArray(), results.value))
    const requests = await readJson<Requests>(repo, token, TIMES_REQUEST)
    const keys = dueRequests(flights, results.value, requests.value, Date.now(), await withTrack())
    if (keys.length) await write(repo, token, TIMES_REQUEST, JSON.stringify(addRequests(requests.value, keys, Date.now()), null, 1), requests.sha)
  } catch { /* der nächste Abgleich versucht es wieder */ }
}

/** Prüft beim Verbinden, dass das Repository erreichbar und wirklich privat ist. */
export async function connect(repo: string, token: string) {
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) throw new Error('Please enter the repository as “name/repository”.')
  let info: { private?: boolean }
  try {
    info = await (await github(repo, token)).json()
  } catch (e) {
    if (e instanceof HttpError && e.status === 401)
      throw new Error('GitHub does not recognise this token. It was copied incompletely, has expired or was deleted.')
    if (e instanceof HttpError && e.status === 404)
      throw new Error(`The token is valid but cannot see “${repo}”. Either the name is misspelt or the repository is not selected for this token.`)
    if (e instanceof HttpError) throw new Error(e.message)
    throw new Error('GitHub cannot be reached.')
  }
  if (!info.private) throw new Error('This repository is public. Please make it private first.')
  await db.connection.put({ id: 'github', repo, token, lastSync: '' })
}

/** Unterschriften liegen in einer eigenen Datei und werden nur übertragen, wenn sich etwas geändert hat. */
async function syncSignatures(repo: string, token: string, known?: string) {
  for (let attempt = 1; ; attempt++) {
    const list: { name: string; sha: string }[] = await (await github(`${repo}/contents/`, token)).json()
    const sha = list.find(f => f.name === SIGNATURES)?.sha
    if (sha && sha === known) return
    const remote = sha ? await read(repo, token, SIGNATURES) : null
    if (remote) {
      const signatures: unknown = JSON.parse(remote.text)
      checkSignatures(signatures)
      await mergeSignatures(signatures)
    }
    const local = await db.signatures.orderBy('id').toArray()
    const text = JSON.stringify(local, null, 1)
    if (local.length && text !== remote?.text) {
      try {
        await write(repo, token, SIGNATURES, text, remote?.sha)
      } catch (e) {
        if (isConflict(e) && attempt < 4) continue
        throw e
      }
      return // den neuen Stand vermerkt der nächste Abgleich
    }
    await db.connection.update('github', { signatureSha: remote?.sha ?? '' })
    return
  }
}

/** Kosten liegen wie die Unterschriften in einer eigenen Datei. So kann eine ältere App-Version sie nicht löschen. */
async function syncExpenses(repo: string, token: string, known?: string) {
  for (let attempt = 1; ; attempt++) {
    const list: { name: string; sha: string }[] = await (await github(`${repo}/contents/`, token)).json()
    const sha = list.find(f => f.name === EXPENSES)?.sha
    if (sha && sha === known) return
    const remote = sha ? await read(repo, token, EXPENSES) : null
    if (remote) {
      const expenses: unknown = JSON.parse(remote.text)
      checkExpenses(expenses)
      await mergeExpenses(expenses)
    }
    const local = await db.expenses.orderBy('id').toArray()
    const text = JSON.stringify(local, null, 1)
    if (local.length && text !== remote?.text) {
      try {
        await write(repo, token, EXPENSES, text, remote?.sha)
      } catch (e) {
        if (isConflict(e) && attempt < 4) continue
        throw e
      }
      return // den neuen Stand vermerkt der nächste Abgleich
    }
    await db.connection.update('github', { expensesSha: remote?.sha ?? '' })
    return
  }
}

/** Flugspuren liegen ebenfalls in einer eigenen Datei. */
async function syncTracks(repo: string, token: string, known?: string) {
  for (let attempt = 1; ; attempt++) {
    const list: { name: string; sha: string }[] = await (await github(`${repo}/contents/`, token)).json()
    const sha = list.find(f => f.name === TRACKS)?.sha
    if (sha && sha === known) return
    const remote = sha ? await read(repo, token, TRACKS) : null
    if (remote) {
      const tracks: unknown = JSON.parse(remote.text)
      checkTracks(tracks)
      await mergeTracks(tracks)
    }
    const local = await db.tracks.orderBy('id').toArray()
    const text = JSON.stringify(local, null, 1)
    if (local.length && text !== remote?.text) {
      try {
        await write(repo, token, TRACKS, text, remote?.sha)
      } catch (e) {
        if (isConflict(e) && attempt < 4) continue
        throw e
      }
      return // den neuen Stand vermerkt der nächste Abgleich
    }
    await db.connection.update('github', { trackSha: remote?.sha ?? '' })
    return
  }
}

async function syncOnce() {
  const c = await db.connection.get('github')
  if (!c) return
  for (let attempt = 1; ; attempt++) {
    const remote = await read(c.repo, c.token, DATA)
    if (remote) await mergeBackup(parseBackup(remote.text))
    if (attempt === 1) {
      const calendar = await read(c.repo, c.token, CALENDAR)
      if (calendar) await importCalendar(calendar.text)
    }
    const { createdAt: _, ...local } = await createBackup()
    const text = JSON.stringify({ createdAt: '', ...local }, null, 1)
    if (text !== remote?.text) {
      try {
        await write(c.repo, c.token, DATA, text, remote?.sha)
      } catch (e) {
        // Neu laden und zusammenführen.
        if (isConflict(e) && attempt < 4) continue
        throw e
      }
    }
    await syncSignatures(c.repo, c.token, c.signatureSha)
    await syncExpenses(c.repo, c.token, c.expensesSha)
    await requestDue(c.repo, c.token)
    await syncTracks(c.repo, c.token, (await db.connection.get('github'))?.trackSha)
    await db.connection.update('github', { lastSync: new Date().toISOString(), error: '' })
    return
  }
}

let running: Promise<void> | null = null
let again = false

/** Gleicht ab. Läuft schon ein Abgleich, folgt danach genau ein weiterer. */
export function sync(): Promise<void> {
  if (running) { again = true; return running }
  running = (async () => {
    do {
      again = false
      try {
        await syncOnce()
      } catch (e) {
        const error = !(e instanceof HttpError)
          ? (e as Error).message.startsWith('This file') ? (e as Error).message : 'GitHub cannot be reached right now.'
          : e.status === 401 ? 'The token is invalid or has expired.'
          : e.status === 403 ? 'The token is not allowed to write to the repository.'
          : e.message
        await db.connection.update('github', { error })
      }
    } while (again)
  })().finally(() => { running = null })
  return running
}

/** Gleicht beim Start, bei Rückkehr in die App, bei neuem Netz und nach Änderungen ab. */
export function startSync() {
  void sync()
  addEventListener('online', () => void sync())
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') void sync() })
}

let timer: ReturnType<typeof setTimeout> | undefined
export function syncSoon() {
  clearTimeout(timer)
  timer = setTimeout(() => void sync(), 2000)
}
