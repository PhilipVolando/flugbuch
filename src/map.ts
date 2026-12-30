import { alongRoute, type Position } from './night'

export type Point = [x: number, y: number]

/** Mercator in Grad: x läuft von 0 bis 360, y von oben (Nord) nach unten. Die Pole sind abgeschnitten. */
export function project([lat, lon]: Position): Point {
  const phi = Math.max(-84, Math.min(84, lat)) * Math.PI / 180
  return [lon + 180, 180 - Math.log(Math.tan(Math.PI / 4 + phi / 2)) * 180 / Math.PI]
}

/** Großkreis als Linienzug. Über die Datumsgrenze läuft x durchgehend weiter, also auch unter 0 oder über 360. */
export function routeLine(from: Position, to: Position): Point[] {
  const steps = 48
  const line: Point[] = []
  for (let i = 0; i <= steps; i++) {
    const [x, y] = project(alongRoute(from, to, i / steps))
    const last = line.at(-1)?.[0] ?? x
    line.push([x + Math.round((last - x) / 360) * 360, y])
  }
  return line
}

export const toPath = (line: Point[]) => 'M' + line.map(([x, y]) => `${x.toFixed(2)} ${y.toFixed(2)}`).join('L')
