/** Kleiner PDF-Schreiber für Tabellen: Linien, Flächen und Text in Helvetica. Koordinaten in Punkt, Ursprung oben links. */

// Zeichenbreiten von Helvetica für die Codes 32 bis 126, in Tausendsteln der Schriftgröße.
const widths = [
  278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556,
  556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778,
  667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556,
  556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584,
]

const special: Record<string, string> = {
  '–': '\x96', '—': '\x97', '‘': '\x91', '’': '\x92', '“': '\x93', '”': '\x94', '„': '\x84', '…': '\x85', '€': '\x80',
  ł: 'l', Ł: 'L', đ: 'd', Đ: 'D', ı: 'i', œ: '\x9c', Œ: '\x8c',
}

/** Übersetzt in den Zeichensatz WinAnsi. Buchstaben, die dort fehlen, verlieren ihr Akzentzeichen. */
export function winAnsi(text: string) {
  return [...text.normalize('NFC')].map(c => {
    if (special[c]) return special[c]
    if (c < ' ') return ' '
    if (c <= '~' || (c >= '\xa0' && c <= '\xff')) return c
    const base = c.normalize('NFD')[0]
    return base <= '~' ? base : '?'
  }).join('')
}

export const textWidth = (text: string, size: number) =>
  [...winAnsi(text)].reduce((n, c) => n + (widths[c.charCodeAt(0) - 32] ?? 556), 0) * size / 1000

/** Bricht an Leerzeichen um, zu lange Wörter an jeder Stelle. Was nicht in die Zeilen passt, endet mit „…“. */
export function wrap(text: string, width: number, size: number, maxLines: number): string[] {
  const lines: string[] = []
  let line = ''
  for (let word of text.split(/\s+/).filter(Boolean)) {
    const joined = line ? `${line} ${word}` : word
    if (textWidth(joined, size) <= width) { line = joined; continue }
    if (line) lines.push(line)
    while (word.length > 1 && textWidth(word, size) > width) {
      let n = word.length - 1
      while (n > 1 && textWidth(word.slice(0, n), size) > width) n--
      lines.push(word.slice(0, n))
      word = word.slice(n)
    }
    line = word
  }
  if (line) lines.push(line)
  if (lines.length <= maxLines) return lines
  let last = lines[maxLines - 1]
  while (last && textWidth(`${last}…`, size) > width) last = last.slice(0, -1)
  return [...lines.slice(0, maxLines - 1), `${last}…`]
}

const escape = (text: string) => winAnsi(text)
  .replace(/[\\()]/g, '\\$&')
  .replace(/[\x7f-\xff]/g, c => `\\${c.charCodeAt(0).toString(8)}`)
const u32 = (s: string, at: number) =>
  ((s.charCodeAt(at) << 24) | (s.charCodeAt(at + 1) << 16) | (s.charCodeAt(at + 2) << 8) | s.charCodeAt(at + 3)) >>> 0

/** PNG in Graustufen als Bildobjekt. PDF versteht die gepackten Daten unverändert. */
function imageObject(base64: string) {
  const png = atob(base64)
  if (!png.startsWith('\x89PNG') || png.charCodeAt(25) !== 0 || png.charCodeAt(28) !== 0) throw new Error('A signature has an unsupported format.')
  const [width, height, bits] = [u32(png, 16), u32(png, 20), png.charCodeAt(24)]
  let data = ''
  for (let at = 8; at < png.length;) {
    const length = u32(png, at)
    if (png.slice(at + 4, at + 8) === 'IDAT') data += png.slice(at + 8, at + 8 + length)
    at += length + 12
  }
  const hex = Array.from(data, c => c.charCodeAt(0).toString(16).padStart(2, '0')).join('') + '>'
  return `<< /Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceGray /BitsPerComponent ${bits} ` +
    `/Filter [/ASCIIHexDecode /FlateDecode] /DecodeParms [null << /Predictor 15 /Colors 1 /BitsPerComponent ${bits} /Columns ${width} >>] ` +
    `/Length ${hex.length} >>\nstream\n${hex}\nendstream`
}

const n = (value: number) => String(Math.round(value * 100) / 100)

export class Pdf {
  private pages: string[][] = []
  private images: string[] = []
  constructor(readonly width: number, readonly height: number) {}

  addPage() { this.pages.push([]) }
  private get page() { return this.pages.at(-1)! }

  text(text: string, x: number, y: number, size: number, { bold = false, align = 'left' }: { bold?: boolean; align?: 'left' | 'center' | 'right' } = {}) {
    if (!text) return
    const w = textWidth(text, size) * (bold ? 1.06 : 1)
    const left = align === 'left' ? x : align === 'right' ? x - w : x - w / 2
    this.page.push(`BT /${bold ? 'B' : 'R'} ${n(size)} Tf ${n(left)} ${n(this.height - y)} Td (${escape(text)}) Tj ET`)
  }

  line(x1: number, y1: number, x2: number, y2: number, width = 0.4) {
    this.page.push(`${n(width)} w ${n(x1)} ${n(this.height - y1)} m ${n(x2)} ${n(this.height - y2)} l S`)
  }

  shade(x: number, y: number, w: number, h: number, gray = 0.93) {
    this.page.push(`${gray} g ${n(x)} ${n(this.height - y - h)} ${n(w)} ${n(h)} re f 0 g`)
  }

  /** Setzt ein PNG in Graustufen verkleinert in den Rahmen. */
  image(base64: string, x: number, y: number, maxWidth: number, maxHeight: number) {
    const png = atob(base64.slice(0, 64))
    const scale = Math.min(maxWidth / u32(png, 16), maxHeight / u32(png, 20))
    const [w, h] = [u32(png, 16) * scale, u32(png, 20) * scale]
    this.images.push(base64)
    this.page.push(`q ${n(w)} 0 0 ${n(h)} ${n(x + (maxWidth - w) / 2)} ${n(this.height - y - (maxHeight + h) / 2)} cm /I${this.images.length} Do Q`)
  }

  /** Die Datei besteht nur aus ASCII-Zeichen, daher ist die Länge des Textes auch die Länge in Bytes. */
  build(title: string): string {
    const firstImage = 6 + this.pages.length * 2
    const xobjects = this.images.map((_, i) => `/I${i + 1} ${firstImage + i} 0 R`).join(' ')
    const objects = [
      '<< /Type /Catalog /Pages 2 0 R >>',
      `<< /Type /Pages /Count ${this.pages.length} /Kids [${this.pages.map((_, i) => `${6 + i * 2} 0 R`).join(' ')}] >>`,
      '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
      '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>',
      `<< /Title (${escape(title)}) >>`,
      ...this.pages.flatMap((page, i) => {
        const content = page.join('\n')
        return [
          `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${n(this.width)} ${n(this.height)}] /Resources << /Font << /R 3 0 R /B 4 0 R >> /XObject << ${xobjects} >> >> /Contents ${7 + i * 2} 0 R >>`,
          `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
        ]
      }),
      ...this.images.map(imageObject),
    ]
    let file = '%PDF-1.4\n'
    const offsets = objects.map((object, i) => {
      const at = file.length
      file += `${i + 1} 0 obj\n${object}\nendobj\n`
      return at
    })
    const start = file.length
    return `${file}xref\n0 ${objects.length + 1}\n0000000000 65535 f \n` +
      offsets.map(o => `${String(o).padStart(10, '0')} 00000 n \n`).join('') +
      `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Info 5 0 R >>\nstartxref\n${start}\n%%EOF\n`
  }
}
