import { useEffect, useRef, useState, type PointerEvent } from 'react'
import { localToday } from './expiry'
import { grayPng } from './grayPng'
import { showDate, type Signature } from './model'

type Point = [number, number]
export type NewSignature = Pick<Signature, 'png' | 'signedAt'>
const WIDTH = 400
const HEIGHT = 200

/** Zeichnet Datum und Striche. Das Datum ist Teil des Bildes und lässt sich nicht nachträglich ändern. */
function draw(canvas: HTMLCanvasElement, strokes: Point[][], date: string) {
  const c = canvas.getContext('2d')!
  c.fillStyle = '#fff'
  c.fillRect(0, 0, WIDTH, HEIGHT)
  c.fillStyle = '#ddd'
  c.font = 'bold 76px Helvetica, Arial, sans-serif'
  c.textAlign = 'center'
  c.textBaseline = 'middle'
  const [year, month, day] = date.split('-')
  c.fillText(`${day}.${month}.${year.slice(2)}`, WIDTH / 2, HEIGHT / 2)
  c.strokeStyle = '#000'
  c.lineWidth = 4
  c.lineCap = c.lineJoin = 'round'
  for (const [first, ...rest] of strokes) {
    c.beginPath()
    c.moveTo(...first)
    for (const p of rest.length ? rest : [first]) c.lineTo(...p)
    c.stroke()
  }
}

function Pad({ name, onDone, onClose }: { name: string; onDone: (s: NewSignature) => void; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const strokes = useRef<Point[][]>([])
  const drawing = useRef(false)
  const [signed, setSigned] = useState(false)
  const [error, setError] = useState('')
  const [date] = useState(() => localToday())

  useEffect(() => {
    dialog.current?.showModal()
    draw(canvas.current!, [], date)
  }, [])

  function point(e: PointerEvent): Point {
    const box = canvas.current!.getBoundingClientRect()
    return [((e.clientX - box.left) / box.width) * WIDTH, ((e.clientY - box.top) / box.height) * HEIGHT]
  }
  function start(e: PointerEvent) {
    e.preventDefault()
    canvas.current!.setPointerCapture(e.pointerId)
    drawing.current = true
    strokes.current.push([point(e)])
  }
  function move(e: PointerEvent) {
    if (!drawing.current) return
    strokes.current.at(-1)!.push(point(e))
    draw(canvas.current!, strokes.current, date)
    setSigned(true)
  }
  function clear() {
    strokes.current = []
    draw(canvas.current!, [], date)
    setSigned(false)
  }
  async function confirm() {
    try {
      const { data } = canvas.current!.getContext('2d')!.getImageData(0, 0, WIDTH, HEIGHT)
      const gray = new Uint8Array(WIDTH * HEIGHT)
      for (let i = 0; i < gray.length; i++) gray[i] = data[i * 4]
      onDone({ png: await grayPng(gray, WIDTH, HEIGHT), signedAt: new Date().toISOString() })
    } catch {
      setError('The signature could not be saved on this device.')
    }
  }
  return (
    <dialog ref={dialog} className="sheet" aria-labelledby="sign-title" onClose={onClose}>
      <div>
        <h2 id="sign-title">{name ? `Signature of ${name}` : 'Signature'}</h2>
        <p className="hint">{showDate(date)}. Once confirmed, the signature cannot be changed, only deleted.</p>
        <canvas ref={canvas} className="pad" width={WIDTH} height={HEIGHT} aria-label="Sign here"
          onPointerDown={start} onPointerMove={move}
          onPointerUp={() => { drawing.current = false }} onPointerCancel={() => { drawing.current = false }} />
        {error && <p className="errors" role="alert">{error}</p>}
        <button type="button" className="primary wide" disabled={!signed} onClick={confirm}>Confirm signature</button>
        <button type="button" className="wide" disabled={!signed} onClick={clear}>Clear</button>
        <button type="button" className="wide" onClick={onClose}>Cancel</button>
      </div>
    </dialog>
  )
}

/** Unterschrift eines Eintrags: ansehen, neu setzen oder löschen, aber nicht ändern. */
export function SignatureField({ title, name, signature, isNew, onSign, onDelete }: {
  title: string
  name: string
  signature?: NewSignature
  isNew: boolean // noch nicht mit dem Eintrag gespeichert
  onSign: (s: NewSignature) => void
  onDelete: () => void
}) {
  const [open, setOpen] = useState(false)
  return (
    <section className="card" key="signature">
      <h2>{title}</h2>
      {signature ? <>
        <div className="signature" onContextMenu={e => e.preventDefault()}>
          <img src={`data:image/png;base64,${signature.png}`} alt={`Signature${name && ` of ${name}`}`} draggable={false} />
        </div>
        {signature.signedAt && <p className="hint">Signed on {showDate(localToday(new Date(signature.signedAt)))}{isNew && '. Save the entry to keep it'}.</p>}
        <button type="button" className="danger wide" onClick={() => { if (confirm('Delete this signature? It cannot be restored.')) onDelete() }}>Delete signature</button>
      </> : <button type="button" className="wide" onClick={() => setOpen(true)}>Add signature</button>}
      {open && <Pad name={name} onClose={() => setOpen(false)} onDone={s => { setOpen(false); onSign(s) }} />}
    </section>
  )
}
