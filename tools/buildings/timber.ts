import { Vector3 } from 'three/webgpu'
import { createRng } from '../../src/sim/random.ts'
import { Shape, type Paint } from '../../src/render/shape.ts'
import { CLOTH, DARK_STONE, DARK_WOOD, EARTH, GOLD, IRON, PLANK, PLASTER, SHADE, STONE, STRAW, WOOD } from '../../src/render/tones.ts'

/** Carpintería y cantería propias, con los mismos tonos que las piezas de KayKit. */

export const v = (x: number, y: number, z: number) => new Vector3(x, y, z)

interface Box {
  x: number
  /** Altura del pie. */
  y: number
  z: number
  w: number
  h: number
  d: number
}

/** Bloque apoyado en `y`. */
export function block(s: Shape, { x, y, z, w, h, d }: Box, paint: Paint, turn = 0, taper = 1): void {
  s.box(v(x, y + h / 2, z), v(w, h, d), paint, turn, taper)
}

export function beam(s: Shape, from: Vector3, to: Vector3, thick: number, paint = WOOD): void {
  s.tube(from, to, thick, thick, 4, paint)
}

/** Paño inclinado con grueso: `a` y `b` son el alero, `c` y `d` la cumbrera, vistos desde fuera de izquierda a derecha. */
function slab(s: Shape, a: Vector3, b: Vector3, c: Vector3, d: Vector3, thick: number, top: Paint, shade: number): void {
  const n = new Vector3().subVectors(b, a).cross(new Vector3().subVectors(d, a)).normalize().multiplyScalar(thick)
  const [e, f, g, h] = [a, b, c, d].map((p) => p.clone().add(n)) as [Vector3, Vector3, Vector3, Vector3]
  s.quad(e, f, g, h, top, () => shade)
  s.quad(a, b, f, e, top, () => shade * 0.72)
  s.quad(b, c, g, f, top, () => shade * 0.8)
  s.quad(d, a, e, h, top, () => shade * 0.8)
  s.quad(b, a, d, c, DARK_WOOD)
}

/** Tejado a dos aguas, de tablas del color del bando, con la cumbrera a lo largo de X. */
export function gable(s: Shape, { x, y, z, w, h, d }: Box, { over = 0.16, boards = 9, seed = 'tejado', paint = CLOTH }: { over?: number; boards?: number; seed?: string; paint?: Paint } = {}): void {
  const rng = createRng(seed)
  const reach = d / 2 + over
  const low = y - (h * over) / (d / 2)
  const left = x - w / 2 - over
  const step = (w + over * 2) / boards
  for (const side of [1, -1]) {
    for (let k = 0; k < boards; k++) {
      const [x0, x1] = side > 0 ? [left + step * k, left + step * (k + 1)] : [left + step * (k + 1), left + step * k]
      const drop = rng.range(0, 0.06)
      slab(s, v(x0, low - drop, z + side * (reach + drop)), v(x1, low - drop, z + side * (reach + drop)), v(x1, y + h, z), v(x0, y + h, z), 0.05 + rng.range(0, 0.025), paint, rng.range(0.86, 1.14))
    }
  }
  // Vigas de los hastiales y de la cumbrera.
  for (const end of [left - 0.03, left + step * boards + 0.03]) {
    for (const side of [1, -1]) beam(s, v(end, low - 0.05, z + side * (reach + 0.03)), v(end, y + h + 0.05, z), 0.065)
  }
  beam(s, v(left - 0.1, y + h + 0.06, z), v(left + step * boards + 0.1, y + h + 0.06, z), 0.06, DARK_WOOD)
}

/** Tejadillo de tablas que baja hacia el sur. */
export function awning(s: Shape, { x0, x1, near, far, low, high }: { x0: number; x1: number; near: number; far: number; low: number; high: number }): void {
  const boards = 7
  const step = (x1 - x0) / boards
  for (let k = 0; k < boards; k++) {
    const a = x0 + step * k
    const b = a + step
    slab(s, v(a, low, near), v(b, low, near), v(b, high, far), v(a, high, far), 0.04 + (k % 2) * 0.015, k % 3 === 1 ? WOOD : PLANK, 0.92 + ((k * 3) % 5) * 0.04)
  }
}

/** Triángulo de pared que cierra el tejado por los lados. */
export function gableEnds(s: Shape, { x, y, z, w, h, d }: Box, paint = PLASTER): void {
  const [l, r] = [x - w / 2, x + w / 2]
  s.tri(v(r, y, z + d / 2), v(r, y, z - d / 2), v(r, y + h, z), paint)
  s.tri(v(l, y, z - d / 2), v(l, y, z + d / 2), v(l, y + h, z), paint)
  for (const side of [l, r]) {
    beam(s, v(side, y, z), v(side, y + h, z), 0.055)
    beam(s, v(side, y + h * 0.4, z - d * 0.3), v(side, y + h * 0.4, z + d * 0.3), 0.05)
  }
}

/** Paredes encaladas con entramado de madera a la vista. */
export function timberWalls(s: Shape, box: Box, { posts = 4, rail = 0.5 } = {}): void {
  const { x, y, z, w, h, d } = box
  block(s, box, PLASTER)
  const thick = 0.07
  for (const side of [1, -1]) {
    for (let k = 0; k <= posts; k++) beam(s, v(x - w / 2 + (w * k) / posts, y, z + side * (d / 2)), v(x - w / 2 + (w * k) / posts, y + h, z + side * (d / 2)), thick)
    for (const at of [0.03, rail, 0.97]) beam(s, v(x - w / 2, y + h * at, z + side * (d / 2)), v(x + w / 2, y + h * at, z + side * (d / 2)), thick)
    for (const at of [0.03, rail, 0.97]) beam(s, v(x + side * (w / 2), y + h * at, z - d / 2), v(x + side * (w / 2), y + h * at, z + d / 2), thick)
    beam(s, v(x + side * (w / 2), y, z), v(x + side * (w / 2), y + h, z), thick)
  }
}

/** Puerta o hueco oscuro con marco. */
export function doorway(s: Shape, x: number, y: number, z: number, w: number, h: number, leaf: Paint | null = DARK_WOOD): void {
  block(s, { x, y, z, w, h, d: 0.05 }, leaf ?? SHADE)
  for (const side of [-1, 1]) block(s, { x: x + side * (w / 2 + 0.03), y, z: z + 0.02, w: 0.09, h: h + 0.05, d: 0.09 }, WOOD)
  block(s, { x, y: y + h, z: z + 0.02, w: w + 0.24, h: 0.1, d: 0.11 }, WOOD)
}

/** Bala de paja. */
export function hay(s: Shape, x: number, y: number, z: number, turn = 0, size = 1): void {
  s.box(v(x, y + 0.15 * size, z), v(0.52 * size, 0.3 * size, 0.32 * size), STRAW, turn, 0.94, (p) => (p.y > y + 0.2 * size ? 1.12 : 0.86))
  for (const side of [-0.14, 0.14]) {
    const c = Math.cos(turn) * side * size
    const k = -Math.sin(turn) * side * size
    s.box(v(x + c, y + 0.152 * size, z + k), v(0.035 * size, 0.32 * size, 0.345 * size), DARK_WOOD, turn, 0.95)
  }
}

/** Cerca de dos travesaños. */
export function fence(s: Shape, from: Vector3, to: Vector3, posts: number, high = 0.42): void {
  for (let k = 0; k <= posts; k++) {
    const p = from.clone().lerp(to, k / posts)
    s.box(v(p.x, p.y + high / 2, p.z), v(0.085, high, 0.085), WOOD, 0.2 * k, 0.86)
  }
  for (const at of [0.42, 0.8]) beam(s, from.clone().add(v(0, high * at, 0)), to.clone().add(v(0, high * at, 0)), 0.032, PLANK)
}

/** Rueda de carro, de canto hacia X. */
export function wheel(s: Shape, center: Vector3, radius: number, thick = 0.07, turn = 0): void {
  const n = 10
  const out = v(Math.cos(turn), 0, -Math.sin(turn))
  const along = v(Math.sin(turn), 0, Math.cos(turn))
  const at = (a: number, r: number, side: number) => center.clone().addScaledVector(along, Math.cos(a) * r).add(v(0, Math.sin(a) * r, 0)).addScaledVector(out, (side * thick) / 2)
  for (let k = 0; k < n; k++) {
    const a = (k / n) * Math.PI * 2
    const b = ((k + 1) / n) * Math.PI * 2
    for (const side of [1, -1]) {
      const [p, q] = side > 0 ? [a, b] : [b, a]
      s.quad(at(q, radius, side), at(p, radius, side), at(p, radius * 0.74, side), at(q, radius * 0.74, side), WOOD)
    }
    s.quad(at(a, radius, 1), at(b, radius, 1), at(b, radius, -1), at(a, radius, -1), IRON)
    s.quad(at(b, radius * 0.74, 1), at(a, radius * 0.74, 1), at(a, radius * 0.74, -1), at(b, radius * 0.74, -1), DARK_WOOD)
  }
  for (let k = 0; k < 3; k++) {
    const a = (k / 3) * Math.PI + 0.3
    beam(s, at(a, radius * 0.8, 0), at(a + Math.PI, radius * 0.8, 0), 0.028, PLANK)
  }
  s.tube(center.clone().addScaledVector(out, -thick * 0.9), center.clone().addScaledVector(out, thick * 0.9), radius * 0.2, radius * 0.2, 6, DARK_WOOD)
}

/** Lo que sobresale el zócalo del punto más alto del terreno. */
export const FLOOR = 0.1

/** Patio de tierra con bordillo de piedra. Baja bastante para que en una ladera no quede en el aire. */
export function yard(side: number, seed: string): Shape {
  const s = new Shape()
  const rng = createRng(`patio-${seed}`)
  const half = side / 2 - 0.1
  s.quad(v(-half, 0.06, half), v(half, 0.06, half), v(half, 0.06, -half), v(-half, 0.06, -half), EARTH)
  const stones = Math.round(half * 2.6)
  const step = (half * 2) / stones
  const tone = () => (rng.next() < 0.4 ? DARK_STONE : STONE)
  /** Punto del borde: `along` corre por el lado y `out` sale hacia fuera. */
  const edges = [[1, 0, 0, 1], [0, -1, 1, 0], [-1, 0, 0, -1], [0, 1, -1, 0]] as const
  for (const [ax, az, ox, oz] of edges) {
    for (let k = 0; k < stones; k++) {
      const along = -half + step * (k + 0.5)
      const high = 0.32 + rng.range(-0.02, 0.03)
      const long = step * rng.range(0.9, 1.02)
      s.box(v(ax * along + ox * half, FLOOR - 0.3 + high / 2, az * along + oz * half), v(ax ? long : 0.22, high, ax ? 0.22 : long), tone(), 0, 0.96, () => rng.range(0.95, 1.05))
    }
    // Lo de debajo solo se ve en las laderas: basta con la cara de fuera.
    const out = half + 0.1
    for (let row = 0; row < 3; row++) {
      const [top, low] = [FLOOR - 0.28 - row * 0.42, FLOOR - 0.28 - (row + 1) * 0.42]
      for (let k = 0; k < stones; k++) {
        const at = (n: number) => Math.min(out, Math.max(-out, -out + ((n + (row % 2) * 0.5) * out * 2) / stones))
        const [a, b] = [at(k === 0 ? -1 : k), at(k + 1 === stones ? stones + 1 : k + 1)]
        const light = rng.range(0.82, 1.02)
        s.quad(v(ax * a + ox * out, low, az * a + oz * out), v(ax * b + ox * out, low, az * b + oz * out), v(ax * b + ox * out, top, az * b + oz * out), v(ax * a + ox * out, top, az * a + oz * out), tone(), () => light)
      }
    }
  }
  return s
}

/** Estandarte colgado de una pared que mira al sur. */
export function pennant(s: Shape, x: number, y: number, z: number, w = 0.34, h = 0.8): void {
  beam(s, v(x - w * 0.65, y, z + 0.05), v(x + w * 0.65, y, z + 0.05), 0.026, DARK_WOOD)
  const [l, r, back] = [x - w / 2, x + w / 2, z + 0.05]
  s.quad(v(l, y - h * 0.75, back), v(r, y - h * 0.75, back), v(r, y, back), v(l, y, back), CLOTH, (p) => (p.y > y - 0.1 ? 0.9 : 1.05))
  s.tri(v(l, y - h * 0.75, back), v(x, y - h, back), v(r, y - h * 0.75, back), CLOTH, () => 1.05)
  s.tri(v(x - w * 0.22, y - h * 0.5, back + 0.012), v(x + w * 0.22, y - h * 0.5, back + 0.012), v(x, y - h * 0.16, back + 0.012), GOLD)
}
