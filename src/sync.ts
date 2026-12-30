import { checkSignatures, createBackup, mergeBackup, mergeSignatures, parseBackup } from './backup'
import { importCalendar } from './calendar'
import { db } from './db'

/*
 * Abgleich über ein eigenes privates GitHub-Repository. Dort liegen die Einträge in flugbuch.json
 * und optional der regelmäßig abgerufene Kalender in kalender.ics.
 */
const DATA = 'flugbuch.json'
const SIGNATURES = 'signatures.json'
const CALENDAR = 'kalender.ics'
const CALENDAR_URL = 'kalender-url.txt'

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
