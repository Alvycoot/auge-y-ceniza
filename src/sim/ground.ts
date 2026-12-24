import type { GameMap } from './map/types.ts'
import type { PathSource } from './paths/service.ts'
import { applyChange, createWalkGrid, labelRegions, nearestInRegion, type WalkGrid } from './paths/walk-grid.ts'

const AROUND_X = [1, -1, 0, 0] as const
const AROUND_Y = [0, 0, 1, -1] as const

/**
 * El suelo que se pisa: qué casillas están libres y a cuáles se llega andando desde
 * cada una. Cambia al construir y al agotarse un recurso.
 */
export class Ground {
  readonly size: number
  readonly grid: WalkGrid
  readonly paths: PathSource
  private regions: Uint16Array
  /** Las zonas se recalculan enteras solo cuando hace falta mirarlas. */
  private stale = false

  /** `paths` recibe la rejilla ya preparada, porque quizá tenga que mandarla a otro hilo. */
  constructor(map: GameMap, paths: (grid: WalkGrid) => PathSource) {
    this.size = map.size
    this.grid = createWalkGrid(map)
    this.paths = paths(this.grid)
    this.regions = labelRegions(this.grid)
  }

  private get region(): Uint16Array {
    if (this.stale) this.regions = labelRegions(this.grid)
    this.stale = false
    return this.regions
  }

  /** Cierra casillas con `OBSTACLE` o `BUILT`, o las abre con 0. */
  change(cells: readonly number[], blocked: number): void {
    const change = { cells, blocked }
    applyChange(this.grid, change)
    this.paths.change(change)
    // Al talar un árbol suelto basta con sumar la casilla a la zona que la rodea.
    if (this.stale || blocked || cells.length > 1) this.stale = true
    else this.join(cells[0]!)
  }

  private join(cell: number): void {
    const { size, regions } = this
    const x = cell % size
    const y = (cell - x) / size
    let found = 0
    for (let k = 0; k < 4; k++) {
      const nx = x + AROUND_X[k]!
      const ny = y + AROUND_Y[k]!
      const near = nx < 0 || ny < 0 || nx >= size || ny >= size ? 0 : regions[ny * size + nx]!
      if (near && found && near !== found) this.stale = true
      found ||= near
    }
    if (found) regions[cell] = found
    else this.stale = true
  }

  inside(x: number, y: number): boolean {
    return x >= 0 && y >= 0 && x < this.size && y < this.size
  }

  cellAt(x: number, y: number): number {
    return Math.floor(y) * this.size + Math.floor(x)
  }

  isFree(x: number, y: number): boolean {
    return this.inside(x, y) && !this.grid.blocked[this.cellAt(x, y)]
  }

  /** Zona de una casilla, o 0 si no se puede pisar. */
  regionOf(cell: number): number {
    return this.region[cell]!
  }

  /** Zona de un punto. Encima de un obstáculo vale la zona libre más cercana. */
  regionAt(x: number, y: number): number {
    const { size, region } = this
    const here = region[this.cellAt(x, y)]
    if (here) return here
    for (let reach = 1; reach < size; reach++) {
      for (let ty = Math.max(0, Math.floor(y) - reach); ty <= Math.min(size - 1, y + reach); ty++) {
        for (let tx = Math.max(0, Math.floor(x) - reach); tx <= Math.min(size - 1, x + reach); tx++) {
          const near = region[ty * size + tx]!
          if (near) return near
        }
      }
    }
    return 0
  }

  /** Casilla de una zona más cercana a un punto, o -1. */
  nearest(x: number, y: number, region: number, reach?: number): number {
    return nearestInRegion(this.region, this.size, region, x, y, reach)
  }
}
