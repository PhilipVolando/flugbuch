import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist/legacy/build/pdf.mjs'
import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'
import type { Item } from './roster'

GlobalWorkerOptions.workerSrc = workerUrl

/** Liest den Text einer PDF samt Lage auf der Seite. Die Datei verlässt das Gerät nicht. */
export async function pdfItems(data: ArrayBuffer): Promise<Item[]> {
  const task = getDocument({ data: new Uint8Array(data) })
  try {
    const pdf = await task.promise
    const items: Item[] = []
    for (let page = 1; page <= pdf.numPages; page++) {
      const p = await pdf.getPage(page)
      const view = p.getViewport({ scale: 1 }) // berücksichtigt die Drehung der Seite
      for (const item of (await p.getTextContent()).items) {
        if (!('str' in item) || !item.str.trim()) continue
        const [x, y] = view.convertToViewportPoint(item.transform[4], item.transform[5])
        items.push({ page, x, y, text: item.str })
      }
    }
    return items
  } catch (e) {
    throw new Error((e as Error).name === 'PasswordException' ? 'This PDF is protected by a password.' : 'This PDF cannot be read.')
  } finally {
    void task.destroy()
  }
}
