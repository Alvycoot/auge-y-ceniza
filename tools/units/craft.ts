import { Vector3 } from 'three/webgpu'
import { even, Shape, solid, type Paint, type Ring, type Shade } from '../../src/render/shape.ts'
import { mask } from './paint.ts'

/**
 * Ayudas para el equipo hecho por código. Las medidas son las de los personajes de KayKit en
 * reposo, de pie y con los brazos en cruz: la cabeza va de 1,2 a 2,3 de alto y llega a 0,54
 * por los lados; el pecho llega a 0,4.
 */
export const v = (x: number, y: number, z: number) => new Vector3(x, y, z)
const metal = (hex: string): Paint => ({ ...solid(hex), mask: mask('metal') })
export const STEEL = metal('#b9c2cc')
export const DARK_STEEL = metal('#848c95')
export const BRONZE = metal('#c98f45')
export const GILT = metal('#e3b04a')
export const LEATHER = solid('#6d4227')
export const LINEN = solid('#ece4d0')

/** Vuelta a cierta altura: lo que llega a los lados, lo que llega delante y atrás, y lo que se adelanta su centro. */
export type Hoop = readonly [y: number, wide: number, deep: number, ahead?: number]

/**
 * Tela o chapa que rodea algo entre dos ángulos: el 0 mira hacia delante (+z) y crece hacia +x.
 * Las vueltas van de abajo arriba. Se ve por las dos caras.
 */
export function wrap(s: Shape, hoops: readonly Hoop[], [from, to]: readonly [number, number], sides: number, paint: Paint | ((hoop: number, side: number) => Paint), shade: Shade = even, lining = 0.6): void {
  const at = ([y, wide, deep, ahead = 0]: Hoop, k: number) => {
    const a = from + ((to - from) * k) / sides
    return v(Math.sin(a) * wide, y, ahead + Math.cos(a) * deep)
  }
  for (let r = 0; r + 1 < hoops.length; r++) {
    for (let k = 0; k < sides; k++) {
      const color = typeof paint === 'function' ? paint(r, k) : paint
      const [a, b, c, d] = [at(hoops[r]!, k), at(hoops[r]!, k + 1), at(hoops[r + 1]!, k + 1), at(hoops[r + 1]!, k)]
      s.quad(a, b, c, d, color, shade)
      if (lining) s.quad(b, a, d, c, color, (p) => shade(p) * lining)
    }
  }
}

/** Vuelta cerrada, para `Shape.loft`. */
export const round = ([y, wide, deep, ahead = 0]: Hoop): Ring => ({ center: v(0, y, ahead), u: v(wide, 0, 0), v: v(0, 0, deep) })

/** Lo que tiene un escudo de pie, mirando hacia +z y con el puño en el origen. */
interface Board {
  /** Contorno visto de frente, contra las agujas del reloj. */
  outline: readonly (readonly [x: number, y: number])[]
  /** Lo que sobresale cada punto. */
  bulge(x: number, y: number): number
  /** Vueltas hacia dentro, de 1 a 0, y quién pinta cada tramo: el primero es el del borde. */
  rings: readonly number[]
  paint(ring: number, side: number): Paint
  back: Paint
}
const THICK = 0.055

export function board({ outline, bulge, rings, paint, back }: Board): Shape {
  const s = new Shape()
  const n = outline.length
  const at = (k: number, scale: number, deep = 0) => {
    const [x, y] = outline[k % n]!
    return v(x * scale, y * scale, bulge(x * scale, y * scale) - deep)
  }
  rings.forEach((outer, r) => {
    const inner = rings[r + 1] ?? 0
    for (let k = 0; k < n; k++) {
      const color = paint(r, k)
      if (inner > 0) s.quad(at(k, outer), at(k + 1, outer), at(k + 1, inner), at(k, inner), color, () => 1.05)
      else s.tri(at(k, outer), at(k + 1, outer), at(0, 0), color, () => 1.05)
    }
  })
  for (let k = 0; k < n; k++) {
    s.quad(at(k + 1, 1), at(k, 1), at(k, 1, THICK), at(k + 1, 1, THICK), paint(0, k), () => 0.8)
    s.tri(at(k + 1, 1, THICK), at(k, 1, THICK), at(0, 0, THICK), back, () => 0.85)
  }
  return s
}

/** Contorno ovalado. */
export const oval = (wide: number, tall: number, sides: number): [number, number][] => Array.from({ length: sides }, (_, k) => [Math.cos((k / sides) * Math.PI * 2 + Math.PI / 2) * wide, Math.sin((k / sides) * Math.PI * 2 + Math.PI / 2) * tall])

/** Bollón del centro de un escudo. */
export function boss(s: Shape, z: number, size: number, paint: Paint, sides = 8): void {
  s.tube(v(0, 0, z - 0.02), v(0, 0, z + size * 0.35), size, size * 0.86, sides, paint, () => 0.9, false)
  s.tube(v(0, 0, z + size * 0.35), v(0, 0, z + size * 0.75), size * 0.86, size * 0.3, sides, paint, () => 1.12)
}

/** Tiras que cuelgan de una cintura. */
export function strips(s: Shape, count: number, [top, bottom]: readonly [number, number], reach: number, paint: (k: number) => Paint, flare = 0.07): void {
  const half = (Math.PI / count) * 0.86
  for (let k = 0; k < count; k++) {
    const a = ((k + 0.5) / count) * Math.PI * 2
    const at = (turn: number, y: number, r: number) => v(Math.sin(a + turn) * r, y, Math.cos(a + turn) * r * 0.92)
    const [p, q, r, t] = [at(-half, bottom, reach + flare), at(half, bottom, reach + flare), at(half, top, reach), at(-half, top, reach)]
    s.quad(p, q, r, t, paint(k), () => 1.05)
    s.quad(q, p, t, r, paint(k), () => 0.55)
  }
}
