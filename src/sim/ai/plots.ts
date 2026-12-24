import { BUILDINGS, isWalkable, type BuildingType } from '../economy/rules.ts'
import type { Board, Point } from './camp.ts'

const WIDEST = 26
/** Casillas alrededor de un punto, de la más cercana a la más lejana. */
export const SPIRAL = Array.from({ length: (2 * WIDEST + 1) * (2 * WIDEST + 1) }, (_, k) => {
  const x = (k % (2 * WIDEST + 1)) - WIDEST
  const y = Math.floor(k / (2 * WIDEST + 1)) - WIDEST
  return { x, y, far: Math.sqrt(x * x + y * y) }
})
  .filter(({ far }) => far <= WIDEST)
  .sort((a, b) => a.far - b.far || a.y - b.y || a.x - b.x)

/** Comprobar si un solar cierra el paso es caro: tras tantos intentos fallidos, se deja para otro momento. */
const PATIENCE = 6

interface Wish {
  /** Distancia al punto, de centro a centro. */
  from: number
  to: number
  /** Casillas libres entre edificios, para que se pueda pasar. Con 0, donde quepa. */
  lane?: number
  /** Casillas que lo separan de árboles y minas: hay que dejar sitio a quien los trabaja. */
  clear?: number
  /** Parte de los alrededores que tiene que estar libre, de 0 a 1: para poner cultivos después. */
  open?: number
}

/** Casillas alrededor de un molino que ocuparán sus cultivos. */
const FIELD = 5

/** El sitio más cercano a un punto en el que cabe un edificio, o `null`. */
export function findPlot({ map, economy, ground }: Board, player: number, type: BuildingType, { x, y }: Point, { from, to, lane = 0, clear = 0, open = 0 }: Wish): Point | null {
  const { lado: side } = BUILDINGS[type]
  const ox = Math.round(x - side / 2)
  const oy = Math.round(y - side / 2)
  const step = lane ? side + lane : 1
  const { size } = map
  let tries = 0
  for (const spot of SPIRAL) {
    if (spot.far < from) continue
    if (spot.far > to || tries > PATIENCE) return null
    const tx = ox + spot.x
    const ty = oy + spot.y
    if (tx < 1 || ty < 1 || tx + side >= size || ty + side >= size) continue
    // En cuadrícula quedan calles rectas.
    if (step > 1 && (tx % step || ty % step)) continue
    // Las esquinas y el centro, para descartar deprisa.
    const { blocked } = ground.grid
    if (blocked[ty * size + tx] || blocked[(ty + side - 1) * size + tx + side - 1] || blocked[(ty + (side >> 1)) * size + tx + (side >> 1)]) continue
    if (clear && hasNodes(economy.nodes, size, tx, ty, side, clear)) continue
    if (open && openness(economy.buildings, blocked, size, tx, ty, side) < open) continue
    const { problem } = economy.site(player, type, tx, ty)
    if (problem === null) return { x: tx, y: ty }
    if (problem === 'paso' && !isWalkable(type)) tries++
  }
  return null
}

/** Parte de las casillas de alrededor en las que no hay nada. */
function openness(buildings: Board['economy']['buildings'], blocked: Uint8Array, size: number, x: number, y: number, side: number): number {
  let free = 0
  for (let ty = Math.max(0, y - FIELD); ty < Math.min(size, y + side + FIELD); ty++) {
    for (let tx = Math.max(0, x - FIELD); tx < Math.min(size, x + side + FIELD); tx++) if (!blocked[ty * size + tx] && !buildings.at(ty * size + tx)) free++
  }
  return free / ((side + 2 * FIELD) * (side + 2 * FIELD))
}

function hasNodes(nodes: Board['economy']['nodes'], size: number, x: number, y: number, side: number, clear: number): boolean {
  for (let ty = Math.max(0, y - clear); ty < Math.min(size, y + side + clear); ty++) {
    for (let tx = Math.max(0, x - clear); tx < Math.min(size, x + side + clear); tx++) if (nodes.find(ty * size + tx) >= 0) return true
  }
  return false
}
