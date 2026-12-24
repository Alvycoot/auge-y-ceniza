import type { Ground } from '../ground.ts'
import { Suelo, type GameMap } from '../map/types.ts'
import type { Buildings } from './buildings.ts'
import { BUILDINGS, isWalkable, type BuildingType } from './rules.ts'

/**
 * Por qué no se puede construir en un sitio: se sale del mapa, no se ha explorado, hay algo,
 * queda pegado a otro edificio, el suelo está muy inclinado o cerraría el paso.
 */
export type SiteProblem = 'fuera' | 'oculto' | 'ocupado' | 'pegado' | 'inclinado' | 'paso'
/** `taken` son las casillas que estorban, y `pockets`, los huecos sin salida que dejaría y que se cierran con él. */
export type Site = { problem: 'ocupado'; taken: number[] } | { problem: Exclude<SiteProblem, 'ocupado'> } | { problem: null; pockets: number[] }

/** Desnivel máximo entre dos esquinas del solar. */
const STEEP = 1.15
/** Un hueco que se queda sin salida solo se admite si es así de pequeño, en casillas. */
const POCKET = 8
/** Casillas que se miran para saber si hay otro camino cerca. */
const SEARCH = 2500

/** Mira si cabe un edificio con la esquina noroeste en una casilla. */
export function checkSite(map: GameMap, ground: Ground, buildings: Buildings, type: BuildingType, x: number, y: number): Site {
  const { size } = map
  const side = BUILDINGS[type].lado
  if (x < 1 || y < 1 || x + side >= size || y + side >= size) return { problem: 'fuera' }
  const place = { x, y, side, pockets: [] }
  const taken = buildings.cells(place).filter((cell) => ground.grid.blocked[cell] || map.ground[cell] === Suelo.Vado || buildings.at(cell))
  if (taken.length > 0) return { problem: 'ocupado', taken }
  const solid = !isWalkable(type)
  if (solid && buildings.ring(place).some((cell) => touches(buildings, cell))) return { problem: 'pegado' }

  let low = Infinity
  let high = -Infinity
  for (let ty = y; ty <= y + side; ty++) {
    for (let tx = x; tx <= x + side; tx++) {
      const height = map.heights[ty * (size + 1) + tx]!
      low = Math.min(low, height)
      high = Math.max(high, height)
    }
  }
  if (high - low > STEEP) return { problem: 'inclinado' }
  const pockets = solid ? sealedOff(ground, buildings, x, y, side) : []
  return pockets ? { problem: null, pockets } : { problem: 'paso' }
}

/** ¿Es de las paredes de otro edificio? Los huecos que cierra no cuentan. */
function touches(buildings: Buildings, cell: number): boolean {
  const other = buildings.at(cell)
  return other !== undefined && !isWalkable(other.type) && !other.pockets.includes(cell)
}

/**
 * Huecos que se quedarían sin salida al construir ahí, o `null` si lo que se cierra es un
 * paso de verdad. Desde cada trozo libre del contorno se explora hacia fuera, todos a la
 * vez, hasta que se encuentran unos con otros.
 */
function sealedOff(ground: Ground, buildings: Buildings, x: number, y: number, side: number): number[] | null {
  const { size, grid } = ground
  const ring = buildings.ring({ x, y, side })
  const free = (cell: number) => !grid.blocked[cell] && !buildings.walls(cell)
  const open = ring.map(free)
  if (!open.includes(true)) return null
  const starts = ring.filter((_, k) => open[k] && !open[(k || ring.length) - 1])
  if (starts.length < 2) return []

  const inside = (cell: number) => {
    const cx = cell % size
    const cy = (cell - cx) / size
    return cx >= x && cx < x + side && cy >= y && cy < y + side
  }
  const parent = starts.map((_, k) => k)
  const root = (k: number): number => (parent[k] === k ? k : root(parent[k]!))
  const waiting = starts.map(() => 1)
  const owner = new Map<number, number>(starts.map((cell, k) => [cell, k]))
  const queue = starts.slice()
  for (let head = 0; head < queue.length && head < SEARCH; head++) {
    const cell = queue[head]!
    const mine = owner.get(cell)!
    waiting[root(mine)]!--
    const cx = cell % size
    for (const [next, exists] of [[cell - 1, cx > 0], [cell + 1, cx < size - 1], [cell - size, cell >= size], [cell + size, cell < size * (size - 1)]] as const) {
      if (!exists || inside(next) || !free(next)) continue
      const met = owner.get(next)
      if (met === undefined) {
        owner.set(next, mine)
        waiting[root(mine)]!++
        queue.push(next)
      } else if (root(met) !== root(mine)) {
        waiting[root(mine)]! += waiting[root(met)]!
        parent[root(met)] = root(mine)
      }
    }
    // Queda uno solo por explorar: los demás o se han unido a él o se han acabado.
    if (starts.reduce((alive, _, k) => alive + (root(k) === k && waiting[k]! > 0 ? 1 : 0), 0) < 2) break
  }

  const groups = new Map<number, number[]>()
  for (const [cell, k] of owner) {
    const group = groups.get(root(k))
    if (group) group.push(cell)
    else groups.set(root(k), [cell])
  }
  // El trozo mayor es el campo abierto.
  const [, ...small] = [...groups].sort((a, b) => waiting[b[0]]! - waiting[a[0]]! || b[1].length - a[1].length)
  if (small.some(([k, cells]) => waiting[k]! > 0 || cells.length > POCKET)) return null
  return small.flatMap(([, cells]) => cells).sort((a, b) => a - b)
}
