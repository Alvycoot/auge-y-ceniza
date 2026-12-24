import { walkDistance } from '../grid.ts'
import type { Ground } from '../ground.ts'
import { STEP_X, STEP_Y } from '../paths/finder.ts'

/** Casillas alrededor de un recurso en las que se mira por dónde se anda. */
const REACH = 18
const WIDTH = 2 * REACH + 1
/** Dos que están a menos de esto llegan por el mismo lado. */
const TOGETHER = 8

/**
 * Los lados de un recurso. Un árbol puede formar parte de un muro: por detrás también hay sitio
 * para talarlo, pero para llegar habría que cruzar medio mapa. Dos casillas están en el mismo
 * lado si se va de una a otra sin alejarse del recurso.
 */
export class Sides {
  private readonly ground: Ground
  private readonly x: number
  private readonly y: number
  /** El lado de cada casilla de alrededor, empezando por el 1. */
  private readonly labels = new Uint16Array(WIDTH * WIDTH)
  /** Los lados que tocan el recurso. */
  private readonly touching: number[] = []
  /** Lo último que se ha medido: desde dónde, y a cuánto queda cada casilla andando. */
  private walked: { x: number; y: number; far: Int32Array } | null = null

  constructor(ground: Ground, x: number, y: number) {
    this.ground = ground
    this.x = Math.floor(x)
    this.y = Math.floor(y)
    let sides = 0
    for (const cell of this.around()) {
      if (!this.labels[cell]) this.flood(cell, ++sides)
      if (!this.touching.includes(this.labels[cell]!)) this.touching.push(this.labels[cell]!)
    }
  }

  /** Casillas libres que tocan el recurso, contadas dentro de lo que se mira. */
  private around(): number[] {
    const { x, y, ground } = this
    const middle = REACH * WIDTH + REACH
    return Array.from(STEP_X, (dx, k) => ({ dx, dy: STEP_Y[k]! })).flatMap(({ dx, dy }) => (ground.isFree(x + dx, y + dy) ? [middle + dy * WIDTH + dx] : []))
  }

  private flood(from: number, side: number): void {
    const { labels, ground } = this
    const left = this.x - REACH
    const top = this.y - REACH
    const open = [from]
    labels[from] = side
    const visit = (cell: number) => {
      if (labels[cell] || !ground.isFree(left + (cell % WIDTH), top + Math.floor(cell / WIDTH))) return
      labels[cell] = side
      open.push(cell)
    }
    for (let cell = open.pop(); cell !== undefined; cell = open.pop()) {
      const column = cell % WIDTH
      if (column > 0) visit(cell - 1)
      if (column < WIDTH - 1) visit(cell + 1)
      if (cell >= WIDTH) visit(cell - WIDTH)
      if (cell < WIDTH * (WIDTH - 1)) visit(cell + WIDTH)
    }
  }

  private sideAt(x: number, y: number): number {
    const column = Math.floor(x) - this.x + REACH
    const row = Math.floor(y) - this.y + REACH
    return column < 0 || row < 0 || column >= WIDTH || row >= WIDTH ? 0 : this.labels[row * WIDTH + column]!
  }

  /** El lado al que llega antes quien está en un punto, o 0 si no hay ninguno. */
  from(x: number, y: number): number {
    const { touching, ground } = this
    if (touching.length < 2) return touching[0] ?? 0
    const own = this.sideAt(x, y)
    if (touching.includes(own)) return own
    const { walked } = this
    const isKnown = walked && Math.abs(walked.x - x) < TOGETHER && Math.abs(walked.y - y) < TOGETHER
    const far = isKnown ? walked.far : walkDistance(ground.grid.blocked, ground.size, [ground.cellAt(x, y)])
    if (!isKnown) this.walked = { x, y, far }
    let best = 0
    let least = Infinity
    for (let k = 0; k < STEP_X.length; k++) {
      const [tx, ty] = [this.x + STEP_X[k]!, this.y + STEP_Y[k]!]
      const side = this.sideAt(tx, ty)
      if (!side || far[ground.cellAt(tx, ty)]! >= least) continue
      best = side
      least = far[ground.cellAt(tx, ty)]!
    }
    return best
  }

  /** ¿Queda una casilla en ese lado? */
  has(cell: number, side: number): boolean {
    const { size } = this.ground
    return side === 0 || this.sideAt(cell % size, Math.floor(cell / size)) === side
  }
}
