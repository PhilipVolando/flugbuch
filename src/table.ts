/* Liest CSV- und Excel-Dateien als Tabelle. ZIP und XLSX werden ohne zusätzliche Bibliothek entpackt. */

/** Entpackt eine ZIP-Datei. */
export async function unzip(data: Uint8Array<ArrayBuffer>): Promise<Map<string, Uint8Array<ArrayBuffer>>> {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength)
  let end = data.length - 22
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--
  if (end < 0) throw new Error('This ZIP file is damaged.')
  const files = new Map<string, Uint8Array<ArrayBuffer>>()
  let at = view.getUint32(end + 16, true)
  for (let n = view.getUint16(end + 10, true); n > 0; n--) {
    const method = view.getUint16(at + 10, true)
    const size = view.getUint32(at + 20, true)
    const nameLength = view.getUint16(at + 28, true)
    const local = view.getUint32(at + 42, true)
    const name = new TextDecoder().decode(data.subarray(at + 46, at + 46 + nameLength))
    const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true)
    const packed = data.slice(start, start + size)
    if (method === 0) files.set(name, packed)
    else if (method === 8) {
      const stream = new Blob([packed]).stream().pipeThrough(new DecompressionStream('deflate-raw'))
      files.set(name, new Uint8Array(await new Response(stream).arrayBuffer()))
    }
    at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true)
  }
  return files
}

/** Text aus UTF-8, UTF-16 oder, bei älteren Excel-Exporten, Windows-1252. */
export function decode(data: Uint8Array<ArrayBuffer>) {
  if (data[0] === 0xff && data[1] === 0xfe) return new TextDecoder('utf-16le').decode(data)
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(data)
  } catch {
    return new TextDecoder('windows-1252').decode(data)
  }
}

export function readCsv(text: string): string[][] {
  const firstLine = text.split(/\r?\n/, 1)[0]
  const separator = [';', '\t', ','].reduce((a, b) => firstLine.split(b).length > firstLine.split(a).length ? b : a)
  const rows: string[][] = [[]]
  let cell = ''
  let quoted = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (quoted) {
      if (c !== '"') cell += c
      else if (text[i + 1] === '"') { cell += '"'; i++ }
      else quoted = false
    } else if (c === '"' && !cell) quoted = true
    else if (c === separator) { rows.at(-1)!.push(cell); cell = '' }
    else if (c === '\n') { rows.at(-1)!.push(cell); cell = ''; rows.push([]) }
    else if (c !== '\r') cell += c
  }
  rows.at(-1)!.push(cell)
  return rows
}

const unescapeXml = (text: string) => text.replace(/&(#x?[\da-f]+|lt|gt|quot|apos|amp);/gi, (_, e: string) =>
  e[0] === '#' ? String.fromCodePoint(/^#x/i.test(e) ? parseInt(e.slice(2), 16) : Number(e.slice(1)))
    : ({ lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' } as Record<string, string>)[e.toLowerCase()])

const texts = (xml: string) =>
  [...xml.replace(/<rPh[\s\S]*?<\/rPh>/g, '').matchAll(/<t(?: [^>]*)?>([\s\S]*?)<\/t>/g)].map(m => unescapeXml(m[1])).join('')

/** Erstes Blatt einer Excel-Datei. Datum und Uhrzeit bleiben Zahlen, wie Excel sie speichert. */
export function readXlsx(files: Map<string, Uint8Array<ArrayBuffer>>): string[][] {
  // Manche Programme setzen vor jedes Element ein Präfix wie „x:“.
  const xml = (name: string) => {
    const file = files.get(name)
    return file ? decode(file).replace(/<(\/?)\w+:(?=\w)/g, '<$1') : ''
  }
  const workbook = xml('xl/workbook.xml')
  const id = /<sheet [^>]*?r:id="([^"]+)"/.exec(workbook)?.[1]
  const relation = [...xml('xl/_rels/workbook.xml.rels').matchAll(/<Relationship [^>]*>/g)].map(m => m[0]).find(r => r.includes(`Id="${id}"`))
  const target = /Target="([^"]+)"/.exec(relation ?? '')?.[1] ?? 'worksheets/sheet1.xml'
  const sheet = xml(target.startsWith('/') ? target.slice(1) : `xl/${target}`)
  if (!sheet) throw new Error('No worksheet found in this Excel file.')
  const shared = [...xml('xl/sharedStrings.xml').matchAll(/<si(?: [^>]*)?>([\s\S]*?)<\/si>/g)].map(m => texts(m[1]))
  return [...sheet.matchAll(/<row(?: [^>]*[^/])?>([\s\S]*?)<\/row>/g)].map(([, row]) => {
    const cells: string[] = []
    for (const [, attributes, content = ''] of row.matchAll(/<c((?: [^>]*?)?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const letters = / r="([A-Z]+)/.exec(attributes)?.[1]
      const column = letters ? [...letters].reduce((n, l) => n * 26 + l.charCodeAt(0) - 64, 0) - 1 : cells.length
      const type = / t="(\w+)"/.exec(attributes)?.[1]
      const value = unescapeXml(/<v(?: [^>]*)?>([\s\S]*?)<\/v>/.exec(content)?.[1] ?? '')
      cells[column] = type === 's' ? shared[Number(value)] ?? '' : type === 'inlineStr' ? texts(content) : value
    }
    return Array.from(cells, c => c ?? '')
  })
}
