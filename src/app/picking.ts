import type { Projector } from '../render/view.ts'
import { isWalkable } from '../sim/economy/rules.ts'
import type { BuildingLook } from '../render/buildings/building-view.ts'
import type { Nodes } from '../sim/economy/nodes.ts'
import { RESOURCES } from '../sim/map/types.ts'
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

/** Algo que hay bajo el cursor. */
export interface Hit {
  id: number
  /** Píxeles que falta para acertar de lleno. */
  gap: number
  /** Distancia a la cámara. */
  depth: number
}

/** Píxeles de cortesía: de lejos las cosas son muy pequeñas. */
const SLACK = 5
/** Silueta de cada recurso, en casillas: alto y medio ancho. */
const NODE_SHAPE = { comida: [0.95, 0.5], madera: [2.1, 0.5], oro: [0.95, 0.6], piedra: [0.95, 0.65] } as const
/** Los tejados terminan en punta: por arriba el edificio no llena su caja. */
const ROOF = 0.86

/** Primero, acertar de lleno; entre lo acertado, lo de delante. */
export const nearest = (a: Hit | null, b: Hit | null): Hit | null => (!a || (b && b.gap * 1000 + b.depth < a.gap * 1000 + a.depth) ? b : a)

/** Silueta aproximada de algo de pie: del suelo a lo más alto, con su ancho. */
function outline(project: Projector, x: number, y: number, z: number, tall: number, half: number) {
  const foot = { x: 0, y: 0, depth: 0 }
  const head = { x: 0, y: 0, depth: 0 }
  const side = { x: 0, y: 0, depth: 0 }
  if (!project(x, y, z, foot) || !project(x, y + tall, z, head) || !project(x + half, y, z, side)) return null
  return { foot, head, half: Math.abs(side.x - foot.x) }
}

const unitOutline = (units: Units, shown: Shown, project: Projector, id: number) => {
  const { type, radius } = units.data.Unit
  return outline(project, shown.x[id]!, shown.y[id]!, shown.z[id]!, UNIT_STATS[type[id]!]!.alto, radius[id]!)
}

function reach(shape: ReturnType<typeof outline>, id: number, x: number, y: number): Hit | null {
  if (!shape) return null
  const { foot, head, half } = shape
  const dx = Math.max(0, Math.abs(x - foot.x) - half)
  const dy = Math.max(0, head.y - y, y - foot.y - half * 0.5)
  const gap = Math.sqrt(dx * dx + dy * dy)
  return gap > SLACK ? null : { id, gap, depth: foot.depth }
}

/** La unidad que hay bajo el cursor; si hay varias, la que esté más cerca de la cámara. */
export function hitUnit(units: Units, shown: Shown, project: Projector, x: number, y: number, accept: (id: number) => boolean = () => true): Hit | null {
  let best: Hit | null = null
  for (const id of units.all) if (accept(id)) best = nearest(best, reach(unitOutline(units, shown, project, id), id, x, y))
  return best
}

export const unitAt = (...args: Parameters<typeof hitUnit>): number | null => hitUnit(...args)?.id ?? null

/** Las que tocan un recuadro de la pantalla. */
export function unitsIn(units: Units, shown: Shown, project: Projector, rect: Rect, accept: (id: number) => boolean = () => true): number[] {
  return units.all.filter((id) => {
    if (!accept(id)) return false
    const shape = unitOutline(units, shown, project, id)
    if (!shape) return false
    // Basta con pillar el tronco; pedir la silueta entera haría fallar recuadros ajustados.
    const { foot, head, half } = shape
    const low = foot.y + (head.y - foot.y) * 0.15
    const high = foot.y + (head.y - foot.y) * 0.75
    return foot.x + half * 0.6 >= rect.left && foot.x - half * 0.6 <= rect.right && low >= rect.top && high <= rect.bottom
  })
}

/** El árbol, la mata o la mina que hay bajo el cursor. `ground` es el punto del terreno que se ve ahí: lo que lo tapa está algo más al sur. */
export function hitNode(nodes: Nodes, size: number, heightAt: (x: number, z: number) => number, project: Projector, x: number, y: number, ground: { x: number; z: number }): Hit | null {
  let best: Hit | null = null
  const cx = Math.floor(ground.x)
  const cy = Math.floor(ground.z)
  for (let ty = Math.max(0, cy - 1); ty <= Math.min(size - 1, cy + 4); ty++) {
    for (let tx = Math.max(0, cx - 2); tx <= Math.min(size - 1, cx + 2); tx++) {
      const node = nodes.find(ty * size + tx)
      if (node < 0) continue
      const [tall, half] = NODE_SHAPE[RESOURCES[nodes.kind[node]!]!]
      best = nearest(best, reach(outline(project, tx + 0.5, heightAt(tx + 0.5, ty + 0.5), ty + 0.5, tall, half), node, x, y))
    }
  }
  return best
}

interface Point {
  x: number
  y: number
  depth: number
}

/** ¿Cae el punto dentro de un cuadrilátero convexo? Da igual en qué sentido estén las esquinas. */
function insideQuad(x: number, y: number, corners: readonly Point[]): boolean {
  let sign = 0
  for (let k = 0; k < 4; k++) {
    const a = corners[k]!
    const b = corners[(k + 1) % 4]!
    const side = Math.sign((b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x))
    if (side === 0) continue
    if (sign && side !== sign) return false
    sign = side
  }
  return true
}

/** A qué altura se apoya un edificio y, si está terminado, lo que mide. */
export interface Heights {
  floorOf(building: BuildingLook): number
  tallOf(building: BuildingLook): number
}

/** El edificio que hay bajo el cursor, tomándolo por una caja. */
export function hitBuilding(buildings: Iterable<BuildingLook>, { floorOf, tallOf }: Heights, project: Projector, x: number, y: number): Hit | null {
  let best: Hit | null = null
  for (const building of buildings) {
    const { id, type, side, done } = building
    const low = floorOf(building)
    const high = low + (isWalkable(type) ? 0.35 : done ? tallOf(building) * ROOF : 0.9)
    const corner = (dx: number, dz: number, at: number): Point | null => {
      const point = { x: 0, y: 0, depth: 0 }
      return project(building.x + dx, at, building.y + dz, point) ? point : null
    }
    const round = [[0, 0], [side, 0], [side, side], [0, side]] as const
    const bottom = round.map(([dx, dz]) => corner(dx, dz, low))
    const top = round.map(([dx, dz]) => corner(dx, dz, high))
    if ([...bottom, ...top].includes(null)) continue
    const [b, t] = [bottom as Point[], top as Point[]]
    const faces = [t, ...round.map((_, k) => [b[k]!, b[(k + 1) % 4]!, t[(k + 1) % 4]!, t[k]!])]
    if (!faces.some((face) => insideQuad(x, y, face))) continue
    best = nearest(best, { id, gap: 0, depth: b.reduce((sum, { depth }) => sum + depth, 0) / 4 })
  }
  return best
}
