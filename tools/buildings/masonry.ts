import { Vector3 } from 'three/webgpu'
import { createRng, type Rng } from '../../src/sim/random.ts'
import { even, type Paint, type Shape } from '../../src/render/shape.ts'
import { CLOTH, DARK_WOOD, SHADE, TRIM } from '../../src/render/tones.ts'
import { beam, block, v, type Box } from './timber.ts'

/** Cantería y tejados: columnas, arcos, escaleras, tejas, tablillas y almenas. */

/** Un paño de tejado: `a` y `b` son el alero, `c` y `d` lo alto, vistos desde fuera de izquierda a derecha. */
export type Pane = readonly [a: Vector3, b: Vector3, c: Vector3, d: Vector3]

const between = (a: Vector3, b: Vector3, t: number) => a.clone().lerp(b, t)
const above = (p: Vector3, n: Vector3, by: number) => p.clone().addScaledVector(n, by)
/** Hacia dónde mira un paño. */
const facing = ([a, b, c, d]: Pane) => new Vector3().subVectors(b, a).cross(new Vector3().subVectors(between(d, c, 0.5), a)).normalize()

/** Tejas romanas: canales lisas y, entre ellas, una fila de cobijas en relieve. */
export function tiles(s: Shape, pane: Pane, ribs: number, rng: Rng, paint: Paint = CLOTH): void {
  const [a, b, c, d] = pane
  const n = facing(pane)
  const thick = 0.05
  s.quad(b, a, d, c, DARK_WOOD)
  s.quad(a, b, above(b, n, thick), above(a, n, thick), paint, () => 0.7)
  s.quad(b, c, above(c, n, thick), above(b, n, thick), paint, () => 0.8)
  s.quad(d, a, above(a, n, thick), above(d, n, thick), paint, () => 0.8)
  const low = (k: number, up = thick) => above(between(a, b, Math.min(1, Math.max(0, k / ribs))), n, up)
  const top = (k: number, up = thick) => above(between(d, c, Math.min(1, Math.max(0, k / ribs))), n, up)
  for (let k = 0; k < ribs; k++) {
    const light = rng.range(0.84, 1)
    s.quad(low(k), low(k + 1), top(k + 1), top(k), paint, () => light)
  }
  for (let k = 0; k <= ribs; k++) {
    const light = rng.range(0.98, 1.16)
    const high = thick + 0.055
    s.quad(low(k - 0.21), low(k, high), top(k, high), top(k - 0.21), paint, () => light * 0.94)
    s.quad(low(k, high), low(k + 0.21), top(k + 0.21), top(k, high), paint, () => light * 1.05)
    s.tri(low(k - 0.21), low(k + 0.21), low(k, high), paint, () => light * 0.72)
  }
}

/** Tablillas de madera: hileras que se montan unas sobre otras. El color puede cambiar de una a otra. */
export function shingles(s: Shape, pane: Pane, rows: number, rng: Rng, paintOf: (row: number) => Paint = () => CLOTH, lift = 0.055): void {
  const [a, b, c, d] = pane
  const n = facing(pane)
  s.quad(b, a, d, c, DARK_WOOD)
  for (let r = 0; r < rows; r++) {
    const [l0, r0, r1, l1] = [between(a, d, r / rows), between(b, c, r / rows), between(b, c, (r + 1) / rows), between(a, d, (r + 1) / rows)]
    const light = rng.range(0.84, 1.14)
    const paint = paintOf(r)
    const [p, q] = [above(l0, n, lift), above(r0, n, lift)]
    s.quad(p, q, above(r1, n, 0.012), above(l1, n, 0.012), paint, () => light)
    s.quad(l0, r0, q, p, paint, () => light * 0.62)
    s.tri(r0, r1, q, paint, () => light * 0.75)
    s.tri(l1, l0, p, paint, () => light * 0.75)
  }
}

export interface GableOptions {
  /** Lo que vuela por los cuatro lados. */
  over?: number
  ribs?: number
  seed?: string
  /** La cumbrera, a lo largo de X o de Z. */
  along?: 'x' | 'z'
  ridge?: Paint
  /** Las tablas o molduras de los hastiales. */
  edge?: Paint
}

/** Tejado de tejas a dos aguas. `h` es lo que sube desde `y`. */
export function tiledGable(s: Shape, { x, y, z, w, h, d }: Box, { over = 0.16, ribs = 9, seed = 'tejas', along = 'x', ridge = TRIM, edge = DARK_WOOD }: GableOptions = {}): void {
  const rng = createRng(seed)
  const [long, deep] = along === 'x' ? [w / 2 + over, d / 2] : [d / 2 + over, w / 2]
  const reach = deep + over
  const low = y - (h * over) / deep
  // `u` corre por la cumbrera y `t` cruza de un alero al otro.
  const at = (u: number, up: number, t: number) => (along === 'x' ? v(x + u, up, z + t) : v(x + t, up, z - u))
  tiles(s, [at(-long, low, reach), at(long, low, reach), at(long, y + h, 0), at(-long, y + h, 0)], ribs, rng)
  tiles(s, [at(long, low, -reach), at(-long, low, -reach), at(-long, y + h, 0), at(long, y + h, 0)], ribs, rng)
  s.tube(at(-long - 0.03, y + h + 0.06, 0), at(long + 0.03, y + h + 0.06, 0), 0.085, 0.085, 5, ridge)
  for (const end of [-long, long]) for (const side of [-1, 1]) beam(s, at(end, low - 0.01, side * reach), at(end, y + h, 0), 0.055, edge)
}

/** Los dos triángulos de pared que cierran un tejado a dos aguas. */
export function gableWalls(s: Shape, { x, y, z, w, h, d }: Box, paint: Paint, along: 'x' | 'z' = 'x'): void {
  if (along === 'x') {
    s.tri(v(x + w / 2, y, z + d / 2), v(x + w / 2, y, z - d / 2), v(x + w / 2, y + h, z), paint)
    s.tri(v(x - w / 2, y, z - d / 2), v(x - w / 2, y, z + d / 2), v(x - w / 2, y + h, z), paint)
  } else {
    s.tri(v(x - w / 2, y, z + d / 2), v(x + w / 2, y, z + d / 2), v(x, y + h, z + d / 2), paint)
    s.tri(v(x + w / 2, y, z - d / 2), v(x - w / 2, y, z - d / 2), v(x, y + h, z - d / 2), paint)
  }
}

/** Tejado a cuatro aguas que acaba en punta, de tejas o de tablillas. */
export function hip(s: Shape, { x, y, z, w, h, d }: Box, { over = 0.14, ribs = 5, rows = 0, seed = 'punta', tip = TRIM, band = -1 }: { over?: number; ribs?: number; rows?: number; seed?: string; tip?: Paint; band?: number } = {}): void {
  const rng = createRng(seed)
  const low = y - (h * over) / (Math.min(w, d) / 2)
  const [rx, rz] = [w / 2 + over, d / 2 + over]
  const peak = v(x, y + h, z)
  const corners = [v(x - rx, low, z + rz), v(x + rx, low, z + rz), v(x + rx, low, z - rz), v(x - rx, low, z - rz)]
  corners.forEach((corner, k) => {
    const pane: Pane = [corner, corners[(k + 1) % 4]!, peak, peak]
    if (rows) shingles(s, pane, rows, rng, (row) => (row === band ? TRIM : CLOTH))
    else tiles(s, pane, ribs, rng)
    s.tube(corner.clone().add(v(0, 0.05, 0)), peak.clone().add(v(0, 0.05, 0)), 0.05, 0.04, 4, rows ? DARK_WOOD : CLOTH, () => 1.1, false)
  })
  s.tube(peak, peak.clone().add(v(0, 0.24, 0)), 0.07, 0.02, 5, tip)
}

/** Columna con basa y capitel. `h` incluye las dos cosas. */
export function column(s: Shape, x: number, y: number, z: number, h: number, r: number, paint: Paint, trim: Paint = paint, sides = 7): void {
  const [foot, head] = [r * 0.7, r * 1.1]
  block(s, { x, y, z, w: r * 2.9, h: foot, d: r * 2.9 }, trim)
  s.tube(v(x, y + foot, z), v(x, y + h - head, z), r, r * 0.84, sides, paint, even, false)
  s.tube(v(x, y + h - head, z), v(x, y + h - head * 0.4, z), r * 0.86, r * 1.3, sides, trim, even, false)
  block(s, { x, y: y + h - head * 0.4, z, w: r * 2.9, h: head * 0.4, d: r * 2.9 }, trim)
}

/** Hueco con arco de medio punto en una pared que mira al sur, con su marco de dovelas. `h` llega a la clave. */
export function arch(s: Shape, { x, y, z, w, h }: Omit<Box, 'd'>, frame: Paint, { thick = 0.1, out = 0.06, hole = SHADE, sides = 6 }: { thick?: number; out?: number; hole?: Paint; sides?: number } = {}): void {
  const r = w / 2
  const spring = y + h - r
  const rim = (k: number, size: number, front: number) => {
    const a = Math.PI - (k / sides) * Math.PI
    return v(x + Math.cos(a) * size, spring + Math.sin(a) * size, z + front)
  }
  s.quad(v(x - r, y, z + 0.012), v(x + r, y, z + 0.012), v(x + r, spring, z + 0.012), v(x - r, spring, z + 0.012), hole)
  for (let k = 0; k < sides; k++) {
    s.tri(rim(k + 1, r, 0.012), rim(k, r, 0.012), v(x, spring, z + 0.012), hole)
    const light = k % 2 ? 0.92 : 1.05
    s.quad(rim(k, r, out), rim(k + 1, r, out), rim(k + 1, r + thick, out), rim(k, r + thick, out), frame, () => light)
    s.quad(rim(k, r + thick, out), rim(k + 1, r + thick, out), rim(k + 1, r + thick, 0), rim(k, r + thick, 0), frame, () => light * 1.05)
    s.quad(rim(k, r, 0), rim(k + 1, r, 0), rim(k + 1, r, out), rim(k, r, out), frame, () => light * 0.7)
  }
  for (const side of [-1, 1]) block(s, { x: x + side * (r + thick / 2), y, z: z + out / 2, w: thick, h: spring - y, d: out }, frame)
}

/** Escalinata que baja hacia el sur desde `z`. */
export function steps(s: Shape, { x, y, z, w }: Pick<Box, 'x' | 'y' | 'z' | 'w'>, count: number, rise: number, run: number, paints: readonly [Paint, Paint]): void {
  for (let k = 0; k < count; k++) block(s, { x, y, z: z + run * (k + 0.5), w, h: rise * (count - k), d: run }, paints[k % 2]!)
}

/** Almenas alrededor de lo alto de un bloque. */
export function merlons(s: Shape, { x, y, z, w, d }: Omit<Box, 'h'>, paint: Paint, { size = 0.2, tall = 0.2, thick = 0.12, gap = 1 }: { size?: number; tall?: number; thick?: number; gap?: number } = {}): void {
  const row = (long: number, place: (u: number) => [number, number], across: boolean) => {
    const n = Math.max(2, Math.round((long + size * gap) / (size * (1 + gap))))
    for (let k = 0; k < n; k++) {
      const [px, pz] = place(-long / 2 + size / 2 + ((long - size) * k) / (n - 1))
      block(s, { x: px, y, z: pz, w: across ? thick : size, h: tall, d: across ? size : thick }, paint)
    }
  }
  for (const side of [-1, 1]) {
    row(w, (u) => [x + u, z + side * (d / 2 - thick / 2)], false)
    row(d, (u) => [x + side * (w / 2 - thick / 2), z + u], true)
  }
}

/** Muro que rodea un patio, con un hueco en el lado sur. */
export function rampart(s: Shape, { x, y, z, w, h, d }: Box, gate: number, thick: number, paint: Paint, taper = 1): void {
  block(s, { x, y, z: z - d / 2 + thick / 2, w, h, d: thick }, paint, 0, taper)
  for (const side of [-1, 1]) {
    block(s, { x: x + side * (w / 2 - thick / 2), y, z, w: thick, h, d }, paint, 0, taper)
    const wing = (w - gate) / 2
    block(s, { x: x + side * (gate / 2 + wing / 2), y, z: z + d / 2 - thick / 2, w: wing, h, d: thick }, paint, 0, taper)
  }
}

/** Toldo de listas de los dos colores del bando, algo combado. Las esquinas, como en un paño de tejado. */
export function canopy(s: Shape, [a, b, c, d]: Pane, stripes: number, sag = 0.08, paints: readonly [Paint, Paint] = [CLOTH, TRIM]): void {
  const folds = 3
  const at = (u: number, t: number) => between(between(a, b, u), between(d, c, u), t).add(v(0, -sag * Math.sin(Math.PI * t) - sag * 0.5 * Math.sin(Math.PI * u), 0))
  for (let k = 0; k < stripes; k++) {
    const [u0, u1] = [k / stripes, (k + 1) / stripes]
    for (let f = 0; f < folds; f++) {
      const [t0, t1] = [f / folds, (f + 1) / folds]
      const light = 0.92 + ((k + f) % 3) * 0.06
      s.quad(at(u0, t0), at(u1, t0), at(u1, t1), at(u0, t1), paints[k % 2]!, () => light)
      s.quad(at(u1, t0), at(u0, t0), at(u0, t1), at(u1, t1), paints[k % 2]!, () => light * 0.6)
    }
    // Faldón que cuelga del borde.
    const [p, q] = [at(u0, 0), at(u1, 0)]
    const drop = v(0, -0.09, 0)
    s.quad(p.clone().add(drop), q.clone().add(drop), q, p, paints[k % 2]!, () => 0.86)
    s.quad(q.clone().add(drop), p.clone().add(drop), p, q, paints[k % 2]!, () => 0.55)
  }
}

/** Bandera larga colgada de un palo, que mira al sur, con una franja del segundo color. */
export function banner(s: Shape, x: number, y: number, z: number, w: number, h: number, paints: readonly [Paint, Paint] = [CLOTH, TRIM]): void {
  const [l, r] = [x - w / 2, x + w / 2]
  const strip = (from: number, to: number, paint: Paint, light: number, front = 0) => {
    s.quad(v(l, y - h * to, z + front), v(r, y - h * to, z + front), v(r, y - h * from, z + front), v(l, y - h * from, z + front), paint, () => light)
    s.quad(v(r, y - h * to, z - 0.01), v(l, y - h * to, z - 0.01), v(l, y - h * from, z - 0.01), v(r, y - h * from, z - 0.01), paint, () => light * 0.7)
  }
  beam(s, v(l - 0.05, y, z), v(r + 0.05, y, z), 0.028, DARK_WOOD)
  strip(0, 0.62, paints[0], 1)
  strip(0.62, 0.8, paints[1], 1)
  strip(0.8, 1, paints[0], 0.9)
}
