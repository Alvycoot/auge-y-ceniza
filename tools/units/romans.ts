import { Vector3 } from 'three/webgpu'
import { Shape, solid, tinted, type Paint, type Shade } from '../../src/render/shape.ts'
import { board, boss, BRONZE, DARK_STEEL, GILT, LEATHER, oval, round, STEEL, strips, v, wrap } from './craft.ts'
import { mask } from './paint.ts'

/** Equipo de los romanos. */
const PRIMARY = tinted(mask('primary'))
const SECONDARY = tinted(mask('secondary'))
const dome: Shade = (p) => 0.82 + 0.45 * Math.max(0, p.y - 1.7)

/** Casco con carrilleras y cubrenucas. */
export function galea(metal: Paint, trim: Paint): Shape {
  const s = new Shape()
  s.loft([round([1.8, 0.6, 0.59]), round([1.99, 0.6, 0.59]), round([2.18, 0.52, 0.52]), round([2.34, 0.35, 0.35]), round([2.41, 0.12, 0.12])], 10, metal, dome)
  wrap(s, [[1.77, 0.62, 0.64], [1.89, 0.625, 0.625]], [-1.7, 1.7], 8, trim)
  // Cubrenucas: una falda corta que se abre por detrás.
  wrap(s, [[1.36, 0.7, 0.84], [1.48, 0.61, 0.63], [1.82, 0.6, 0.59]], [Math.PI - 1.2, Math.PI + 1.2], 6, metal, (p) => (p.y < 1.45 ? 1.1 : 0.85))
  for (const side of [-1, 1]) wrap(s, [[1.24, 0.46, 0.52], [1.5, 0.59, 0.6], [1.82, 0.6, 0.6]], side > 0 ? [0.76, 1.95] : [-1.95, -0.76], 3, metal, () => 0.98)
  return s
}

/** Penacho de crin, de delante a atrás, sobre su soporte. */
export function plume(paint: Paint, tall: number): Shape {
  const s = new Shape()
  const steps = 8
  const at = (k: number, up: number) => {
    const a = -0.5 + (k / steps) * 2.3
    return v(0, 1.8 + Math.cos(a) * (0.6 + up), -Math.sin(a) * (0.62 + up))
  }
  const height = (k: number) => 0.1 + tall * Math.sin(Math.PI * Math.min(1, (k + 1) / (steps + 1.4)))
  const strip = (half: number, low: (k: number) => number, high: (k: number) => number, color: Paint) => {
    const side = v(half, 0, 0)
    for (let k = 0; k < steps; k++) {
      const [a, b, c, d] = [at(k, low(k)), at(k + 1, low(k + 1)), at(k + 1, high(k + 1)), at(k, high(k))]
      const lit: Shade = (p) => (p.distanceTo(new Vector3(p.x, a.y, a.z)) < 0.02 || p.distanceTo(new Vector3(p.x, b.y, b.z)) < 0.02 ? 0.7 : 1.1)
      s.quad(a.clone().add(side), b.clone().add(side), c.clone().add(side), d.clone().add(side), color, lit)
      s.quad(b.clone().sub(side), a.clone().sub(side), d.clone().sub(side), c.clone().sub(side), color, lit)
      s.quad(d.clone().add(side), c.clone().add(side), c.clone().sub(side), d.clone().sub(side), color, () => 1.25)
      if (k === 0) s.quad(a.clone().sub(side), a.clone().add(side), d.clone().add(side), d.clone().sub(side), color)
      if (k === steps - 1) s.quad(b.clone().add(side), b.clone().sub(side), c.clone().sub(side), c.clone().add(side), color)
    }
  }
  strip(0.05, () => -0.06, () => 0.05, GILT)
  strip(0.085, () => 0.05, height, paint)
  return s
}

/** Sombrero de viaje, de ala ancha y copa baja, con su cinta. */
export function petasus(): Shape {
  const s = new Shape()
  const felt = solid('#8f5f3c')
  s.loft([round([1.95, 0.87, 0.84, -0.02]), round([2.03, 0.85, 0.82, -0.02]), round([2.09, 0.52, 0.51]), round([2.2, 0.5, 0.49]), round([2.33, 0.36, 0.36]), round([2.39, 0.12, 0.12])], 11, (r) => (r === 2 ? PRIMARY : felt), (p) => (p.y < 2 ? 0.62 : 0.95 + 0.4 * (p.y - 2)))
  return s
}

/** Casco cónico de los arqueros, con un paño que tapa la nuca. */
export function pointed(): Shape {
  const s = new Shape()
  s.loft([round([1.78, 0.6, 0.59]), round([1.97, 0.58, 0.57]), round([2.2, 0.42, 0.42]), round([2.42, 0.2, 0.2]), round([2.56, 0.05, 0.05])], 9, BRONZE, dome)
  s.tube(v(0, 2.54, 0), v(0, 2.7, 0), 0.05, 0.02, 5, GILT)
  wrap(s, [[1.74, 0.62, 0.61], [1.86, 0.625, 0.615]], [-Math.PI, Math.PI], 9, GILT)
  wrap(s, [[1.2, 0.66, 0.62], [1.46, 0.64, 0.63], [1.8, 0.6, 0.59]], [1.25, 2 * Math.PI - 1.25], 7, SECONDARY, (p) => 0.75 + 0.5 * (p.y - 1.2))
  return s
}

/** Coraza de láminas: aros solapados alrededor del pecho. */
export function plates(): Shape {
  const s = new Shape()
  const hoops = [[0.58, 0.43, 0.405], [0.7, 0.425, 0.4], [0.82, 0.415, 0.395], [0.94, 0.395, 0.375]] as const
  for (const [k, [y, wide, deep]] of hoops.entries()) wrap(s, [[y, wide + 0.012, deep + 0.012], [y + 0.135, wide - 0.02, deep - 0.02]], [-Math.PI, Math.PI], 10, k % 2 ? STEEL : DARK_STEEL, () => 1.05, 0)
  return s
}

/** Hombrera: tapa la mitad de arriba del brazo. `side` es 1 en el izquierdo. */
export function pauldron(side: 1 | -1): Shape {
  const s = new Shape()
  const cuts = [[0.14, 0.17, 0.2], [0.27, 0.19, 0.2], [0.38, 0.175, 0.18], [0.46, 0.14, 0.15]] as const
  const turns = 6
  const at = ([x, tall, deep]: (typeof cuts)[number], k: number) => {
    const a = -1.7 + (3.4 * k) / turns
    return v(side * x, 1.11 + Math.cos(a) * tall, Math.sin(a) * deep)
  }
  for (let j = 0; j + 1 < cuts.length; j++) {
    for (let k = 0; k < turns; k++) {
      const [a, b, c, d] = [at(cuts[j]!, k), at(cuts[j]!, k + 1), at(cuts[j + 1]!, k + 1), at(cuts[j + 1]!, k)]
      if (side > 0) s.quad(a, b, c, d, j % 2 ? STEEL : DARK_STEEL, () => 1.08)
      else s.quad(b, a, d, c, j % 2 ? STEEL : DARK_STEEL, () => 1.08)
    }
  }
  return s
}

/** Faldellín de tiras de cuero. */
export function skirt(): Shape {
  const s = new Shape()
  strips(s, 12, [0.52, 0.27], 0.41, (k) => (k % 2 ? LEATHER : SECONDARY))
  return s
}

/** El gran escudo curvo de los legionarios: los tapa de la barbilla a las rodillas. */
export function scutum(): Shape {
  const [wide, tall] = [0.47, 0.72]
  const outline: [number, number][] = [[0, 1], [-0.5, 1], [-1, 1], [-1, 0.5], [-1, 0], [-1, -0.5], [-1, -1], [-0.5, -1], [0, -1], [0.5, -1], [1, -1], [1, -0.5], [1, 0], [1, 0.5], [1, 1], [0.5, 1]]
  const bulge = (x: number) => 0.24 * (1 - (x / wide) ** 2) - 0.05
  const s = board({
    outline: outline.map(([x, y]) => [x * wide, y * tall]),
    bulge,
    rings: [1, 0.9, 0.5],
    // Una banda de arriba abajo y dos alas a los lados del bollón.
    paint: (ring, k) => (ring === 0 ? GILT : ring === 1 ? (k === 0 || k === 15 || k === 7 || k === 8 ? SECONDARY : PRIMARY) : k === 3 || k === 4 || k === 11 || k === 12 ? SECONDARY : PRIMARY),
    back: LEATHER,
  })
  boss(s, bulge(0), 0.15, GILT)
  return s
}

/** Escudo ovalado de los auxiliares y los jinetes. */
export function parma(): Shape {
  const [wide, tall] = [0.42, 0.6]
  const bulge = (x: number, y: number) => 0.13 * (1 - (x / wide) ** 2 - 0.4 * (y / tall) ** 2)
  const s = board({ outline: oval(wide, tall, 12), bulge, rings: [1, 0.87, 0.52], paint: (ring, k) => (ring === 0 ? SECONDARY : ring === 2 && k % 3 === 0 ? SECONDARY : PRIMARY), back: LEATHER })
  boss(s, bulge(0, 0), 0.13, STEEL)
  return s
}
