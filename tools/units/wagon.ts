import { Shape, solid, tinted, type Ring } from '../../src/render/shape.ts'
import { DARK_WOOD, IRON, PLANK, STRAW, WOOD } from '../../src/render/tones.ts'
import { createRng } from '../../src/sim/random.ts'
import { harness } from './chariot.ts'
import { LEATHER, LINEN, v } from './craft.ts'
import { mask } from './paint.ts'

/**
 * La carreta de la campaña: el tiro y las ruedas del carro de guerra, con una caja larga, toldo
 * y la carga asomando. El toldo es del color del bando, que es lo que se ve desde arriba.
 */
const PRIMARY = tinted(mask('primary'))
const SECONDARY = tinted(mask('secondary'))
const SACK = solid('#b99a68')

/** Fondo y frente de la caja, y dónde empieza el toldo. */
const BACK = -2.3
const FRONT = -0.5
const HOOD = -1.36

export function wagon(): Shape {
  const s = new Shape()
  const long = FRONT - BACK
  const middle = (FRONT + BACK) / 2
  s.box(v(0, 0.56, middle), v(1.08, 0.08, long), PLANK)
  for (const side of [-1, 1]) {
    s.box(v(side * 0.53, 0.8, middle), v(0.06, 0.4, long), WOOD, 0, 1, (p) => 0.85 + 0.3 * (p.y - 0.6))
    for (const z of [FRONT - 0.04, HOOD, (HOOD + BACK) / 2, BACK + 0.04]) s.box(v(side * 0.575, 0.82, z), v(0.05, 0.52, 0.08), DARK_WOOD)
  }
  for (const z of [FRONT, BACK]) s.box(v(0, 0.78, z), v(1.08, 0.36, 0.06), WOOD)
  harness(s)

  // El toldo, tensado sobre tres arcos: la tela se hunde un poco entre ellos.
  const hoop = (z: number, size: number): Ring => ({ center: v(0, 0.98, z), u: v(0.64 * size, 0, 0), v: v(0, 1.16 * size, 0) })
  const span = HOOD - BACK
  const hoops = [hoop(HOOD, 0.9), hoop(HOOD, 1), hoop(HOOD - span * 0.08, 1), hoop(HOOD - span * 0.27, 0.95), hoop(HOOD - span * 0.5, 1), hoop(HOOD - span * 0.73, 0.95), hoop(HOOD - span * 0.92, 1), hoop(BACK, 1), hoop(BACK, 0.9)]
  s.loft(hoops, 14, (ring) => (ring === 0 || ring === hoops.length - 2 ? LINEN : ring === 1 || ring === hoops.length - 3 ? SECONDARY : PRIMARY), (p) => 0.8 + 0.22 * (p.y - 0.8), false)
  // Las bocas, a la sombra.
  for (const [z, side] of [[HOOD - 0.02, 1], [BACK + 0.02, -1]] as const) {
    const at = (k: number) => v(Math.cos((k / 12) * Math.PI) * 0.58, 0.98 + Math.sin((k / 12) * Math.PI) * 1.04, z)
    for (let k = 0; k < 12; k++) s.tri(v(0, 0.98, z), side > 0 ? at(k) : at(k + 1), side > 0 ? at(k + 1) : at(k), solid('#5b4a3a'), (p) => 1.15 - 0.4 * (p.y - 1))
  }

  // La carga: vigas que asoman por detrás, sacos, un barril y una pala.
  for (const [x, y, back] of [[-0.24, 0.92, 0.5], [0.05, 0.9, 0.62], [-0.09, 1.12, 0.42]] as const) s.tube(v(x, y, BACK - back), v(x, y, BACK + 0.3), 0.1, 0.1, 6, WOOD, () => 1.15)
  const rng = createRng('carreta')
  s.blob(v(0.33, 1.02, BACK - 0.02), v(0.2, 0.26, 0.2), 1, 0.06, rng, SACK)
  s.tube(v(-0.78, 0.74, -1.62), v(-0.78, 1.2, -1.62), 0.2, 0.2, 9, PLANK, (p) => 0.9 + 0.2 * (p.y - 0.7))
  for (const y of [0.82, 1.1]) s.tube(v(-0.78, y, -1.62), v(-0.78, y + 0.05, -1.62), 0.215, 0.215, 9, IRON)
  s.tube(v(0.68, 0.62, -1.3), v(0.68, 1.42, -2.2), 0.028, 0.028, 5, WOOD)
  s.box(v(0.68, 1.5, -2.29), v(0.05, 0.3, 0.22), IRON)
  // Un rollo de cuerda y un manojo de paja para los caballos, junto a quien conduce.
  s.tube(v(-0.3, 0.6, -0.78), v(-0.3, 0.74, -0.78), 0.17, 0.17, 8, LEATHER, () => 1.3)
  s.blob(v(0.33, 0.74, -0.74), v(0.2, 0.16, 0.18), 1, 0.1, rng, STRAW)
  return s
}

/** Un asta con su banderola: se pasa el centro del puño, y en reposo queda tumbada hacia delante. */
export function pennant(grip: { x: number; y: number; z: number }): Shape {
  const s = new Shape()
  const at = (z: number, y = 0, x = 0) => v(grip.x + x, grip.y + 0.24 + y, grip.z + z)
  s.tube(at(-0.95), at(1.75), 0.035, 0.03, 5, WOOD)
  const cloth = [at(1.68, -0.03), at(1.2, -0.03), at(1.34, -0.42, 0.05), at(1.6, -0.62, -0.04)] as const
  s.quad(cloth[0], cloth[1], cloth[2], cloth[3], SECONDARY, () => 1.1)
  s.quad(cloth[3], cloth[2], cloth[1], cloth[0], SECONDARY, () => 0.9)
  return s
}
