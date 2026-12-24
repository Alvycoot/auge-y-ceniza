import type { Projector } from '../render/view.ts'
import { UNIT_STATS, type Units } from '../sim/units.ts'

/** Dónde se dibuja cada unidad: no es donde dice la simulación, que va a saltos. */
export interface Shown {
  x: ArrayLike<number>
  y: ArrayLike<number>
  z: ArrayLike<number>
}

export interface Rect {
  left: number
  top: number
  right: number
  bottom: number
}

/** Píxeles de cortesía: de lejos las unidades son muy pequeñas. */
const SLACK = 5

/** Silueta aproximada en pantalla: del suelo a la cabeza, con el ancho del cuerpo. */
function outline(units: Units, shown: Shown, project: Projector, id: number) {
  const { type, radius } = units.data.Unit
  const x = shown.x[id]!
  const y = shown.y[id]!
  const z = shown.z[id]!
  const foot = { x: 0, y: 0, depth: 0 }
  const head = { x: 0, y: 0, depth: 0 }
  const side = { x: 0, y: 0, depth: 0 }
  if (!project(x, y, z, foot) || !project(x, y + UNIT_STATS[type[id]!]!.alto, z, head) || !project(x + radius[id]!, y, z, side)) return null
  return { foot, head, half: Math.abs(side.x - foot.x) }
}

/** La unidad que hay bajo el cursor; si hay varias, la que esté más cerca de la cámara. */
export function unitAt(units: Units, shown: Shown, project: Projector, x: number, y: number, accept: (id: number) => boolean = () => true): number | null {
  let best: number | null = null
  let bestScore = Infinity
  for (const id of units.all) {
    if (!accept(id)) continue
    const shape = outline(units, shown, project, id)
    if (!shape) continue
    const { foot, head, half } = shape
    const dx = Math.max(0, Math.abs(x - foot.x) - half)
    const dy = Math.max(0, head.y - y, y - foot.y - half * 0.5)
    const gap = Math.sqrt(dx * dx + dy * dy)
    if (gap > SLACK) continue
    // Primero, acertar de lleno; entre las acertadas, la de delante.
    const score = gap * 1000 + foot.depth
    if (score < bestScore) {
      bestScore = score
      best = id
    }
  }
  return best
}

/** Las que tocan un recuadro de la pantalla. */
export function unitsIn(units: Units, shown: Shown, project: Projector, rect: Rect, accept: (id: number) => boolean = () => true): number[] {
  return units.all.filter((id) => {
    if (!accept(id)) return false
    const shape = outline(units, shown, project, id)
    if (!shape) return false
    // Basta con pillar el tronco; pedir la silueta entera haría fallar recuadros ajustados.
    const { foot, head, half } = shape
    const low = foot.y + (head.y - foot.y) * 0.15
    const high = foot.y + (head.y - foot.y) * 0.75
    return foot.x + half * 0.6 >= rect.left && foot.x - half * 0.6 <= rect.right && low >= rect.top && high <= rect.bottom
  })
}
