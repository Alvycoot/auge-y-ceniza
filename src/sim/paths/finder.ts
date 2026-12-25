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

/** Casillas a las que interesa ir, lo que se gana en cada una y lo que cuesta aparte del camino, en décimas de casilla y siempre más de cero. */
export interface Wishes {
  places: readonly number[]
  worth: readonly number[]
  extra: readonly number[]
}

/** Lo que pregunta quien explora: adónde ir, y por dónde no quiere pasar. */
export interface Survey {
  from: number
  /** Medio ancho de quien va. */
  radius: number
  /** Varias listas: solo cuenta una si no se puede ir a nada de las anteriores. */
  wishes: readonly Wishes[]
  /** Con llegar a estas casillas de un sitio basta. */
  near: number
  /** Círculos que no quiere pisar, de tres en tres: `x`, `y` y radio. */
  avoid: readonly number[]
}

export interface FoundView {
  /** El sitio que sale más a cuenta, de qué lista es y lo que se gana en él. Es -1 si no puede ir a ninguno sin arriesgarse. */
  place: number
  list: number
  worth: number
  /** Casillas en las que hay que girar hasta llegar. Sin sitio al que ir, sacan de donde le pueden hacer daño, o no hay ninguna. */
  corners: Int32Array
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

/** Lo malo que es estar en medio de un sitio peligroso; en el borde, 1. Cada punto encarece cada casilla estas veces. */
const WORST = 9
const DREAD = 3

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
    return pricesOf(cost, (price, i) => price + jam[width[i]!]!)
  }

  /** Para grupos: una sola búsqueda sirve a todos, estén donde estén. */
  field(goal: number, crowd = 0): FlowField {
    const { dist, came } = this.spread(goal, this.priceFor(crowd))
    // Se ha ido de la meta hacia fuera: para volver, cada paso al revés.
    for (let i = 0; i < came.length; i++) if (came[i] !== NO_STEP) came[i]! ^= 1
    return { goal, dist, next: came }
  }

  /**
   * Va llegando a todas las casillas desde una, de la más barata a la más cara, hasta que `visit`
   * dice basta. `price` es lo que cuesta pisar cada una; las de 0 no se pisan. Devuelve lo que
   * cuesta llegar a cada una, y con qué paso se llega.
   */
  private spread(from: number, price: Int32Array, visit?: (cell: number, cost: number) => boolean): { dist: Int32Array; came: Uint8Array } {
    const { size, blocked } = this.grid
    const dist = new Int32Array(size * size).fill(UNREACHED)
    const came = new Uint8Array(size * size).fill(NO_STEP)
    if (blocked[from]) return { dist, came }
    const buckets: number[][] = Array.from({ length: BUCKETS }, () => [])
    dist[from] = 0
    buckets[0]!.push(from)
    let pending = 1
    for (let d = 0; pending > 0; d++) {
      const bucket = buckets[d % BUCKETS]!
      for (let k = 0; k < bucket.length; k++) {
        const i = bucket[k]!
        pending--
        if (dist[i] !== d) continue
        if (visit?.(i, d)) return { dist, came }
        const x = i % size
        const y = (i - x) / size
        for (let s = 0; s < 8; s++) {
          const j = neighbour(blocked, size, x, y, s)
          if (j < 0 || price[j] === 0) continue
          const nd = d + (s < 4 ? price[j]! : diagonal(price[j]!))
          if (nd >= dist[j]!) continue
          dist[j] = nd
          came[j] = s
          buckets[nd % BUCKETS]!.push(j)
          pending++
        }
      }
      bucket.length = 0
    }
    return { dist, came }
  }

  /** Las casillas por las que se llega a una, desde donde empezó la búsqueda. */
  private trace(came: Uint8Array, to: number): number[] {
    const { size } = this.grid
    const cells = [to]
    for (let i = to; came[i] !== NO_STEP; ) {
      i -= STEP_X[came[i]!]! + STEP_Y[came[i]!]! * size
      cells.push(i)
    }
    return cells.reverse()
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

    return { corners: this.straighten(this.trace(came, nearest), radius), complete: nearest === to }
  }

  /**
   * Para quien explora: el sitio que le sale más a cuenta, y cómo ir. Si está donde le pueden hacer
   * daño, antes de nada sale de ahí, y después no vuelve a pisar ningún sitio malo.
   */
  survey({ from, radius, wishes, near, avoid }: Survey): FoundView {
    const { size, blocked, cost } = this.grid
    const danger = this.shade(avoid)
    /** Endereza un camino sin que ataje por sitios peores que los que ya pisa. */
    const smooth = (cells: number[]) => {
      if (cells.length < 2) return []
      const worst = Math.max(...cells.map((cell) => danger[cell]!))
      return this.straighten(cells, radius, { ...this.grid, blocked: blocked.map((wall, i) => (wall || danger[i]! > worst ? 1 : 0)) })
    }

    // Sale por lo más corto, pero apartándose de lo que haya en medio de cada sitio malo. Si no puede salir, va al menos malo.
    let start = from
    let out: number[] | Int32Array = []
    if (danger[from]) {
      const price = pricesOf(cost, (each, i) => each * (1 + danger[i]! * DREAD))
      const { came } = this.spread(from, price, (i) => {
        if (danger[i]! < danger[start]!) start = i
        return danger[start] === 0
      })
      out = smooth(this.trace(came, start))
    }

    const lists = wishes.map((list) => {
      // Los sitios a los que se llega desde cada casilla.
      const at = new Map<number, number[]>()
      for (const [k, cell] of list.places.entries()) {
        const cx = cell % size
        const cy = (cell - cx) / size
        for (let y = Math.max(0, cy - near); y <= Math.min(size - 1, cy + near); y++) {
          for (let x = Math.max(0, cx - near); x <= Math.min(size - 1, cx + near); x++) {
            const others = at.get(y * size + x)
            if (others) others.push(k)
            else at.set(y * size + x, [k])
          }
        }
      }
      return { ...list, at, richest: Math.max(0, ...list.worth), cheapest: Math.min(...list.extra), value: 0, choice: -1, spot: -1 }
    })
    const price = pricesOf(cost, (each, i) => (danger[i] ? 0 : each))
    const { came } = this.spread(start, price, (i, d) => {
      if (danger[i]) return true
      for (const list of lists) {
        for (const k of list.at.get(i) ?? []) {
          const value = list.worth[k]! / (d + list.extra[k]!)
          if (value > list.value) Object.assign(list, { value, choice: k, spot: i })
        }
      }
      // A partir de cierta distancia ya nada puede salir mejor que lo que tiene.
      const best = lists.find(({ choice, places }) => choice >= 0 || places.length > 0)
      return best !== undefined && best.richest <= best.value * (d + best.cheapest)
    })
    const list = lists.findIndex(({ choice }) => choice >= 0)
    if (list < 0) return { place: -1, list, worth: 0, corners: Int32Array.from(out) }
    const { places, worth, choice, spot } = lists[list]!
    return { place: places[choice]!, list, worth: worth[choice]!, corners: Int32Array.from([...out, ...smooth(this.trace(came, spot))]) }
  }

  /** Lo malo que es pisar cada casilla: 0 fuera de los círculos, y dentro, más cuanto más cerca del centro. */
  private shade(circles: readonly number[]): Uint8Array {
    const { size } = this.grid
    const map = new Uint8Array(size * size)
    for (let k = 0; k < circles.length; k += 3) {
      const [cx, cy, reach] = [circles[k]!, circles[k + 1]!, circles[k + 2]!]
      for (let y = Math.max(0, Math.floor(cy - reach)); y <= Math.min(size - 1, cy + reach); y++) {
        for (let x = Math.max(0, Math.floor(cx - reach)); x <= Math.min(size - 1, cx + reach); x++) {
          const [dx, dy] = [x + 0.5 - cx, y + 0.5 - cy]
          const level = Math.ceil((1 - Math.sqrt(dx * dx + dy * dy) / reach) * WORST)
          if (level > map[y * size + x]!) map[y * size + x] = level
        }
      }
    }
    return map
  }

  /** Quita los puntos intermedios que se pueden saltar en línea recta. */
  private straighten(cells: number[], radius: number, grid = this.grid): Int32Array {
    const { size } = grid
    const x = (k: number) => (cells[k]! % size) + 0.5
    const y = (k: number) => Math.floor(cells[k]! / size) + 0.5
    const corners: number[] = []
    let anchor = 0
    for (let k = 2; k < cells.length; k++) {
      if (clearLine(grid, x(anchor), y(anchor), x(k), y(k), radius)) continue
      anchor = k - 1
      corners.push(cells[anchor]!)
    }
    corners.push(cells[cells.length - 1]!)
    return Int32Array.from(corners)
  }
}

/** Lo que cuesta pisar cada casilla. Con `Int32Array.from` se tarda treinta veces más. */
function pricesOf(cost: Uint8Array, price: (each: number, cell: number) => number): Int32Array {
  const prices = new Int32Array(cost.length)
  for (let i = 0; i < prices.length; i++) prices[i] = price(cost[i]!, i)
  return prices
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
