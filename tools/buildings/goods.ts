import { Vector3, type BufferGeometry } from 'three/webgpu'
import type { Fire } from '../../src/render/buildings/building-file.ts'
import { createRng } from '../../src/sim/random.ts'
import { solid, type Paint, type Ring, type Shape } from '../../src/render/shape.ts'
import { CLOTH, DARK_STONE, DARK_WOOD, GOLD, IRON, PLANK, STRAW, TRIM, WOOD } from '../../src/render/tones.ts'
import { createHorse } from '../units/horse.ts'
import { KIND } from '../units/paint.ts'
import { soupOf, type Soup } from './kit.ts'
import { canopy } from './masonry.ts'
import { beam, block, v, wheel } from './timber.ts'

/** Lo que se pone alrededor de los edificios: vasijas, dianas, braseros, árboles y animales. */

const CLAY = solid('#bf7446')
const LEAF = solid('#5d8a3c')
const DARK_LEAF = solid('#3f6b3a')
const TRUNK = solid('#8a6a4a')
const FRUIT = [solid('#c4513a'), solid('#e2a93f'), solid('#7f9f42')] as const

const disc = (y: number, r: number, x: number, z: number): Ring => ({ center: v(x, y, z), u: v(r, 0, 0), v: v(0, 0, r) })

/** Ánfora o tinaja, con una banda pintada si se pide. */
export function amphora(s: Shape, x: number, y: number, z: number, size = 1, band: Paint | null = null, clay: Paint = CLAY): void {
  const rings = ([[0, 0.05], [0.14, 0.12], [0.27, 0.13], [0.38, 0.07], [0.44, 0.055], [0.47, 0.08]] as const).map(([up, r]) => disc(y + up * size, r * size, x, z))
  s.loft(rings, 7, (ring) => (band && ring === 1 ? band : clay), (p) => (p.y > y + 0.3 * size ? 1.08 : 0.95))
}

/** Un caballo parado, con el pelaje ya elegido y la manta del color del bando. */
export function horse(coat: readonly [number, number, number]): Soup {
  return createHorse().flatMap(({ geometry }) =>
    soupOf(geometry as BufferGeometry).map(({ p, color, team }) => {
      const kind = Math.round(team * 8)
      return { p, team: kind === KIND.primary ? CLOTH.mask : kind === KIND.secondary ? TRIM.mask : 0, color: kind === KIND.coat ? (color.map((c, k) => c * coat[k]!) as [number, number, number]) : color }
    }),
  )
}

/** Pie de hierro para un fuego. `y` es la altura de la llama. */
export function brazier(s: Shape, [x, y, z]: Fire, foot = 0): void {
  for (let k = 0; k < 3; k++) {
    const a = k * 2.094 + 0.5
    s.tube(v(x + Math.cos(a) * 0.17, foot, z + Math.sin(a) * 0.17), v(x + Math.cos(a) * 0.08, y - 0.1, z + Math.sin(a) * 0.08), 0.026, 0.026, 4, IRON)
  }
  s.tube(v(x, y - 0.16, z), v(x, y, z), 0.07, 0.19, 7, IRON)
}

/** Antorcha clavada en el suelo. */
export function torch(s: Shape, [x, y, z]: Fire): void {
  s.tube(v(x, 0, z), v(x, y - 0.12, z), 0.032, 0.028, 5, DARK_WOOD)
  s.tube(v(x, y - 0.16, z), v(x, y, z), 0.04, 0.085, 6, IRON)
}

/** Diana de paja con los colores del bando, sobre un trípode. Mira hacia `turn`. */
export function target(s: Shape, x: number, z: number, turn: number, size = 0.4): void {
  const out = v(Math.sin(turn), 0.18, Math.cos(turn)).normalize()
  const side = new Vector3(0, 1, 0).cross(out).normalize()
  const up = new Vector3().crossVectors(out, side)
  const center = v(x, size + 0.28, z)
  const n = 10
  const rim = (k: number, r: number, front: number) => center.clone().addScaledVector(side, Math.cos((k / n) * Math.PI * 2) * r).addScaledVector(up, Math.sin((k / n) * Math.PI * 2) * r).addScaledVector(out, front)
  const bands = ([[1, STRAW], [0.78, CLOTH], [0.52, TRIM], [0.24, GOLD]] as const).map(([r, paint]) => [r * size, paint] as const)
  for (let k = 0; k < n; k++) {
    bands.forEach(([r, paint], b) => {
      const inner = bands[b + 1]?.[0] ?? 0
      const front = 0.06 + b * 0.004
      if (inner) s.quad(rim(k, r, front), rim(k + 1, r, front), rim(k + 1, inner, front), rim(k, inner, front), paint)
      else s.tri(rim(k, r, front), rim(k + 1, r, front), center.clone().addScaledVector(out, front), paint)
    })
    s.quad(rim(k, size, -0.06), rim(k + 1, size, -0.06), rim(k + 1, size, 0.06), rim(k, size, 0.06), STRAW, () => 0.8)
    s.tri(rim(k + 1, size, -0.06), rim(k, size, -0.06), center.clone().addScaledVector(out, -0.06), STRAW, () => 0.7)
  }
  const back = center.clone().addScaledVector(out, -0.09)
  for (const dx of [-0.7, 0.7]) beam(s, center.clone().addScaledVector(side, dx * size).setY(0), back.clone().add(v(0, size * 0.7, 0)), 0.035)
  beam(s, center.clone().addScaledVector(out, -size * 1.3).setY(0), back.clone().add(v(0, size * 0.7, 0)), 0.035)
}

/** Muñeco para entrenar, con escudo del bando. */
export function dummy(s: Shape, x: number, z: number, helmet: Paint = IRON): void {
  beam(s, v(x, 0, z), v(x, 0.95, z), 0.055)
  beam(s, v(x - 0.3, 0.68, z), v(x + 0.3, 0.68, z), 0.045)
  s.tube(v(x, 0.36, z), v(x, 0.82, z), 0.15, 0.13, 6, STRAW)
  s.blob(v(x, 0.95, z), v(0.13, 0.15, 0.13), 1, 0.04, createRng('muñeco'), helmet)
  s.tube(v(x + 0.3, 0.66, z - 0.02), v(x + 0.3, 0.66, z + 0.05), 0.19, 0.19, 8, CLOTH)
  s.tube(v(x + 0.3, 0.66, z + 0.05), v(x + 0.3, 0.66, z + 0.09), 0.07, 0.05, 6, TRIM)
}

/** Lanzas y espadas apoyadas en un caballete. */
export function weapons(s: Shape, x: number, z: number, wide = 0.9): void {
  for (const side of [-1, 1]) beam(s, v(x + (side * wide) / 2, 0, z), v(x + (side * wide) / 2, 0.55, z), 0.05)
  beam(s, v(x - wide / 2 - 0.06, 0.5, z), v(x + wide / 2 + 0.06, 0.5, z), 0.045)
  for (let k = 0; k < 5; k++) {
    const at = x - wide / 2 + (wide * (k + 0.6)) / 5.2
    const high = k % 2 ? 0.86 : 1.12
    beam(s, v(at, 0, z + 0.22), v(at, high, z - 0.12), 0.022, k % 2 ? IRON : PLANK)
    s.tube(v(at, high, z - 0.12), v(at, high + 0.17, z - 0.18), 0.05, 0, 4, IRON)
  }
}

/** Cajón con pepitas de oro. */
export function goldBox(s: Shape, x: number, z: number, turn = 0): void {
  const [c, k] = [Math.cos(turn), Math.sin(turn)]
  block(s, { x, y: 0, z, w: 0.72, h: 0.28, d: 0.5 }, WOOD, turn)
  const rng = createRng('pepitas')
  for (let n = 0; n < 12; n++) {
    const [a, b] = [-0.24 + (n % 4) * 0.16 + rng.range(-0.03, 0.03), -0.13 + Math.floor(n / 4) * 0.13]
    s.blob(v(x + a * c + b * k, 0.31 + rng.range(0, 0.06), z - a * k + b * c), v(0.11, 0.11, 0.1), 0, 0.2, rng, GOLD)
  }
}

/** Una catapulta a medio montar, con ruedas y bolas de piedra al lado. */
export function catapultFrame(s: Shape, x: number, z: number): void {
  const at = (dx: number, y: number, dz: number) => v(x + dx, y, z + dz)
  for (const dx of [-0.4, 0.4]) {
    beam(s, at(dx, 0.34, -0.8), at(dx, 0.34, 0.8), 0.075)
    beam(s, at(dx, 0.34, 0.25), at(dx, 1.05, -0.08), 0.06)
    beam(s, at(dx, 0.34, -0.45), at(dx, 1.05, -0.08), 0.06)
  }
  for (const dz of [-0.7, 0.7]) beam(s, at(-0.47, 0.34, dz), at(0.47, 0.34, dz), 0.07)
  beam(s, at(-0.47, 1.05, -0.08), at(0.47, 1.05, -0.08), 0.07, DARK_WOOD)
  beam(s, at(0, 0.4, 0.6), at(0, 1.5, -0.5), 0.055, PLANK)
  s.blob(at(0, 1.52, -0.54), v(0.17, 0.1, 0.17), 1, 0.05, createRng('cuenco'), DARK_WOOD)
  wheel(s, at(0.56, 0.34, -0.6), 0.34, 0.09)
  wheel(s, at(0.56, 0.34, 0.6), 0.34, 0.09)
  wheel(s, at(-0.52, 0.34, -0.6), 0.34, 0.09)
}

/** Montón de bolas de piedra. */
export function balls(s: Shape, x: number, z: number, paint: Paint = DARK_STONE): void {
  for (const [dx, y, dz] of [[0.13, 0.13, 0], [-0.13, 0.13, -0.08], [0, 0.13, 0.2], [0, 0.34, 0.04]] as const) s.blob(v(x + dx, y, z + dz), v(0.145, 0.14, 0.145), 1, 0.08, createRng(`bola-${dx}-${y}`), paint)
}

/** Ciprés: estrecho y en punta. */
export function cypress(s: Shape, x: number, z: number, tall: number, wide = 0.24): void {
  s.tube(v(x, 0, z), v(x, 0.25, z), 0.06, 0.05, 5, TRUNK)
  const rings = ([[0.12, 0.55], [0.3, 1], [0.55, 0.86], [0.8, 0.5], [1, 0.04]] as const).map(([up, r]) => disc(up * tall, r * wide, x, z))
  s.loft(rings, 7, DARK_LEAF, (p) => 0.85 + (p.y / tall) * 0.4)
}

/** Mata redonda, para setos y patios. */
export function bush(s: Shape, x: number, z: number, size = 0.2, paint: Paint = LEAF): void {
  s.blob(v(x, size * 0.75, z), v(size, size * 0.85, size), 1, 0.12, createRng(`mata-${x}-${z}`), paint, (p) => 0.8 + p.y * 0.6)
}

/** Palmera de tronco algo curvo. */
export function palm(s: Shape, x: number, z: number, tall: number, lean = 0.2, seed = 'palmera'): void {
  const rng = createRng(seed)
  const at = (t: number) => v(x + lean * t * t, tall * t, z)
  for (let k = 0; k < 5; k++) s.tube(at(k / 5), at((k + 1) / 5), 0.085 - k * 0.006, 0.066 - k * 0.006, 6, TRUNK, () => (k % 2 ? 0.92 : 1.08), false)
  const top = at(1)
  const leaves = 8
  for (let k = 0; k < leaves; k++) {
    const a = (k / leaves) * Math.PI * 2 + rng.range(-0.2, 0.2)
    const long = tall * rng.range(0.32, 0.4)
    const rise = rng.range(0.1, 0.3)
    const out = v(Math.cos(a), 0, Math.sin(a))
    const across = v(-Math.sin(a), 0, Math.cos(a))
    const spine = (t: number) => top.clone().addScaledVector(out, long * t).add(v(0, long * (rise * 2.4 * t - 1.25 * t * t), 0))
    const width = (t: number) => long * 0.2 * Math.sin(Math.PI * Math.min(0.97, t * 0.8 + 0.18))
    const parts = 3
    const light = rng.range(0.85, 1.15)
    for (let p = 0; p < parts; p++) {
      const [t0, t1] = [p / parts, (p + 1) / parts]
      const [m0, m1] = [spine(t0), spine(t1)]
      for (const side of [1, -1]) {
        const edge = (t: number, m: Vector3) => m.clone().addScaledVector(across, side * width(t)).add(v(0, -width(t) * 0.55, 0))
        const [e0, e1] = [edge(t0, m0), edge(t1, m1)]
        const [q0, q1, q2, q3] = side > 0 ? [e0, m0, m1, e1] : [m0, e0, e1, m1]
        s.quad(q0!, q1!, q2!, q3!, LEAF, () => light * (side > 0 ? 1 : 0.88))
        s.quad(q1!, q0!, q3!, q2!, DARK_LEAF, () => light * 0.8)
      }
    }
  }
  for (let k = 0; k < 4; k++) s.blob(top.clone().add(v(Math.cos(k * 1.6) * 0.09, -0.08, Math.sin(k * 1.6) * 0.09)), v(0.06, 0.07, 0.06), 0, 0.1, rng, CLAY)
}

/** Puesto de mercado: un toldo con los dos colores y, delante, una mesa con cestas de fruta. */
export function stall(s: Shape, x: number, z: number, wide = 1.1): void {
  const half = wide / 2
  for (const side of [-1, 1]) {
    beam(s, v(x + side * (half - 0.07), 0, z + 0.3), v(x + side * (half - 0.07), 0.98, z + 0.3), 0.032)
    beam(s, v(x + side * (half - 0.07), 0, z - 0.42), v(x + side * (half - 0.07), 1.22, z - 0.42), 0.032)
    block(s, { x: x + side * (half - 0.14), y: 0, z: z + 0.5, w: 0.07, h: 0.32, d: 0.3 }, WOOD)
  }
  canopy(s, [v(x - half, 0.96, z + 0.38), v(x + half, 0.96, z + 0.38), v(x + half, 1.24, z - 0.5), v(x - half, 1.24, z - 0.5)], 6, 0.05)
  block(s, { x, y: 0.32, z: z + 0.5, w: wide - 0.08, h: 0.06, d: 0.36 }, PLANK)
  for (const [k, paint] of FRUIT.entries()) {
    const at = x + (k - 1) * (wide / 3.3)
    s.tube(v(at, 0.38, z + 0.5), v(at, 0.46, z + 0.5), 0.1, 0.14, 7, STRAW)
    s.blob(v(at, 0.47, z + 0.5), v(0.115, 0.08, 0.115), 0, 0.15, createRng(`fruta-${k}`), paint)
  }
}

/** Escalera de mano. */
export function ladder(s: Shape, from: Vector3, to: Vector3, wide = 0.26): void {
  const across = new Vector3().subVectors(to, from).cross(v(0, 1, 0)).normalize().multiplyScalar(wide / 2)
  for (const side of [-1, 1]) beam(s, from.clone().addScaledVector(across, side), to.clone().addScaledVector(across, side), 0.028)
  const rungs = Math.round(from.distanceTo(to) / 0.2)
  for (let k = 1; k < rungs; k++) {
    const p = from.clone().lerp(to, k / rungs)
    beam(s, p.clone().add(across), p.clone().sub(across), 0.02, PLANK)
  }
}
