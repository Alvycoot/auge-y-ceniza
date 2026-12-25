import { Vector3 } from 'three/webgpu'
import { Shape, solid, tinted, type Paint } from '../../src/render/shape.ts'
import { DARK_WOOD, WOOD } from '../../src/render/tones.ts'
import { GILT, LEATHER, LINEN, STEEL, v } from './craft.ts'
import { feather } from './egyptians.ts'
import { mask } from './paint.ts'

/**
 * Lo que lleva el explorador para que se le reconozca desde lejos: un estandarte alto, distinto en
 * cada civilización, y el equipaje detrás de la silla. Tienen pocas caras a propósito, para que se
 * vean enteros a cualquier distancia sin tener que simplificarlos.
 */
const PRIMARY = tinted(mask('primary'))
const SECONDARY = tinted(mask('secondary'))
const RAVEN = solid('#221d1d')
/** Lo que se gira la tela alrededor del asta: así nunca queda de canto, ni de frente ni de perfil. */
export const YAW = 0.6

type Spot = (x: number, y: number, z: number) => Vector3

/** Clava el asta en el puño y devuelve cómo colocar lo demás: +y hacia arriba y -z hacia donde lleva el aire. */
function pole(s: Shape, grip: Vector3, top: number, tip: Paint): Spot {
  const [cos, sin] = [Math.cos(YAW), Math.sin(YAW)]
  s.tube(v(grip.x, grip.y - 0.75, grip.z), v(grip.x, grip.y + top, grip.z), 0.05, 0.04, 5, WOOD, undefined, false)
  s.tube(v(grip.x, grip.y + top - 0.04, grip.z), v(grip.x, grip.y + top + 0.36, grip.z), 0.085, 0, 4, tip)
  return (x, y, z) => v(grip.x + x * cos + z * sin, grip.y + y, grip.z - x * sin + z * cos)
}

/** Una cara y su envés, que queda algo más oscuro. */
function both(s: Shape, a: Vector3, b: Vector3, c: Vector3, paint: Paint): void {
  s.tri(a, b, c, paint, () => 1.12)
  s.tri(c, b, a, paint, () => 0.84)
}

/** Tela de varios paños. `at` da cada punto, con `u` a lo ancho y `t` hacia abajo. */
function sheet(s: Shape, columns: number, rows: number, at: (u: number, t: number) => Vector3, paint: (column: number, row: number) => Paint): void {
  for (let c = 0; c < columns; c++) {
    for (let r = 0; r < rows; r++) {
      const corner = (x: number, y: number) => at((c + x) / columns, (r + y) / rows)
      both(s, corner(0, 1), corner(1, 1), corner(1, 0), paint(c, r))
      both(s, corner(0, 1), corner(1, 0), corner(0, 0), paint(c, r))
    }
  }
}

/** Vexilo romano: una tela cuadrada que cuelga de un travesaño, con un disco y flecos dorados. */
export function vexillum(grip: Vector3): Shape {
  const s = new Shape()
  const at = pole(s, grip, 2.95, GILT)
  const [wide, tall, high] = [1.36, 1.12, 2.82]
  s.tube(at(-wide / 2 - 0.1, high, 0.05), at(wide / 2 + 0.1, high, 0.05), 0.045, 0.045, 4, DARK_WOOD)
  // Cuelga casi recta: la cámara mira desde arriba, y con más vuelo se vería de canto por delante.
  const cloth = (u: number, t: number, out = 0) => at((u - 0.5) * wide, high - t * tall, 0.08 + out - 0.08 * t * t - 0.1 * Math.sin(Math.PI * u) * t)
  sheet(s, 3, 3, cloth, (_, r) => (r === 2 ? SECONDARY : PRIMARY))
  sheet(s, 3, 1, (u, t) => cloth(u, 1 + t * 0.14), () => GILT)
  for (const out of [0.035, -0.035]) {
    const rim = (k: number) => cloth(0.5 + 0.17 * Math.cos((k / 6) * Math.PI * 2), 0.36 + 0.2 * Math.sin((k / 6) * Math.PI * 2), out)
    for (let k = 0; k < 6; k++) s.tri(cloth(0.5, 0.36, out), rim(out > 0 ? k + 1 : k), rim(out > 0 ? k : k + 1), GILT, () => (out > 0 ? 1.15 : 0.95))
  }
  return s
}

/** Enseña vikinga del cuervo: un cuarto de círculo que ondea hacia atrás, con borlas en el canto. */
export function ravenBanner(grip: Vector3): Shape {
  const s = new Shape()
  const at = pole(s, grip, 2.95, STEEL)
  const cloth = (u: number, t: number, out = 0) => at(0.13 * Math.sin(u * 6) * Math.min(1, u * 3) + out, 2.86 - 0.06 * u - t * 1.3 * Math.sqrt(1 - (u * 0.96) ** 2), -0.03 - u * 1.5)
  sheet(s, 4, 2, (u, t) => cloth(u, t * 0.76), () => PRIMARY)
  sheet(s, 4, 1, (u, t) => cloth(u, 0.76 + t * 0.24), () => SECONDARY)
  // Borlas a lo largo de la curva.
  for (let k = 1; k <= 4; k++) {
    const from = cloth(k / 4.3, 1)
    s.tube(from, from.clone().add(v(0, -0.24, 0)), 0.05, 0, 3, LINEN)
  }
  // El cuervo, con las alas abiertas, pegado a las dos caras.
  const bird = [[[0.08, 0.36], [0.24, 0.46], [0.2, 0.2]], [[0.24, 0.46], [0.56, 0.1], [0.2, 0.2]], [[0.2, 0.36], [0.34, 0.72], [0.4, 0.3]]] as const
  for (const out of [-0.035, 0.035]) {
    for (const corners of bird) {
      const [a, b, c] = corners.map(([u, t]) => cloth(u, t, out)) as [Vector3, Vector3, Vector3]
      both(s, a, b, c, RAVEN)
    }
  }
  return s
}

/** Abanico egipcio de plumas en lo alto de un asta, con dos cintas que ondean hacia atrás. */
export function fanStandard(grip: Vector3): Shape {
  const s = new Shape()
  const at = pole(s, grip, 2.1, GILT)
  s.tube(at(0, 1.96, 0), at(0, 2.3, 0), 0.08, 0.26, 5, GILT)
  // Las plumas van unidas hasta cerca de la punta y con el nervio hacia fuera, como un fuelle.
  const count = 7
  const spread = 1.5
  const point = (k: number, r: number, out = 0) => {
    const a = ((k / count) * 2 - 1) * spread
    return at(Math.sin(a) * r, 2.16 + Math.cos(a) * r, out - 0.14 * r * r)
  }
  for (let k = 0; k < count; k++) {
    const [left, right, rib, tip] = [point(k, 0.78), point(k + 1, 0.78), point(k + 0.5, 0.84, 0.13), point(k + 0.5, 1.14)]
    both(s, point(k, 0.1), rib, left, PRIMARY)
    both(s, point(k + 1, 0.1), right, rib, PRIMARY)
    both(s, left, rib, tip, SECONDARY)
    both(s, rib, right, tip, SECONDARY)
  }
  for (const side of [-1, 1]) {
    const ribbon = (u: number, t: number) => at(side * (0.06 + 0.16 * u) + 0.08 * Math.sin(u * 7 + side), 2 - u * 0.5 - t * 0.22, -0.04 - u * 1.15)
    sheet(s, 3, 1, ribbon, () => (side > 0 ? PRIMARY : SECONDARY))
  }
  return s
}

/** Manta enrollada y dos alforjas, detrás de la silla. Va fijo al lomo del caballo. */
export function baggage(): Shape {
  const s = new Shape()
  const [y, z] = [1.47, -0.52]
  s.tube(v(-0.46, y, z), v(0.46, y, z), 0.145, 0.145, 8, SECONDARY, (p) => 0.85 + 0.5 * (p.y - y + 0.1))
  for (const x of [-0.24, 0.24]) s.tube(v(x - 0.035, y, z), v(x + 0.035, y, z), 0.158, 0.158, 8, LEATHER, () => 1.15)
  for (const side of [-1, 1]) {
    s.box(v(side * 0.46, 0.98, z), v(0.17, 0.4, 0.42), LEATHER, 0, 0.94, () => 1.25)
    s.box(v(side * 0.475, 1.13, z), v(0.19, 0.16, 0.46), LEATHER, 0, 0.96, () => 0.95)
  }
  return s
}

/** Dos plumas de pie en la diadema. */
export function browFeather(): Shape {
  const s = new Shape()
  feather(s, v(0.18, 1.92, 0.42), 0.95, LINEN)
  feather(s, v(0.1, 1.92, 0.46), 0.8, PRIMARY)
  return s
}
