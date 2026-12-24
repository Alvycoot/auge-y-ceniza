import { UNREACHED } from '../grid.ts'
import { clearLine, NORMAL, type WalkGrid } from './walk-grid.ts'

/** Las ocho vecinas. La opuesta de la número `k` es `k ^ 1`. */
export const STEP_X = [1, -1, 0, 0, 1, -1, 1, -1] as const
export const STEP_Y = [0, 0, 1, -1, 1, -1, -1, 1] as const
/** En la meta, y donde no se llega. */
export const NO_STEP = 8

/** Mapa de flechas: desde cualquier casilla dice por dónde seguir para llegar a la meta. */
export interface FlowField {
  goal: number
  /** Coste hasta la meta, en décimas de casilla, o `UNREACHED`. */
  dist: Int32Array
  next: Uint8Array
}

export interface FoundPath {
  /** Casillas en las que hay que girar; la última es el final. */
  corners: Int32Array
  /** Con `false`, no se puede llegar y el final es lo más cerca posible. */
  complete: boolean
}

/** Paso en diagonal: 1,4 veces el recto, en enteros para que el resultado sea exacto en todas partes. */
const diagonal = (cost: number) => ((cost * 14) / 10) | 0

/**
 * Rodeo que compensa con tal de no pisar una casilla estrecha, según el ancho del paso, en
 * milésimas de casilla por cada unidad del grupo. Por un hueco de una casilla solo cabe una
 * cada vez: 500 unidades prefieren andar 60 casillas más; una sola ni se lo plantea.
 */
const JAM = [0, 120, 30, 12, 6, 3, 0]
/** Un grupo mayor que esto elige camino como si fuera de este tamaño. */
const MOST_CROWD = 500

/** Cola por cubos: ningún paso puede costar más que esto. */
const BUCKETS = 1024

/** Busca caminos sobre una rejilla. Sin azar ni reloj: la misma pregunta da siempre la misma respuesta. */
export class PathFinder {
  private readonly grid: WalkGrid
  private readonly cost: Int32Array
  private readonly from: Uint8Array
  /** Número de la última búsqueda que tocó cada casilla: evita borrar las listas cada vez. */
  private readonly touched: Uint32Array
  private readonly closed: Uint32Array
  private search = 0
  private readonly heap = new Heap()

  constructor(grid: WalkGrid) {
    this.grid = grid
    const area = grid.size * grid.size
    this.cost = new Int32Array(area)
    this.from = new Uint8Array(area)
    this.touched = new Uint32Array(area)
    this.closed = new Uint32Array(area)
  }

  /** Lo que cuesta pisar cada casilla a un grupo de `crowd` unidades. */
  private priceFor(crowd: number): Int32Array {
    const { cost, width } = this.grid
    const jam = JAM.map((each) => Math.floor((Math.min(crowd, MOST_CROWD) * each) / 100))
    return Int32Array.from(cost, (price, i) => price + jam[width[i]!]!)
  }

  /** Para grupos: una sola búsqueda sirve a todos, estén donde estén. */
  field(goal: number, crowd = 0): FlowField {
    const { size, blocked } = this.grid
    const price = this.priceFor(crowd)
    const dist = new Int32Array(size * size).fill(UNREACHED)
    const next = new Uint8Array(size * size).fill(NO_STEP)
    if (blocked[goal]) return { goal, dist, next }
    const buckets: number[][] = Array.from({ length: BUCKETS }, () => [])
    dist[goal] = 0
    buckets[0]!.push(goal)
    let pending = 1
    for (let d = 0; pending > 0; d++) {
      const bucket = buckets[d % BUCKETS]!
      for (let k = 0; k < bucket.length; k++) {
        const i = bucket[k]!
        pending--
        if (dist[i] !== d) continue
        const x = i % size
        const y = (i - x) / size
        for (let s = 0; s < 8; s++) {
          const j = neighbour(blocked, size, x, y, s)
          if (j < 0) continue
          const nd = d + (s < 4 ? price[j]! : diagonal(price[j]!))
          if (nd >= dist[j]!) continue
          dist[j] = nd
          next[j] = s ^ 1
          buckets[nd % BUCKETS]!.push(j)
          pending++
        }
      }
      bucket.length = 0
    }
    return { goal, dist, next }
  }

  /** Para una sola unidad: A*, que mira casi solo hacia la meta. */
  path(from: number, to: number, radius: number): FoundPath {
    const { size, blocked, cost: price } = this.grid
    const { cost, from: came, touched, closed, heap } = this
    const id = ++this.search
    const goalX = to % size
    const goalY = (to - goalX) / size
    const guess = (x: number, y: number) => {
      const dx = Math.abs(x - goalX)
      const dy = Math.abs(y - goalY)
      return NORMAL * Math.max(dx, dy) + 4 * Math.min(dx, dy)
    }

    heap.clear()
    cost[from] = 0
    came[from] = NO_STEP
    touched[from] = id
    const startX = from % size
    let nearest = from
    let nearestGuess = guess(startX, (from - startX) / size)
    heap.push(nearestGuess, from)
    while (heap.size > 0) {
      const i = heap.pop()
      if (closed[i] === id) continue
      closed[i] = id
      const x = i % size
      const y = (i - x) / size
      const left = guess(x, y)
      if (left < nearestGuess || (left === nearestGuess && cost[i]! < cost[nearest]!)) {
        nearest = i
        nearestGuess = left
      }
      if (i === to) break
      for (let s = 0; s < 8; s++) {
        const j = neighbour(blocked, size, x, y, s)
        if (j < 0 || closed[j] === id) continue
        const g = cost[i]! + (s < 4 ? price[j]! : diagonal(price[j]!))
        if (touched[j] === id && g >= cost[j]!) continue
        touched[j] = id
        cost[j] = g
        came[j] = s
        heap.push(g + guess(x + STEP_X[s]!, y + STEP_Y[s]!), j)
      }
    }

    const cells = [nearest]
    for (let i = nearest; came[i] !== NO_STEP; ) {
      i -= STEP_X[came[i]!]! + STEP_Y[came[i]!]! * size
      cells.push(i)
    }
    return { corners: this.straighten(cells.reverse(), radius), complete: nearest === to }
  }

  /** Quita los puntos intermedios que se pueden saltar en línea recta. */
  private straighten(cells: number[], radius: number): Int32Array {
    const { size } = this.grid
    const x = (k: number) => (cells[k]! % size) + 0.5
    const y = (k: number) => Math.floor(cells[k]! / size) + 0.5
    const corners: number[] = []
    let anchor = 0
    for (let k = 2; k < cells.length; k++) {
      if (clearLine(this.grid, x(anchor), y(anchor), x(k), y(k), radius)) continue
      anchor = k - 1
      corners.push(cells[anchor]!)
    }
    corners.push(cells[cells.length - 1]!)
    return Int32Array.from(corners)
  }
}

/** Casilla vecina, o -1 si no se puede pasar. En diagonal, tampoco se rozan esquinas. */
function neighbour(blocked: Uint8Array, size: number, x: number, y: number, step: number): number {
  const nx = x + STEP_X[step]!
  const ny = y + STEP_Y[step]!
  if (nx < 0 || ny < 0 || nx >= size || ny >= size) return -1
  const j = ny * size + nx
  if (blocked[j]) return -1
  if (step >= 4 && (blocked[y * size + nx] || blocked[ny * size + x])) return -1
  return j
}

/** Montículo de casillas ordenadas por coste. A igual coste sale antes la de número menor. */
class Heap {
  size = 0
  private keys = new Int32Array(1024)
  private cells = new Int32Array(1024)

  clear(): void {
    this.size = 0
  }

  push(key: number, cell: number): void {
    if (this.size === this.keys.length) {
      this.keys = grow(this.keys)
      this.cells = grow(this.cells)
    }
    const { keys, cells } = this
    let k = this.size++
    while (k > 0) {
      const up = (k - 1) >> 1
      if (keys[up]! < key || (keys[up] === key && cells[up]! <= cell)) break
      keys[k] = keys[up]!
      cells[k] = cells[up]!
      k = up
    }
    keys[k] = key
    cells[k] = cell
  }

  pop(): number {
    const { keys, cells } = this
    const top = cells[0]!
    const key = keys[--this.size]!
    const cell = cells[this.size]!
    let k = 0
    for (;;) {
      let child = 2 * k + 1
      if (child >= this.size) break
      const other = child + 1
      if (other < this.size && (keys[other]! < keys[child]! || (keys[other] === keys[child] && cells[other]! < cells[child]!))) child = other
      if (key < keys[child]! || (key === keys[child] && cell <= cells[child]!)) break
      keys[k] = keys[child]!
      cells[k] = cells[child]!
      k = child
    }
    keys[k] = key
    cells[k] = cell
    return top
  }
}

function grow(from: Int32Array<ArrayBuffer>): Int32Array<ArrayBuffer> {
  const to = new Int32Array(from.length * 2)
  to.set(from)
  return to
}
