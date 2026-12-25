import type { Marks, Tone } from './marks.ts'

/** Una parada de una lista de órdenes. */
export interface Stop {
  /** Qué número hace en la lista. */
  readonly turn: number
  /** Dónde está lo que hay que hacer. */
  readonly x: number
  readonly z: number
  /** Lo que ocupa: 0 si es un punto del suelo. Con `side` es un edificio, y es lo que mide de lado. */
  readonly radius: number
  readonly side: number
  /** Cuánto más cerca de la cámara va su número: nada en un punto; si hay algo, lo justo para no taparlo. */
  readonly front: number
  /** Discos que se corre a la derecha, para no tapar el de otra parada en el mismo sitio. */
  readonly shift: number
  /** El rival al que se va a atacar, si se ve: la señal va con él. Si no, -1. */
  readonly unit: number
  /** ¿Se va a pelear? */
  readonly foe: boolean
}

interface Spot {
  readonly x: number
  readonly z: number
}

/** Lo que harán unas unidades con órdenes en fila. */
export interface Route {
  /** Los grupos que están de camino, y adónde va cada uno. */
  readonly starts: readonly { readonly ids: readonly number[]; readonly to: Stop }[]
  readonly legs: readonly { readonly from: Stop; readonly to: Stop }[]
  readonly stops: readonly Stop[]
  /** Los puntos por los que piensa pasar cada una de las que exploran por su cuenta. */
  readonly ways: readonly { readonly unit: number; readonly points: readonly Spot[] }[]
  /** Cuántas órdenes son, también las que no van a un sitio. */
  readonly count: number
}

const PATH: Tone = [1, 0.86, 0.52, 0.95]
const WAR: Tone = [1, 0.2, 0.1, 0.95]
/** Radio del disco de cada número, en casillas, y lo que crece por cada casilla que se aleja la cámara: de lejos también se lee. */
const DISC = 0.46
const GROWS = 0.0165
/** Lo que se separa un número de lo que tiene detrás. */
export const FRONT = 0.7
/** Cuentas que marcan el camino: su radio, que también crece de lejos; los radios que se separan, y lo deprisa que avanzan, en casillas. */
const BEAD = 0.17
const BEAD_GROWS = 0.0042
const GAP = 4.6
const PACE = 1.5
/** Cuentas que se ponen como mucho. Si el camino es más largo, van más separadas. */
const MOST = 1000

/** Dibuja en el suelo el camino de unas órdenes en fila, o de quien explora. `shown` dice dónde se ve cada unidad y `far`, lo lejos que está la cámara. */
export function drawRoute(marks: Marks, { starts, legs, stops, ways }: Route, shown: { x: ArrayLike<number>; z: ArrayLike<number> }, seconds: number, far: number): void {
  if (stops.length + ways.length === 0) return
  const disc = Math.max(DISC, far * GROWS)
  const bead = Math.max(BEAD, far * BEAD_GROWS)
  const labelOf = ({ unit, x, z, front, shift }: Stop): Spot => ({ x: (unit < 0 ? x : shown.x[unit]!) + shift * disc * 2.1, z: (unit < 0 ? z : shown.z[unit]!) + front })
  const lines = legs.map(({ from, to }) => ({ points: [labelOf(from), labelOf(to)], foe: to.foe }))
  for (const { ids, to } of starts) {
    const from = { x: 0, z: 0 }
    for (const id of ids) {
      from.x += shown.x[id]! / ids.length
      from.z += shown.z[id]! / ids.length
    }
    lines.push({ points: [from, labelOf(to)], foe: to.foe })
  }
  for (const { unit, points } of ways) lines.push({ points: [{ x: shown.x[unit]!, z: shown.z[unit]! }, ...points], foe: false })

  const total = lines.reduce((sum, { points }) => sum + lengthOf(points), 0)
  const gap = Math.max(GAP * bead, total / MOST)
  const tone: [number, number, number, number] = [0, 0, 0, 0]
  for (const { points, foe } of lines) {
    const long = lengthOf(points)
    const [r, g, b, strong] = foe ? WAR : PATH
    let at = (seconds * PACE) % gap
    /** Lo andado hasta el principio de cada tramo. */
    let before = 0
    for (const [k, to] of points.entries()) {
      if (k === 0) continue
      const from = points[k - 1]!
      const length = Math.hypot(to.x - from.x, to.z - from.z)
      for (; at < before + length; at += gap) {
        // Aparecen y se apagan junto a los discos, sin tocarlos.
        const shine = Math.min(1, (Math.min(at, long - at) - disc) * 1.5)
        if (shine <= 0) continue
        tone[0] = r
        tone[1] = g
        tone[2] = b
        tone[3] = strong * shine
        const part = (at - before) / length
        marks.bead(from.x + (to.x - from.x) * part, from.z + (to.z - from.z) * part, bead, tone)
      }
      before += length
    }
  }

  // La próxima se pinta la última: si se tapan, es la que hace falta ver.
  for (const stop of [...stops].sort((a, b) => b.turn - a.turn)) {
    const { x, z, radius, side, unit, foe, turn } = stop
    const color = foe ? WAR : PATH
    if (side > 0) marks.frame(x - side / 2, z - side / 2, side, color)
    else if (unit >= 0) marks.ring(shown.x[unit]!, shown.z[unit]!, radius, color, true)
    else if (radius > 0) marks.ring(x, z, radius, color, true)
    const label = labelOf(stop)
    marks.number(label.x, label.z, disc, turn, color)
  }
}

const lengthOf = (points: readonly Spot[]): number => points.reduce((sum, { x, z }, k) => (k > 0 ? sum + Math.hypot(x - points[k - 1]!.x, z - points[k - 1]!.z) : 0), 0)
