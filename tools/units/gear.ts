import { Vector3 } from 'three/webgpu'
import { Shape, solid, tinted, type Ring, type Shade } from '../../src/render/shape.ts'
import { createRng } from '../../src/sim/random.ts'
import { mask } from './paint.ts'

/**
 * Equipo hecho por código para distinguir a cada unidad de un vistazo desde arriba.
 * Las medidas son las de los personajes de KayKit en reposo: de pie y con los brazos en cruz.
 */
const v = (x: number, y: number, z: number) => new Vector3(x, y, z)
const WOOD = solid('#7a5230')
const DARK_WOOD = solid('#543621')
const STEEL = { ...solid('#b9c2cc'), mask: mask('metal') }

/** Penacho del casco, de delante a atrás. */
export function crest(): Shape {
  const s = new Shape()
  const steps = 7
  const at = (k: number, up: number) => {
    const a = -0.62 + (k / steps) * 2.35
    return v(0, 1.77 + Math.cos(a) * (0.57 + up), 0.02 - Math.sin(a) * (0.6 + up))
  }
  for (let k = 0; k < steps; k++) {
    const tall = 0.2 * Math.sin(Math.PI * ((k + 0.8) / (steps + 1.2))) + 0.1
    const next = 0.2 * Math.sin(Math.PI * ((k + 1.8) / (steps + 1.2))) + 0.1
    const [a, b, c, d] = [at(k, -0.04), at(k + 1, -0.04), at(k + 1, next), at(k, tall)]
    const side = v(0.075, 0, 0)
    const paint = tinted(mask('primary'))
    const low: Shade = (p) => (p.distanceTo(a) < 0.02 || p.distanceTo(b) < 0.02 ? 0.65 : 1.1)
    s.quad(a.clone().add(side), b.clone().add(side), c.clone().add(side), d.clone().add(side), paint, low)
    s.quad(b.clone().sub(side), a.clone().sub(side), d.clone().sub(side), c.clone().sub(side), paint, low)
    s.quad(d.clone().add(side), c.clone().add(side), c.clone().sub(side), d.clone().sub(side), paint, () => 1.25)
    if (k === 0) s.quad(a.clone().sub(side), a.clone().add(side), d.clone().add(side), d.clone().sub(side), paint)
    if (k === steps - 1) s.quad(b.clone().add(side), b.clone().sub(side), c.clone().sub(side), c.clone().add(side), paint)
  }
  return s
}

/** Sombrero de paja de ala ancha. */
export function strawHat(): Shape {
  const s = new Shape()
  const straw = solid('#d8b566')
  const flat = (y: number, r: number, tilt = 0): Ring => ({ center: v(0, y, -0.02), u: v(r, 0, 0), v: v(0, tilt, r) })
  s.loft([flat(1.98, 0.8), flat(2.06, 0.79), flat(2.13, 0.5), flat(2.36, 0.42), flat(2.44, 0.25)], 11, (r) => (r === 2 ? tinted(mask('primary')) : straw), (p) => (p.y < 2.0 ? 0.62 : 0.9 + 0.35 * ((p.y - 2) / 0.45)))
  return s
}

/** Arco: se pasa el centro del puño y hacia dónde dispara. */
export function bow(grip: Vector3): Shape {
  const s = new Shape()
  const half = 0.86
  // Curva suave con las puntas vueltas hacia fuera.
  const at = (t: number) => v(grip.x, grip.y + 0.24 * (1 - t * t) + Math.max(0, Math.abs(t) - 0.8) * 0.55, grip.z + t * half)
  const n = 10
  for (let k = 0; k < n; k++) {
    const t = -1 + (2 * k) / n
    const thick = (u: number) => 0.058 - 0.026 * Math.abs(u)
    s.tube(at(t), at(t + 2 / n), thick(t), thick(t + 2 / n), 5, Math.abs(t + 1 / n) < 0.21 ? DARK_WOOD : WOOD, () => 1.15, false)
  }
  s.tube(at(-0.98), at(0.98), 0.013, 0.013, 3, solid('#e9e2cf'), () => 1, false)
  return s
}

/** Carcaj con flechas, cruzado a la espalda. */
export function quiver(): Shape {
  const s = new Shape()
  const low = v(0.17, 0.62, -0.36)
  const top = v(-0.2, 1.16, -0.4)
  s.tube(low, top, 0.085, 0.115, 7, solid('#6d4227'), (p) => 0.8 + 0.4 * (p.y - 0.6))
  s.tube(top.clone().lerp(low, 0.12), top.clone().lerp(low, 0.02), 0.128, 0.128, 7, tinted(mask('primary')))
  const along = new Vector3().subVectors(top, low).normalize()
  const rng = createRng('flechas')
  for (let k = 0; k < 5; k++) {
    const a = k * 1.26
    const from = top.clone().add(v(Math.cos(a) * 0.055, 0, Math.sin(a) * 0.055))
    const tip = from.clone().addScaledVector(along, rng.range(0.14, 0.22))
    s.tube(from, tip, 0.012, 0.012, 3, WOOD, () => 1, false)
    s.tube(tip.clone().addScaledVector(along, -0.09), tip, 0.036, 0.022, 4, solid('#eee7d6'))
  }
  return s
}

/** Lanza de caballería con banderola. Sale del puño hacia arriba (+y). */
export function lance(grip: Vector3): Shape {
  const s = new Shape()
  const up = (y: number, x = 0, z = 0) => v(grip.x + x, grip.y + y, grip.z + z)
  s.tube(up(-0.75), up(1.75), 0.04, 0.032, 6, WOOD)
  s.tube(up(1.72), up(1.82), 0.055, 0.05, 6, STEEL)
  s.tube(up(1.8), up(2.14), 0.07, 0, 4, STEEL)
  const flag = tinted(mask('primary'))
  // Ondea hacia atrás; se ve por las dos caras.
  const cloth = [up(1.66, 0, -0.03), up(1.24, 0, -0.03), up(1.4, 0.05, -0.42), up(1.6, -0.03, -0.62)] as const
  s.quad(cloth[0], cloth[1], cloth[2], cloth[3], flag, () => 1.1)
  s.quad(cloth[3], cloth[2], cloth[1], cloth[0], flag, () => 0.85)
  return s
}
