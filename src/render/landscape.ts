import { createNoise2D } from 'simplex-noise'
import { ClampToEdgeWrapping, DataTexture, DataUtils, HalfFloatType, LinearFilter, RGBAFormat, RGFormat } from 'three/webgpu'
import { centerOf, seatOf } from '../sim/economy/buildings.ts'
import { fbm } from '../sim/map/relief.ts'
import { RESOURCES, Suelo, type GameMap } from '../sim/map/types.ts'
import { clamp, lerp, smoothstep } from '../sim/maths.ts'
import { createRng } from '../sim/random.ts'

/** Casillas de paisaje sin juego alrededor del mapa, que se pierden en la bruma. */
export const BORDER = 24
/** Vértices del terreno por casilla. */
export const SUBDIV = 2
/** Hasta dónde se nota el suelo pisado alrededor de un centro urbano, en veces lo que mide. */
const TRODDEN = 1.3

/** Terreno listo para dibujar: más fino que el de la simulación y con borde. */
export interface Landscape {
  map: GameMap
  /** Casillas por lado contando el borde. */
  total: number
  /** Vértices por lado. */
  side: number
  heights: Float32Array
  maxHeight: number
  /** Altura del suelo dibujado en cualquier punto. */
  heightAt(x: number, z: number): number
  /** Pesos de tierra, arena, roca y nieve; lo que falta hasta 1 es hierba. */
  cover: DataTexture
  /** Sequedad, sombra de bosque, profundidad de pisadas y libre. */
  tone: DataTexture
  /** Altura del suelo y distancia a la orilla, para el color y la espuma del agua. */
  depth: DataTexture
  dispose(): void
}

/** Fuera del mapa el paisaje continúa como en un espejo. */
export const mirror = (v: number, size: number) => (v < 0 ? -v : v > size ? 2 * size - v : v)

const cubic = (a: number, b: number, c: number, d: number, t: number) =>
  b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)))

export function createLandscape(map: GameMap): Landscape {
  const { size } = map
  const total = size + BORDER * 2
  const side = total * SUBDIV + 1
  const heights = refineHeights(map, side)
  let maxHeight = 0
  for (const h of heights) maxHeight = Math.max(maxHeight, h)

  const heightAt = (x: number, z: number) => {
    const u = clamp((x + BORDER) * SUBDIV, 0, side - 1.001)
    const v = clamp((z + BORDER) * SUBDIV, 0, side - 1.001)
    const i = Math.floor(u)
    const j = Math.floor(v)
    const fu = u - i
    const fv = v - j
    const o = j * side + i
    // El mismo corte en dos triángulos que usa la malla: nada flota ni se hunde.
    const a = heights[o]!
    const b = heights[o + 1]!
    const c = heights[o + side]!
    const d = heights[o + side + 1]!
    return fu + fv < 1 ? a + (b - a) * fu + (c - a) * fv : d + (c - d) * (1 - fu) + (b - d) * (1 - fv)
  }

  const { cover, tone } = paintCover(map, total)
  const depth = depthTexture(heights, side)
  const dispose = () => {
    for (const texture of [cover, tone, depth]) texture.dispose()
  }
  return { map, total, side, heights, maxHeight, heightAt, cover, tone, depth, dispose }
}

/** Suaviza el terreno de la simulación y le añade aristas en los cortados. */
function refineHeights(map: GameMap, side: number): Float32Array {
  const { size, heights } = map
  const n = size + 1
  const at = (x: number, y: number) => heights[mirror(y, size) * n + mirror(x, size)]!
  const crag = createNoise2D(createRng(`${map.report.fingerprint}/riscos`).next)
  const out = new Float32Array(side * side)
  const row = [0, 0, 0, 0]
  // Pendiente en cada esquina de casilla; entre esquinas se reparte sin saltos.
  const slope = new Float32Array(n * n)
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) slope[y * n + x] = (Math.abs(at(x + 1, y) - at(x - 1, y)) + Math.abs(at(x, y + 1) - at(x, y - 1))) / 2
  }
  const slopeAt = (x: number, y: number) => slope[mirror(y, size) * n + mirror(x, size)]!

  for (let j = 0; j < side; j++) {
    const v = j / SUBDIV - BORDER
    const y = Math.floor(v)
    const fv = v - y
    for (let i = 0; i < side; i++) {
      const u = i / SUBDIV - BORDER
      const x = Math.floor(u)
      const fu = u - x
      let h: number
      if (fu === 0 && fv === 0) h = at(x, y)
      else {
        for (let k = 0; k < 4; k++) row[k] = cubic(at(x - 1, y + k - 1), at(x, y + k - 1), at(x + 1, y + k - 1), at(x + 2, y + k - 1), fu)
        h = cubic(row[0]!, row[1]!, row[2]!, row[3]!, fv)
      }
      const steep = lerp(lerp(slopeAt(x, y), slopeAt(x + 1, y), fu), lerp(slopeAt(x, y + 1), slopeAt(x + 1, y + 1), fu), fv)
      const rough = smoothstep(0.7, 1.6, steep)
      if (rough > 0) h += fbm(crag, u * 0.55, v * 0.55, 2) * rough * 0.75
      out[j * side + i] = h
    }
  }
  return out
}

function paintCover(map: GameMap, total: number): { cover: DataTexture; tone: DataTexture } {
  const { size, ground, moisture, nodes, bases } = map
  const area = size * size
  const weight = [new Float32Array(area), new Float32Array(area), new Float32Array(area), new Float32Array(area)] as const
  const dry = new Float32Array(area)
  const shade = new Float32Array(area)

  for (let i = 0; i < area; i++) {
    const g = ground[i]!
    if (g === Suelo.Tierra) weight[0][i] = 1
    else if (g === Suelo.Arena || g === Suelo.Vado || g === Suelo.Agua) weight[1][i] = 1
    else if (g === Suelo.Roca) weight[2][i] = 1
    else if (g === Suelo.Nieve) weight[3][i] = 1
    const m = moisture[i]! / 255
    dry[i] = clamp((g === Suelo.HierbaSeca ? 0.55 : 0) + (0.62 - m) * 1.1, 0, 1)
  }

  const splash = (cx: number, cy: number, radius: number, amount: number, target: Float32Array) => {
    for (let y = Math.max(0, Math.floor(cy - radius)); y <= Math.min(size - 1, cy + radius); y++) {
      for (let x = Math.max(0, Math.floor(cx - radius)); x <= Math.min(size - 1, cx + radius); x++) {
        const d = Math.sqrt((x + 0.5 - cx) * (x + 0.5 - cx) + (y + 0.5 - cy) * (y + 0.5 - cy))
        const i = y * size + x
        if (d < radius && ground[i]! < Suelo.Roca) target[i] = Math.max(target[i]!, amount * (1 - smoothstep(radius * 0.35, radius, d)))
      }
    }
  }
  for (let k = 0; k < nodes.count; k++) {
    const x = nodes.x[k]! + 0.5
    const y = nodes.y[k]! + 0.5
    const kind = RESOURCES[nodes.kind[k]!]
    if (kind === 'madera') shade[nodes.y[k]! * size + nodes.x[k]!] = 1
    else if (kind !== 'comida') splash(x, y, 2.6, 0.95, weight[0])
  }
  // Suelo pisado alrededor de cada base.
  for (const seat of bases.map(seatOf)) {
    const { x, y } = centerOf(seat)
    splash(x, y, seat.side * TRODDEN, 0.9, weight[0])
  }

  const soft = weight.map((w) => blur(w, size, 1))
  const softDry = blur(dry, size, 2)
  const softShade = blur(shade, size, 2)
  const cover = new Uint8Array(total * total * 4)
  const tone = new Uint8Array(total * total * 4)
  for (let y = 0; y < total; y++) {
    for (let x = 0; x < total; x++) {
      const i = Math.min(size - 1, Math.floor(mirror(y - BORDER + 0.5, size))) * size + Math.min(size - 1, Math.floor(mirror(x - BORDER + 0.5, size)))
      const o = (y * total + x) * 4
      for (let c = 0; c < 4; c++) cover[o + c] = soft[c]![i]! * 255
      tone[o] = softDry[i]! * 255
      tone[o + 1] = softShade[i]! * 255
      tone[o + 3] = 255
    }
  }
  return { cover: dataTexture(cover, total), tone: dataTexture(tone, total) }
}

/** Media ponderada con las casillas vecinas, repetida `times` veces. */
function blur(source: Float32Array, size: number, times: number): Float32Array {
  let from = source
  for (let t = 0; t < times; t++) {
    for (const step of [1, size]) {
      const to = new Float32Array(from.length)
      for (let i = 0; i < from.length; i++) {
        const along = step === 1 ? i % size : Math.floor(i / size)
        const prev = along > 0 ? from[i - step]! : from[i]!
        const next = along < size - 1 ? from[i + step]! : from[i]!
        to[i] = (prev + 2 * from[i]! + next) / 4
      }
      from = to
    }
  }
  return from
}

function dataTexture(data: Uint8Array<ArrayBuffer>, side: number): DataTexture {
  const texture = new DataTexture(data, side, side, RGBAFormat)
  texture.magFilter = texture.minFilter = LinearFilter
  texture.wrapS = texture.wrapT = ClampToEdgeWrapping
  texture.needsUpdate = true
  return texture
}

function depthTexture(heights: Float32Array, side: number): DataTexture {
  const data = new Uint16Array(side * side * 2)
  for (let j = 0; j < side; j++) {
    for (let i = 0; i < side; i++) {
      const o = j * side + i
      const h = heights[o]!
      const dx = heights[j * side + Math.min(side - 1, i + 1)]! - heights[j * side + Math.max(0, i - 1)]!
      const dz = heights[Math.min(side - 1, j + 1) * side + i]! - heights[Math.max(0, j - 1) * side + i]!
      // Profundidad entre pendiente: lo que falta hasta la orilla, en casillas.
      const slope = Math.max(0.06, Math.hypot(dx, dz) * (SUBDIV / 2))
      data[o * 2] = DataUtils.toHalfFloat(clamp(h, -8, 30))
      data[o * 2 + 1] = DataUtils.toHalfFloat(clamp(-h / slope, -4, 4))
    }
  }
  const texture = new DataTexture(data, side, side, RGFormat, HalfFloatType)
  texture.magFilter = texture.minFilter = LinearFilter
  texture.wrapS = texture.wrapT = ClampToEdgeWrapping
  texture.needsUpdate = true
  return texture
}

