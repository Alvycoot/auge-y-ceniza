import { Vector3 } from 'three/webgpu'
import { Shape, solid, tinted, type Paint } from '../../src/render/shape.ts'
import { board, boss, BRONZE, GILT, LEATHER, LINEN, round, v, wrap, type Hoop } from './craft.ts'
import { mask } from './paint.ts'

/** Equipo de los egipcios. */
const PRIMARY = tinted(mask('primary'))
const SECONDARY = tinted(mask('secondary'))
const HAIR = solid('#2a2220')

/** Cinta de la frente con la cobra. */
function cobra(s: Shape, y = 1.76): void {
  wrap(s, [[y, 0.625, 0.62], [y + 0.12, 0.63, 0.625]], [-1.15, 1.15], 6, GILT)
  s.box(v(0, y + 0.2, 0.66), v(0.08, 0.22, 0.07), GILT, 0, 0.7)
}

/** Paño a rayas que cae a los lados de la cara. */
export function nemes(): Shape {
  const s = new Shape()
  const stripe = (k: number) => (k % 2 ? SECONDARY : PRIMARY)
  const crown: Hoop[] = [[1.8, 0.6, 0.59], [1.92, 0.61, 0.595], [2.04, 0.585, 0.57], [2.15, 0.52, 0.51], [2.25, 0.4, 0.4], [2.32, 0.2, 0.2]]
  s.loft(crown.map(round), 10, stripe, (p) => 0.9 + 0.3 * Math.max(0, p.y - 1.8))
  const sides: Hoop[] = [[1.12, 0.66, 0.5], [1.24, 0.76, 0.57], [1.37, 0.8, 0.62], [1.5, 0.79, 0.64], [1.63, 0.73, 0.64], [1.8, 0.6, 0.59]]
  wrap(s, sides, [0.98, 2 * Math.PI - 0.98], 10, (k) => stripe(k + 1), (p) => 0.8 + 0.3 * (p.y - 1.1))
  // Las dos caídas por delante de los hombros.
  for (const x of [-0.43, 0.43]) for (let k = 0; k < 4; k++) s.box(v(x, 1.2 - k * 0.11, 0.39 + k * 0.015), v(0.22, 0.11, 0.08), stripe(k), 0, 1, () => 1.05)
  cobra(s)
  return s
}

/** La corona azul con la que iban a la guerra: alta y echada atrás. */
export function khepresh(): Shape {
  const s = new Shape()
  const shape: Hoop[] = [[1.76, 0.6, 0.59], [1.96, 0.63, 0.61, -0.03], [2.2, 0.6, 0.62, -0.1], [2.44, 0.48, 0.52, -0.18], [2.6, 0.28, 0.32, -0.22], [2.66, 0.08, 0.1, -0.22]]
  s.loft(shape.map(round), 10, PRIMARY, (p) => 0.85 + 0.35 * (p.y - 1.8))
  // Dos aletas que bajan de la coronilla a la nuca.
  for (const side of [-1, 1]) {
    const edge = [v(side * 0.63, 1.86, 0.06), v(side * 0.64, 2.12, -0.08), v(side * 0.55, 2.38, -0.22), v(side * 0.32, 2.58, -0.32)]
    for (let k = 0; k + 1 < edge.length; k++) s.tube(edge[k]!, edge[k + 1]!, 0.045, 0.04, 4, SECONDARY, () => 1, false)
  }
  cobra(s, 1.74)
  return s
}

/** Peluca corta con diadema y las puntas de la cinta colgando por detrás. */
export function wig(): Shape {
  const s = new Shape()
  s.loft(([[1.8, 0.6, 0.59], [2.0, 0.59, 0.575], [2.18, 0.48, 0.47], [2.31, 0.24, 0.24]] as Hoop[]).map(round), 10, HAIR, (p) => 1 + 0.6 * Math.max(0, p.y - 1.9))
  // Mechones de dos tonos, cortados rectos a la altura de la barbilla.
  wrap(s, [[1.2, 0.62, 0.57], [1.45, 0.66, 0.62], [1.82, 0.6, 0.59]], [0.86, 2 * Math.PI - 0.86], 12, (_, k) => (k % 2 ? HAIR : solid('#3a302c')))
  wrap(s, [[1.83, 0.625, 0.61], [1.96, 0.62, 0.605]], [-Math.PI, Math.PI], 10, PRIMARY)
  for (const side of [-1, 1]) {
    const [a, b, c, d] = [v(side * 0.05, 1.93, -0.63), v(side * 0.17, 1.93, -0.62), v(side * 0.26, 1.3, -0.72), v(side * 0.1, 1.26, -0.73)]
    s.quad(a, b, c, d, PRIMARY, () => 1.05)
    s.quad(d, c, b, a, PRIMARY, () => 1.05)
  }
  s.box(v(0, 1.94, 0.62), v(0.16, 0.2, 0.06), GILT, 0, 0.6)
  return s
}

/** Pluma de pie: una hoja con un poco de grosor. */
export function feather(s: Shape, foot: Vector3, tall: number, paint: Paint): void {
  const at = (x: number, y: number, z: number) => foot.clone().add(v(x, y * tall, z - 0.12 * y * y))
  const ribs = [[0, 0.015], [0.3, 0.085], [0.65, 0.1], [0.88, 0.07]] as const
  for (const side of [-1, 1]) {
    ribs.forEach(([y, wide], k) => {
      const next = ribs[k + 1]
      const [a, b] = [at(-wide, y, 0), at(wide, y, 0)]
      const lit = () => (side > 0 ? 1.1 : 0.8)
      if (next) {
        const [c, d] = [at(next[1], next[0], 0), at(-next[1], next[0], 0)]
        if (side > 0) s.quad(a, b, c, d, paint, lit)
        else s.quad(b, a, d, c, paint, lit)
      } else if (side > 0) s.tri(a, b, at(0, 1, 0), paint, lit)
      else s.tri(b, a, at(0, 1, 0), paint, lit)
    })
  }
}

/** Paño blanco con el que se tapan la cabeza los aldeanos. */
export function khat(): Shape {
  const s = new Shape()
  s.loft(([[1.8, 0.6, 0.59], [2.0, 0.6, 0.585], [2.18, 0.5, 0.49], [2.32, 0.24, 0.24]] as Hoop[]).map(round), 9, LINEN, (p) => 0.92 + 0.3 * Math.max(0, p.y - 1.8))
  wrap(s, [[1.14, 0.44, 0.52, -0.06], [1.3, 0.64, 0.68, -0.04], [1.52, 0.69, 0.69], [1.8, 0.6, 0.59]], [1.22, 2 * Math.PI - 1.22], 8, LINEN, (p) => 0.78 + 0.35 * (p.y - 1.14))
  wrap(s, [[1.75, 0.66, 0.655], [1.89, 0.635, 0.63]], [-Math.PI, Math.PI], 9, PRIMARY)
  return s
}

/** Collar ancho de cuentas. */
export function collar(): Shape {
  const s = new Shape()
  wrap(s, [[0.96, 0.44, 0.42], [1.05, 0.4, 0.38], [1.13, 0.34, 0.32], [1.2, 0.27, 0.25]], [-Math.PI, Math.PI], 10, (k) => (k === 1 ? GILT : k === 0 ? SECONDARY : PRIMARY), () => 1.05, 0)
  return s
}

/** Faldellín de lino con el delantal del color del bando. */
export function kilt(): Shape {
  const s = new Shape()
  wrap(s, [[0.24, 0.5, 0.46], [0.42, 0.44, 0.41], [0.56, 0.41, 0.385]], [-Math.PI, Math.PI], 12, LINEN, (p) => 0.82 + 0.5 * (p.y - 0.24))
  const [a, b, c, d] = [v(-0.17, 0.2, 0.5), v(0.17, 0.2, 0.5), v(0.1, 0.57, 0.42), v(-0.1, 0.57, 0.42)]
  s.quad(a, b, c, d, PRIMARY, () => 1.08)
  s.quad(b, a, d, c, PRIMARY, () => 0.6)
  wrap(s, [[0.52, 0.43, 0.405], [0.62, 0.42, 0.395]], [-Math.PI, Math.PI], 12, SECONDARY, () => 1, 0)
  return s
}

/** La espada curva. En reposo sale del puño hacia delante (+z), con el filo hacia fuera (-x). */
export function khopesh(grip: Vector3): Shape {
  const s = new Shape()
  const at = (x: number, z: number) => v(grip.x + x, grip.y, grip.z + z)
  s.tube(at(0, -0.26), at(0, 0.2), 0.05, 0.045, 6, LEATHER)
  s.tube(at(0, -0.34), at(0, -0.24), 0.045, 0.07, 6, GILT)
  const spine = [[0, 0.16, 0.06], [0.02, 0.56, 0.065], [-0.07, 0.68, 0.1], [-0.2, 0.84, 0.15], [-0.26, 1.04, 0.18], [-0.22, 1.24, 0.17], [-0.08, 1.4, 0.11], [0.08, 1.48, 0.02]] as const
  s.loft(spine.map(([x, z, wide], k) => {
    const [px, pz] = spine[Math.max(0, k - 1)]!
    const [nx, nz] = spine[Math.min(spine.length - 1, k + 1)]!
    const long = Math.hypot(nx - px, nz - pz)
    return { center: at(x, z), u: v(((nz - pz) / long) * wide, 0, (-(nx - px) / long) * wide), v: v(0, 0.036, 0) }
  }), 4, BRONZE, () => 1.08)
  return s
}

/** Escudo alto y redondo por arriba. */
export function targe(): Shape {
  const outline: [number, number][] = [[0, 0.64], [-0.2, 0.6], [-0.34, 0.48], [-0.41, 0.28], [-0.41, 0], [-0.4, -0.3], [-0.38, -0.56], [0, -0.58], [0.38, -0.56], [0.4, -0.3], [0.41, 0], [0.41, 0.28], [0.34, 0.48], [0.2, 0.6]]
  const bulge = (x: number) => 0.1 * (1 - (x / 0.41) ** 2)
  const s = board({ outline, bulge, rings: [1, 0.87, 0.4], paint: (ring) => (ring === 1 ? PRIMARY : SECONDARY), back: LEATHER })
  boss(s, bulge(0), 0.1, GILT)
  return s
}

/** Penacho para la cabeza de los caballos. */
export function horsePlume(): Shape {
  const s = new Shape()
  s.tube(v(0, 2.02, 0.98), v(0, 2.14, 0.98), 0.05, 0.03, 5, GILT)
  for (const [x, z, paint] of [[-0.06, 1, SECONDARY], [0.06, 0.94, PRIMARY], [0, 0.88, SECONDARY]] as const) feather(s, v(x, 2.1, z), 0.55, paint)
  return s
}
