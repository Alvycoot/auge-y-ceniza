import { Suelo, type GameMap } from '../map/types.ts'

/** Lo que hay que saber del mapa para andar por él. */
export interface WalkGrid {
  size: number
  /** Donde no se puede pisar: `OBSTACLE` o `BUILT`. 0 si está libre. */
  blocked: Uint8Array
  /** Lo que cuesta cruzar cada casilla: `NORMAL` en campo abierto, más junto a un obstáculo o en un vado. */
  cost: Uint8Array
  /** Casillas de ancho que tiene el paso en cada punto, hasta `OPEN`; 0 en las bloqueadas. */
  width: Uint8Array
}

/** Agua, rocas, árboles, minas y ruinas. */
export const OBSTACLE = 1
/** Un edificio. Quien estuviera dentro al empezar la obra puede salir cruzando casillas de estas. */
export const BUILT = 2

/** Casillas que se cierran o se abren a la vez, con lo que pasan a tener. */
export interface GridChange {
  cells: readonly number[]
  blocked: number
}

export const NORMAL = 10
/** Con este ancho, un paso ya cuenta como campo abierto. */
export const OPEN = 6
/** Un paso con menos casillas de ancho que estas es estrecho: ahí no hay sitio para apartarse. */
export const NARROW = 3
/** Un poco más caro: los caminos dejan aire con las paredes, pero no dan un rodeo por ello. */
const TIGHT = 13
const FORD = 17

export function createWalkGrid(map: GameMap): WalkGrid {
  const { size } = map
  const blocked = Uint8Array.from(map.blocked, (reason) => (reason ? OBSTACLE : 0))
  const cost = new Uint8Array(size * size)
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) cost[y * size + x] = map.ground[y * size + x] === Suelo.Vado ? FORD : costAt(size, blocked, x, y)
  return { size, blocked, cost, width: passWidths(size, blocked) }
}

/** Cierra o abre casillas y pone al día lo que dependía de ellas. */
export function applyChange({ size, blocked, cost, width }: WalkGrid, change: GridChange): void {
  if (change.cells.length === 0) return
  let [left, top, right, bottom] = [size, size, 0, 0]
  for (const cell of change.cells) {
    blocked[cell] = change.blocked
    const x = cell % size
    const y = (cell - x) / size
    left = Math.min(left, x)
    right = Math.max(right, x)
    top = Math.min(top, y)
    bottom = Math.max(bottom, y)
  }
  // El ancho de un paso se mide hasta `OPEN` casillas de distancia.
  for (let y = Math.max(0, top - OPEN); y <= Math.min(size - 1, bottom + OPEN); y++) {
    for (let x = Math.max(0, left - OPEN); x <= Math.min(size - 1, right + OPEN); x++) {
      const i = y * size + x
      width[i] = widthAt(size, blocked, x, y)
      if (cost[i] !== FORD) cost[i] = costAt(size, blocked, x, y)
    }
  }
}

export function passWidths(size: number, blocked: Uint8Array): Uint8Array {
  const width = new Uint8Array(size * size)
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) width[y * size + x] = widthAt(size, blocked, x, y)
  return width
}

const AXES = [[1, 0, 1], [0, 1, 1], [1, 1, 1.4], [1, -1, 1.4]] as const

/** Mide el paso en horizontal, en vertical y en las dos diagonales, y se queda con lo más estrecho. */
function widthAt(size: number, blocked: Uint8Array, x: number, y: number): number {
  if (blocked[y * size + x]) return 0
  const free = (tx: number, ty: number) => tx >= 0 && ty >= 0 && tx < size && ty < size && !blocked[ty * size + tx]
  let least = OPEN
  for (const [dx, dy, length] of AXES) {
    let run = 1
    for (let k = 1; k < OPEN && free(x + dx * k, y + dy * k); k++) run++
    for (let k = 1; k < OPEN && free(x - dx * k, y - dy * k); k++) run++
    least = Math.min(least, Math.floor(run * length))
  }
  return least
}

/** Fuera de los vados: algo más cara si toca un obstáculo o el borde del mapa. */
function costAt(size: number, blocked: Uint8Array, x: number, y: number): number {
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      const nx = x + dx
      const ny = y + dy
      if (nx < 0 || ny < 0 || nx >= size || ny >= size || blocked[ny * size + nx]) return TIGHT
    }
  }
  return NORMAL
}

/**
 * Número de zona de cada casilla; 0 en las bloqueadas. De una zona a otra no se
 * puede llegar andando.
 */
export function labelRegions({ size, blocked }: WalkGrid): Uint16Array {
  const region = new Uint16Array(size * size)
  const queue = new Int32Array(size * size)
  let count = 0
  for (let start = 0; start < region.length; start++) {
    if (blocked[start] || region[start]) continue
    region[start] = ++count
    let head = 0
    let tail = 0
    queue[tail++] = start
    while (head < tail) {
      const i = queue[head++]!
      const x = i % size
      for (const [j, inside] of [[i - 1, x > 0], [i + 1, x < size - 1], [i - size, i >= size], [i + size, i < region.length - size]] as const) {
        if (!inside || blocked[j] || region[j]) continue
        region[j] = count
        queue[tail++] = j
      }
    }
  }
  return region
}

/** Casilla de una zona más cercana a un punto, o -1 si no hay ninguna a menos de `reach`. */
export function nearestInRegion(region: Uint16Array, size: number, wanted: number, x: number, y: number, reach = size): number {
  const cx = Math.max(0, Math.min(size - 1, Math.floor(x)))
  const cy = Math.max(0, Math.min(size - 1, Math.floor(y)))
  let best = -1
  let bestDistance = Infinity
  for (let r = 0; r <= reach && r <= Math.sqrt(bestDistance) + 1; r++) {
    for (let ty = Math.max(0, cy - r); ty <= Math.min(size - 1, cy + r); ty++) {
      const edge = ty === cy - r || ty === cy + r
      for (let tx = cx - r; tx <= cx + r; tx += edge ? 1 : 2 * r || 1) {
        if (tx < 0 || tx >= size || region[ty * size + tx] !== wanted) continue
        const dx = tx + 0.5 - x
        const dy = ty + 0.5 - y
        const d = dx * dx + dy * dy
        if (d < bestDistance) {
          bestDistance = d
          best = ty * size + tx
        }
      }
    }
  }
  return best
}

/** ¿Cabe un paso recto entre dos puntos para alguien de ese grosor? */
export function clearLine(grid: WalkGrid, x0: number, y0: number, x1: number, y1: number, radius: number): boolean {
  const dx = x1 - x0
  const dy = y1 - y0
  const length = Math.sqrt(dx * dx + dy * dy)
  if (length < 1e-6) return !grid.blocked[Math.floor(y0) * grid.size + Math.floor(x0)]
  // Los obstáculos ocupan casillas enteras: basta con mirar los dos bordes del pasillo.
  const sx = (-dy / length) * radius
  const sy = (dx / length) * radius
  return clearRay(grid, x0 + sx, y0 + sy, x1 + sx, y1 + sy) && clearRay(grid, x0 - sx, y0 - sy, x1 - sx, y1 - sy)
}

/** Recorre una a una las casillas que toca una línea. */
function clearRay({ size, blocked }: WalkGrid, x0: number, y0: number, x1: number, y1: number): boolean {
  let x = Math.floor(x0)
  let y = Math.floor(y0)
  const dx = x1 - x0
  const dy = y1 - y0
  const stepX = dx > 0 ? 1 : -1
  const stepY = dy > 0 ? 1 : -1
  const perX = dx === 0 ? Infinity : 1 / Math.abs(dx)
  const perY = dy === 0 ? Infinity : 1 / Math.abs(dy)
  let nextX = dx === 0 ? Infinity : (dx > 0 ? x + 1 - x0 : x0 - x) * perX
  let nextY = dy === 0 ? Infinity : (dy > 0 ? y + 1 - y0 : y0 - y) * perY
  for (let left = Math.abs(Math.floor(x1) - x) + Math.abs(Math.floor(y1) - y); ; left--) {
    if (x < 0 || y < 0 || x >= size || y >= size || blocked[y * size + x]) return false
    if (left === 0) return true
    if (nextX < nextY) {
      x += stepX
      nextX += perX
    } else {
      y += stepY
      nextY += perY
    }
  }
}
