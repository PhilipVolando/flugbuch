import { createBackup, mergeBackup, parseBackup } from './backup'
import { importCalendar } from './calendar'
import { db } from './db'

/*
 * Abgleich über ein eigenes privates GitHub-Repository. Dort liegen die Einträge in flugbuch.json
 * und optional der regelmäßig abgerufene Kalender in kalender.ics.
 */
const DATA = 'flugbuch.json'
const CALENDAR = 'kalender.ics'

class HttpError extends Error {
  constructor(public status: number) { super(`GitHub antwortet mit Fehler ${status}.`) }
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

/** Prüft beim Verbinden, dass das Repository erreichbar und wirklich privat ist. */
export async function connect(repo: string, token: string) {
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) throw new Error('Bitte das Repository als „name/repository“ eintragen.')
  let info: { private?: boolean }
  try {
    info = await (await github(repo, token)).json()
  } catch (e) {
    if (e instanceof HttpError)
      throw new Error('Repository nicht gefunden oder Schlüssel ohne Zugriff.')
    throw new Error('GitHub ist nicht erreichbar.')
  }
  if (!info.private) throw new Error('Dieses Repository ist öffentlich. Bitte stell es zuerst auf privat.')
  await db.connection.put({ id: 'github', repo, token, lastSync: '' })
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
        await github(`${c.repo}/contents/${DATA}`, c.token, {
          method: 'PUT',
          body: JSON.stringify({ message: 'Abgleich', content: toBase64(text), sha: remote?.sha }),
        })
      } catch (e) {
        // 409/422: Ein anderes Gerät war schneller. Neu laden und zusammenführen.
        if (e instanceof HttpError && (e.status === 409 || e.status === 422) && attempt < 4) continue
        throw e
      }
    }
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
          ? (e as Error).message.startsWith('Die Datei') ? (e as Error).message : 'GitHub ist gerade nicht erreichbar.'
          : e.status === 401 ? 'Der Schlüssel ist ungültig oder abgelaufen.'
          : e.status === 403 ? 'Der Schlüssel darf nicht in das Repository schreiben.'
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
