import type { Worker } from 'tesseract.js'
import { pdfImages, pdfItems } from './pdfText'
import { rowsOf } from './roster'

const MAX_SIDE = 2400
const MAX_PAGES = 3
let reader: Promise<Worker> | undefined

/** Texterkennung auf dem Gerät. Das Bild verlässt es nicht, auch die Erkennung selbst kommt aus der App. */
async function textOf(canvas: HTMLCanvasElement): Promise<string> {
  reader ??= import('tesseract.js').then(t => t.createWorker('deu', t.OEM.LSTM_ONLY, {
    workerPath: `${import.meta.env.BASE_URL}ocr/worker.min.js`, corePath: new URL(`${import.meta.env.BASE_URL}ocr/core.wasm.js`, location.href).href,
    langPath: new URL(`${import.meta.env.BASE_URL}ocr`, location.href).href, workerBlobURL: false, cacheMethod: 'none',
  }))
  reader.catch(() => { reader = undefined })
  return (await (await reader).recognize(canvas)).data.text
}

/** Gibt den Speicher der Texterkennung frei. */
export async function closeReader() {
  const old = reader
  reader = undefined
  await old?.then(w => w.terminate()).catch(() => {})
}

function canvasOf(width: number, height: number) {
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(width)
  canvas.height = Math.round(height)
  return canvas
}

async function photoText(file: Blob): Promise<string> {
  const image = await createImageBitmap(file).catch(() => { throw new Error('This photo cannot be read.') })
  const scale = Math.min(1, MAX_SIDE / Math.max(image.width, image.height))
  const canvas = canvasOf(image.width * scale, image.height * scale)
  canvas.getContext('2d')!.drawImage(image, 0, 0, canvas.width, canvas.height)
  image.close()
  return textOf(canvas)
}

/** Text einer Rechnung, Zeile für Zeile. Eine PDF ohne Text ist ein Scan und wird wie ein Foto gelesen. */
export async function receiptText(file: File): Promise<string> {
  if (file.type !== 'application/pdf' && !/\.pdf$/i.test(file.name)) return photoText(file)
  const items = await pdfItems(await file.arrayBuffer())
  const pages = [...new Set(items.map(i => i.page))]
  if (items.length > 5) return pages.map(n => rowsOf(items.filter(i => i.page === n)).map(r => r.text).join('\n')).join('\n')
  const texts: string[] = []
  for (const canvas of await pdfImages(await file.arrayBuffer(), MAX_PAGES, MAX_SIDE)) texts.push(await textOf(canvas))
  return texts.join('\n')
}
