/** Utilidades de rejilla: distancias andando, conexión y holgura. */

export const UNREACHED = 0x7fffffff

/** Coste de un paso recto; el diagonal cuesta 7 (aprox. 5 × √2). */
export const STEP = 5
const DIAGONAL = 7

const NEIGHBOURS = [
  [1, 0, STEP],
  [-1, 0, STEP],
  [0, 1, STEP],
  [0, -1, STEP],
  [1, 1, DIAGONAL],
  [-1, 1, DIAGONAL],
  [1, -1, DIAGONAL],
  [-1, -1, DIAGONAL],
] as const

/**
 * Distancia andando desde uno o varios orígenes, en quintos de casilla.
 * Usa costes enteros, así que el resultado es exacto en cualquier equipo.
 * No permite colarse en diagonal entre dos obstáculos.
 *
 * `weight` encarece casillas concretas (de 1 a 4) para trazar caminos con curvas.
 */
export function walkDistance(blocked: Uint8Array, size: number, sources: readonly number[], weight?: Uint8Array): Int32Array {
  const dist = new Int32Array(size * size).fill(UNREACHED)
  // Cola por cubos: el paso más caro cuesta 7 × 4 = 28, así que bastan 32 cubos.
  const buckets: number[][] = Array.from({ length: 32 }, () => [])
  let pending = 0
  for (const s of sources) {
    dist[s] = 0
    buckets[0]!.push(s)
    pending++
  }

  for (let d = 0; pending > 0; d++) {
    const bucket = buckets[d & 31]!
    for (let k = 0; k < bucket.length; k++) {
      const i = bucket[k]!
      pending--
      if (dist[i] !== d) continue
      const x = i % size
      const y = (i - x) / size
      for (const [dx, dy, cost] of NEIGHBOURS) {
        const nx = x + dx
        const ny = y + dy
        if (nx < 0 || ny < 0 || nx >= size || ny >= size) continue
        const j = ny * size + nx
        if (blocked[j]) continue
        if (cost === DIAGONAL && (blocked[y * size + nx] || blocked[ny * size + x])) continue
        const nd = d + (weight ? cost * weight[j]! : cost)
        if (nd < dist[j]!) {
          dist[j] = nd
          buckets[nd & 31]!.push(j)
          pending++
        }
      }
    }
    bucket.length = 0
  }
  return dist
}

/** Casillas del camino más corto desde `from` hasta el origen de `dist`. */
export function descend(dist: Int32Array, size: number, from: number): number[] {
  const path = [from]
  let at = from
  while (dist[at]! > 0 && dist[at] !== UNREACHED) {
    const x = at % size
    const y = (at - x) / size
    let next = at
    for (const [dx, dy] of NEIGHBOURS) {
      const nx = x + dx
      const ny = y + dy
      if (nx < 0 || ny < 0 || nx >= size || ny >= size) continue
      if (dist[ny * size + nx]! < dist[next]!) next = ny * size + nx
    }
    if (next === at) break
    path.push(next)
    at = next
  }
  return path
}

/**
 * Ensancha los obstáculos una casilla. Si dos puntos siguen conectados después,
 * entre ellos cabe un grupo de tres casillas de ancho, no solo una unidad.
 */
export function widenObstacles(blocked: Uint8Array, size: number): Uint8Array {
  const out = new Uint8Array(size * size)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let hit = x === 0 || y === 0 || x === size - 1 || y === size - 1
      for (let dy = -1; dy <= 1 && !hit; dy++) {
        for (let dx = -1; dx <= 1 && !hit; dx++) {
          if (blocked[(y + dy) * size + x + dx]) hit = true
        }
      }
      out[y * size + x] = hit ? 1 : 0
    }
  }
  return out
}

/** Distancia en casillas a la celda marcada más cercana, ignorando obstáculos. */
export function distanceTo(marked: Uint8Array, size: number, limit: number): Uint8Array {
  const dist = new Uint8Array(size * size).fill(limit)
  let frontier: number[] = []
  for (let i = 0; i < marked.length; i++) {
    if (marked[i]) {
      dist[i] = 0
      frontier.push(i)
    }
  }
  for (let d = 1; d < limit && frontier.length > 0; d++) {
    const next: number[] = []
    for (const i of frontier) {
      const x = i % size
      const y = (i - x) / size
      for (const [dx, dy] of NEIGHBOURS) {
        const nx = x + dx
        const ny = y + dy
        if (nx < 0 || ny < 0 || nx >= size || ny >= size) continue
        const j = ny * size + nx
        if (dist[j]! > d) {
          dist[j] = d
          next.push(j)
        }
      }
    }
    frontier = next
  }
  return dist
}
