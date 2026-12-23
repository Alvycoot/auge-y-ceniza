import { createNoise2D } from 'simplex-noise'
import type mapas from '../../data/mapas.json'
import { clamp, cosTurn, lerp, segmentDistance, sinTurn, smoothstep } from '../maths.ts'
import type { Rng } from '../random.ts'
import type { Base, MapType } from './types.ts'

export type MapTypeConfig = (typeof mapas.tipos)[MapType]
export type Noise = (x: number, y: number) => number
export type Stream = (label: string) => Rng

/** Ruido fractal: suma de capas cada vez más finas. Devuelve de -1 a 1. */
export function fbm(noise: Noise, x: number, y: number, octaves: number): number {
  let sum = 0
  let weight = 0
  let amp = 1
  for (let o = 0; o < octaves; o++) {
    sum += amp * noise(x, y)
    weight += amp
    amp *= 0.5
    x = x * 2.03 + 17.1
    y = y * 2.03 - 9.7
  }
  return sum / weight
}

/** Radio alrededor de cada base que queda completamente llano. */
export const BASE_FLAT_RADIUS = 9
const BASE_BLEND_RADIUS = 17

/** Reparte las bases en círculo, con giro y pequeños desplazamientos al azar. */
export function placeBases(size: number, players: number, rng: Rng): Base[] {
  const turn = rng.next()
  const bases: Base[] = []
  for (let i = 0; i < players; i++) {
    const angle = turn + (i + rng.range(-0.05, 0.05)) / players
    const radius = size * rng.range(0.345, 0.375)
    bases.push({
      jugador: i,
      x: Math.round(size / 2 + cosTurn(angle) * radius),
      y: Math.round(size / 2 + sinTurn(angle) * radius),
    })
  }
  return bases
}

interface Pass {
  ax: number
  ay: number
  bx: number
  by: number
  half: number
}

/** Elige por dónde se abre la sierra entre cada par de bases vecinas. */
function choosePasses(size: number, bases: Base[], rng: Rng): Pass[] {
  const c = size / 2
  const two = bases.length === 2
  const pairs = two ? [[0, 1] as const] : bases.map((_, i) => [i, (i + 1) % bases.length] as const)
  const passes: Pass[] = []
  for (const [i, j] of pairs) {
    const a = bases[i]!
    const b = bases[j]!
    const len = Math.sqrt((b.x - a.x) * (b.x - a.x) + (b.y - a.y) * (b.y - a.y))
    // u cruza la sierra; v la recorre a lo largo, hacia fuera del mapa.
    const ux = (b.x - a.x) / len
    const uy = (b.y - a.y) / len
    const mx = (a.x + b.x) / 2
    const my = (a.y + b.y) / 2
    let vx = mx - c
    let vy = my - c
    const vlen = Math.sqrt(vx * vx + vy * vy)
    if (two || vlen < 1) {
      vx = -uy
      vy = ux
    } else {
      vx /= vlen
      vy /= vlen
    }
    const offsets = two ? [rng.range(0.05, 0.2), -rng.range(0.14, 0.32)] : [rng.range(-0.04, 0.1)]
    const reach = size * 0.15 + 9
    for (const offset of offsets) {
      const px = mx + vx * offset * size
      const py = my + vy * offset * size
      passes.push({
        ax: px - ux * reach,
        ay: py - uy * reach,
        bx: px + ux * reach,
        by: py + uy * reach,
        half: rng.range(3.4, 5.4),
      })
    }
  }
  return passes
}

/** Distancia aproximada a la frontera entre las dos bases más cercanas. */
function borderDistance(x: number, y: number, bases: Base[]): number {
  let first = Infinity
  let second = Infinity
  let a = bases[0]!
  let b = bases[1]!
  for (const base of bases) {
    const d = (x - base.x) * (x - base.x) + (y - base.y) * (y - base.y)
    if (d < first) {
      second = first
      b = a
      first = d
      a = base
    } else if (d < second) {
      second = d
      b = base
    }
  }
  const gap = Math.sqrt((a.x - b.x) * (a.x - b.x) + (a.y - b.y) * (a.y - b.y))
  return (second - first) / (2 * gap)
}

/** Relieve en bruto, antes de fijar el nivel del agua y allanar las bases. */
export function buildRelief(size: number, bases: Base[], type: MapTypeConfig, stream: Stream): Float32Array {
  const n = size + 1
  const { altura, escala, colinas, dunas, mesetas, montanas } = type.relieve
  const base = createNoise2D(stream('relieve').next)
  const hills = createNoise2D(stream('colinas').next)
  const drift = createNoise2D(stream('deriva').next)
  const wind = stream('viento').next()
  const windX = cosTurn(wind)
  const windY = sinTurn(wind)
  const passes = montanas > 0 ? choosePasses(size, bases, stream('pasos')) : []
  const ridgeHalf = clamp(size * 0.115, 10, 20)
  const out = new Float32Array(n * n)

  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      // Se deforman las coordenadas para que nada quede recto ni circular.
      const dx = drift(x / 50, y / 50)
      const dy = drift(x / 50 + 91.7, y / 50 - 43.1)
      const wx = x + dx * 5
      const wy = y + dy * 5

      let h = fbm(base, wx / escala, wy / escala, 3) * altura

      if (colinas > 0) h += smoothstep(0.18, 0.72, fbm(hills, wx / 30, wy / 30, 2)) * colinas

      if (mesetas > 0) {
        const mesa = smoothstep(0.4, 0.5, fbm(hills, wx / 42, wy / 42, 2))
        // Dunas alargadas en la dirección del viento, con la cresta redondeada.
        const along = (wx * windX + wy * windY) / 44
        const across = (-wx * windY + wy * windX) / 17
        const wave = base(along + 40, across - 25)
        const crest = 1 - Math.sqrt(wave * wave + 0.03)
        h += crest * crest * dunas * (1 - mesa) + mesa * (mesetas + dx * 0.6)
      }

      if (montanas > 0) {
        const edge = borderDistance(x + dx * 9, y + dy * 9, bases)
        // Sierra de anchura irregular y un cordón de montes en los bordes.
        const vary = base(x / 23 + 7.3, y / 23 - 5.1)
        const half = ridgeHalf * (1 + vary * 0.38)
        const range = 1 - smoothstep(half * 0.3, half, edge)
        const border = Math.max(Math.abs(x - size / 2), Math.abs(y - size / 2)) - size / 2
        const rim = smoothstep(-9 + vary * 7, 1 + vary * 3, border)
        const mass = Math.max(range, rim * 0.55)
        if (mass > 0) {
          let open = 1
          for (const p of passes) {
            const d = segmentDistance(x + dy * 5, y + dx * 5, p.ax, p.ay, p.bx, p.by) + vary * 1.8
            open = Math.min(open, smoothstep(p.half, p.half + 5.5, d))
          }
          const crag = 1 - Math.abs(fbm(hills, wx / 17, wy / 17, 3))
          h += mass * open * (montanas + crag * crag * 5)
        }
      }

      // Las bases se levantan un poco para que el agua no las rodee.
      for (const b of bases) {
        const d2 = ((x - b.x) * (x - b.x) + (y - b.y) * (y - b.y)) / 784
        if (d2 < 1) h += (1 - d2) * (1 - d2) * 1.3
      }
      out[y * n + x] = h
    }
  }
  return out
}

/** Reparte el agua en las zonas más bajas y deja su superficie en la cota 0. */
export function settleWater(heights: Float32Array, size: number, bases: Base[], share: number): boolean {
  const n = size + 1
  const hasWater = share > 0.004
  if (!hasWater) {
    let low = Infinity
    for (const h of heights) low = Math.min(low, h)
    for (let i = 0; i < heights.length; i++) heights[i] = heights[i]! - low + 0.6
    return false
  }

  const sample: number[] = []
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const near = bases.some((b) => (x - b.x) * (x - b.x) + (y - b.y) * (y - b.y) < 225)
      if (!near) sample.push(heights[y * n + x]!)
    }
  }
  const sorted = Float32Array.from(sample).sort()
  const level = sorted[Math.min(sorted.length - 1, Math.floor(share * sorted.length))]!

  for (let i = 0; i < heights.length; i++) {
    const h = heights[i]! - level
    // Orillas más tendidas: cerca del agua la pendiente se suaviza.
    const k = Math.min(Math.abs(h) / 1.4, 1)
    heights[i] = Math.max(h * (0.42 + 0.58 * k), -3.2)
  }
  return true
}

/** Deja llano el terreno de cada base. */
export function flattenBases(heights: Float32Array, size: number, bases: Base[]): void {
  const n = size + 1
  for (const b of bases) {
    let sum = 0
    let count = 0
    const r = BASE_BLEND_RADIUS
    for (let y = Math.max(0, b.y - r); y <= Math.min(size, b.y + r); y++) {
      for (let x = Math.max(0, b.x - r); x <= Math.min(size, b.x + r); x++) {
        const d2 = (x - b.x) * (x - b.x) + (y - b.y) * (y - b.y)
        if (d2 > BASE_FLAT_RADIUS * BASE_FLAT_RADIUS) continue
        sum += heights[y * n + x]!
        count++
      }
    }
    const level = clamp(sum / count, 0.8, 3.5)
    for (let y = Math.max(0, b.y - r); y <= Math.min(size, b.y + r); y++) {
      for (let x = Math.max(0, b.x - r); x <= Math.min(size, b.x + r); x++) {
        const d = Math.sqrt((x - b.x) * (x - b.x) + (y - b.y) * (y - b.y))
        const i = y * n + x
        heights[i] = lerp(level, heights[i]!, smoothstep(BASE_FLAT_RADIUS, BASE_BLEND_RADIUS, d))
      }
    }
  }
}

/** Diferencia de altura entre las esquinas de una casilla. */
export function tileSlope(heights: Float32Array, size: number, x: number, y: number): number {
  const n = size + 1
  const a = heights[y * n + x]!
  const b = heights[y * n + x + 1]!
  const c = heights[(y + 1) * n + x]!
  const d = heights[(y + 1) * n + x + 1]!
  return Math.max(a, b, c, d) - Math.min(a, b, c, d)
}

export function tileHeight(heights: Float32Array, size: number, x: number, y: number): number {
  const n = size + 1
  const i = y * n + x
  return (heights[i]! + heights[i + 1]! + heights[i + n]! + heights[i + n + 1]!) / 4
}
