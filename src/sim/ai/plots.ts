import { centerOf, type Building } from '../economy/buildings.ts'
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

/**
 * Los sitios de los cultivos que casan justo con un edificio y le dan la vuelta sin dejar huecos:
 * dos por lado en un centro urbano y uno en un molino, y luego las esquinas. Si no casan, ninguno.
 */
export function plotsAround({ x, y, side }: Pick<Building, 'x' | 'y' | 'side'>): Point[] {
  const { lado: step } = BUILDINGS.cultivo
  if (side % step) return []
  const sides: Point[] = []
  const corners: Point[] = []
  for (let dy = -step; dy <= side; dy += step) {
    for (let dx = -step; dx <= side; dx += step) {
      const out = Number(dx < 0 || dx === side) + Number(dy < 0 || dy === side)
      if (out) (out > 1 ? corners : sides).push({ x: x + dx, y: y + dy })
    }
  }
  return [...sides, ...corners]
}

/** ¿Estorbaría a los cultivos que van alrededor de un centro urbano? Uno de ellos, puesto en su sitio, no. */
function crowds({ x: hx, y: hy, side: hs }: Building, type: BuildingType, x: number, y: number): boolean {
  const { lado: side } = BUILDINGS[type]
  const { lado: step } = BUILDINGS.cultivo
  if (Math.max(hx - x - side, x - hx - hs, hy - y - side, y - hy - hs) >= step) return false
  return !isWalkable(type) || (hs % step === 0 && ((x - hx) % step !== 0 || (y - hy) % step !== 0))
}

/** Los centros urbanos de un bando. */
const seatsOf = ({ economy }: Board, player: number) => [...economy.buildings.all].filter((one) => one.player === player && one.type === 'centro')

/** Dónde preparar un cultivo más junto a un molino o un centro: donde casa con él, y si ya no queda, donde quepa. */
export function findField(board: Board, player: number, home: Building): Point | null {
  const seats = seatsOf(board, player)
  const fits = ({ x, y }: Point) => !seats.some((seat) => crowds(seat, 'cultivo', x, y)) && board.economy.site(player, 'cultivo', x, y).problem === null
  return plotsAround(home).find(fits) ?? findPlot(board, player, 'cultivo', centerOf(home), { from: 2.5, to: 8 })
}

/** El sitio más cercano a un punto en el que cabe un edificio, o `null`. */
export function findPlot(board: Board, player: number, type: BuildingType, { x, y }: Point, { from, to, lane = 0, clear = 0, open = 0 }: Wish): Point | null {
  const { map, economy, ground } = board
  const { lado: side } = BUILDINGS[type]
  const ox = Math.round(x - side / 2)
  const oy = Math.round(y - side / 2)
  const step = lane ? side + lane : 1
  const { size } = map
  const seats = seatsOf(board, player)
  let tries = 0
  for (const spot of SPIRAL) {
    if (spot.far < from) continue
    if (spot.far > to || tries > PATIENCE) return null
    const tx = ox + spot.x
    const ty = oy + spot.y
    if (tx < 1 || ty < 1 || tx + side >= size || ty + side >= size) continue
    // En cuadrícula quedan calles rectas.
    if (step > 1 && (tx % step || ty % step)) continue
    if (seats.some((seat) => crowds(seat, type, tx, ty))) continue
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
