import { Vector3 } from 'three/webgpu'
import { Shape, solid, tinted, type Paint, type Ring, type Shade } from '../../src/render/shape.ts'
import { GOLD, PLANK, STONE, STRAW } from '../../src/render/tones.ts'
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

/** Lo que hay del puño a la empuñadura del arco. */
export const BOW_GRIP = v(0, 0.24, 0)

/** Arco: se pasa el centro del puño. Dispara hacia +y. */
export function bow(grip: Vector3): Shape {
  const s = new Shape()
  const half = 0.86
  // Curva suave con las puntas vueltas hacia fuera.
  const at = (t: number) => v(grip.x, grip.y + BOW_GRIP.y * (1 - t * t) + Math.max(0, Math.abs(t) - 0.8) * 0.55, grip.z + t * half)
  const n = 10
  for (let k = 0; k < n; k++) {
    const t = -1 + (2 * k) / n
    const thick = (u: number) => 0.058 - 0.026 * Math.abs(u)
    s.tube(at(t), at(t + 2 / n), thick(t), thick(t + 2 / n), 5, Math.abs(t + 1 / n) < 0.21 ? DARK_WOOD : WOOD, () => 1.15, false)
  }
  s.tube(at(-0.98), at(0.98), 0.013, 0.013, 3, solid('#e9e2cf'), () => 1, false)
  return s
}

/** La flecha que se saca del carcaj: la mano la coge por el culatín y apunta hacia +z. */
export function arrow(grip: Vector3): Shape {
  const s = new Shape()
  const at = (z: number) => v(grip.x, grip.y, grip.z + z)
  s.tube(at(-0.03), at(0.78), 0.018, 0.018, 4, WOOD, () => 1.2, false)
  s.tube(at(0.76), at(0.92), 0.045, 0, 4, STEEL)
  s.tube(at(-0.02), at(0.16), 0.055, 0.03, 4, solid('#eee7d6'))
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

/** Pieza alargada de sección cuadrada: `steps` da el centro y los medios lados de cada corte a lo largo de x. */
function carve(s: Shape, steps: readonly (readonly [x: number, y: number, z: number, tall: number, deep: number])[], paint: Paint): void {
  const corner = Math.SQRT2
  s.loft(steps.map(([x, y, z, tall, deep]) => ({ center: v(x, y, z), u: v(0, tall * corner, 0), v: v(0, 0, deep * corner) })), 4, paint, (p) => 0.92 + p.y * 0.06)
}

/**
 * Herramientas del aldeano, en el orden de `TOOLS`: hacha, pico, martillo y azada.
 * En reposo, con el brazo en cruz, el mango sale del puño hacia delante (+z) y el filo
 * mira hacia fuera (-x): al bajar el brazo apunta al suelo.
 */
export function tools(grip: Vector3): Shape[] {
  const handle = (back: number, front: number) => {
    const s = new Shape()
    s.tube(v(grip.x, grip.y, grip.z - back), v(grip.x, grip.y, grip.z + front), 0.05, 0.045, 6, WOOD)
    return s
  }
  const head = (s: Shape, z: number, steps: readonly (readonly [x: number, dz: number, tall: number, deep: number])[]) => carve(s, steps.map(([x, dz, tall, deep]) => [grip.x + x, grip.y, grip.z + z + dz, tall, deep] as const), STEEL)
  const axe = handle(0.3, 0.98)
  head(axe, 0.8, [[0.14, 0, 0.055, 0.1], [-0.08, 0, 0.055, 0.11], [-0.36, 0.02, 0.012, 0.27]])
  const pick = handle(0.32, 0.92)
  head(pick, 0.86, [[0.52, -0.16, 0.014, 0.014], [0.25, -0.03, 0.05, 0.05], [0, 0, 0.065, 0.07], [-0.27, -0.03, 0.05, 0.05], [-0.58, -0.17, 0.014, 0.014]])
  const hammer = handle(0.2, 0.62)
  head(hammer, 0.58, [[0.2, 0, 0.1, 0.1], [0.06, 0, 0.1, 0.1], [0.05, 0, 0.075, 0.075], [-0.1, 0, 0.075, 0.075], [-0.11, 0, 0.11, 0.11], [-0.25, 0, 0.11, 0.11]])
  const hoe = handle(0.5, 1.02)
  head(hoe, 0.98, [[0.05, 0, 0.05, 0.05], [-0.06, 0, 0.06, 0.04], [-0.12, -0.01, 0.17, 0.03], [-0.42, -0.07, 0.19, 0.012]])
  return [axe, pick, hammer, hoe]
}

/** Lo que lleva a la espalda, en el orden de los recursos: bayas o grano, leña, oro y piedra. */
export function loads(): Shape[] {
  const rng = createRng('cargas')
  const strap = solid('#5b3a24')
  const back = -0.6
  const start = () => {
    const s = new Shape()
    // Correas por delante de los hombros.
    for (const x of [-0.2, 0.2]) s.box(v(x, 1.12, -0.36), v(0.07, 0.62, 0.1), strap)
    return s
  }
  const basket = start()
  basket.tube(v(0, 0.66, back), v(0, 1.16, back), 0.24, 0.34, 8, STRAW, (p) => 0.75 + (p.y - 0.66) * 0.6)
  basket.tube(v(0, 1.13, back), v(0, 1.2, back), 0.37, 0.37, 8, solid('#a97c32'))
  for (let k = 0; k < 8; k++) basket.blob(v(Math.cos(k * 2.4) * 0.09 * Math.sqrt(k), 1.24, back + Math.sin(k * 2.4) * 0.09 * Math.sqrt(k)), v(0.115, 0.1, 0.115), 0, 0.1, rng, solid(k % 3 ? '#c4183c' : '#e0b652'))
  const logs = start()
  for (const [y, z, long] of [[0.84, back - 0.16, 0.66], [0.84, back + 0.14, 0.7], [1.09, back - 0.01, 0.62]] as const) {
    logs.tube(v(-long, y, z), v(long, y, z), 0.15, 0.14, 7, WOOD, () => 1.05, false)
    for (const x of [-long, long]) logs.tube(v(x, y, z), v(x + Math.sign(x) * 0.012, y, z), 0.145, 0.135, 7, solid('#d9b27c'))
  }
  const sack = start()
  sack.blob(v(0, 0.9, back), v(0.34, 0.34, 0.28), 1, 0.07, rng, solid('#a88a5f'))
  for (let k = 0; k < 6; k++) sack.blob(v(Math.cos(k * 1.05) * 0.15, 1.2 + (k % 2) * 0.05, back + Math.sin(k * 1.05) * 0.13), v(0.125, 0.115, 0.125), 0, 0.2, rng, GOLD)
  const rock = start()
  rock.box(v(0, 0.68, back), v(0.8, 0.07, 0.5), PLANK)
  rock.box(v(-0.17, 0.9, back), v(0.42, 0.38, 0.4), STONE, 0.12, 0.94, () => 1.12)
  rock.box(v(0.24, 0.86, back + 0.02), v(0.32, 0.3, 0.36), STONE, -0.2, 0.92)
  rock.box(v(0.02, 1.17, back), v(0.36, 0.22, 0.32), STONE, 0.4, 0.9, () => 1.2)
  return [basket, logs, sack, rock]
}
