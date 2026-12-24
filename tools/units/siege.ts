import { Matrix4, Vector3, type BufferGeometry } from 'three/webgpu'
import { Shape, solid, tinted } from '../../src/render/shape.ts'
import { DARK_STONE, DARK_WOOD, PLANK, WOOD } from '../../src/render/tones.ts'
import { createRng } from '../../src/sim/random.ts'
import { along, ease } from './fight.ts'
import { mask } from './paint.ts'

/**
 * La catapulta, hecha por código y con las mismas medidas que los personajes: el doble que
 * en el mapa. Mira hacia +z. Cada pieza va entera en un hueso, porque la madera no se dobla.
 */
const v = (x: number, y: number, z: number) => new Vector3(x, y, z)
export const SIEGE_BONES = ['cuerpo', 'delante', 'detras', 'brazo'] as const
type Bone = (typeof SIEGE_BONES)[number]

const CLOTH = tinted(mask('primary'))
const DEEP_CLOTH = tinted(mask('secondary'))
const IRON = { ...solid('#8d959c'), mask: mask('metal') }
const ROPE = solid('#c9b183')

const WHEEL = 0.44
/** Centro de cada eje. */
const AXLES = { delante: v(0, WHEEL, 0.8), detras: v(0, WHEEL, -0.82) }
/** Donde gira el brazo. */
const PIVOT = v(0, 0.86, 0.12)
/** Lo que avanza en una vuelta de rueda. */
export const TURN = 2 * Math.PI * WHEEL

function frame(): Shape {
  const s = new Shape()
  for (const x of [-0.46, 0.46]) {
    s.box(v(x, 0.62, -0.02), v(0.17, 0.2, 2.5), WOOD)
    s.box(v(x, 0.62, 1.25), v(0.2, 0.24, 0.1), IRON)
    // Los dos montantes de cada lado se juntan arriba.
    s.tube(v(x, 0.66, 0.72), v(x, 1.86, 0.2), 0.085, 0.075, 4, PLANK)
    s.tube(v(x, 0.66, -0.42), v(x, 1.86, 0.2), 0.085, 0.075, 4, PLANK)
    s.box(v(x, 1.86, 0.2), v(0.2, 0.18, 0.24), DARK_WOOD)
    // Escudos colgados por fuera, con el color del bando.
    const side = Math.sign(x)
    const face = x + side * 0.13
    s.tube(v(face, 1.12, 0.16), v(face + side * 0.07, 1.12, 0.16), 0.36, 0.33, 9, CLOTH, () => 1.05)
    s.tube(v(face + side * 0.05, 1.12, 0.16), v(face + side * 0.14, 1.12, 0.16), 0.13, 0.07, 7, IRON)
  }
  for (const z of [-1.14, -0.42, 0.98]) s.box(v(0, 0.62, z), v(0.94, 0.15, 0.17), DARK_WOOD)
  for (let k = 0; k < 3; k++) s.box(v(0, 0.735, -0.62 - k * 0.2), v(1.04, 0.05, 0.18), PLANK, 0, 1, () => 0.92 + (k % 2) * 0.14)
  // Tope acolchado contra el que golpea el brazo.
  s.tube(v(-0.52, 1.86, 0.2), v(0.52, 1.86, 0.2), 0.085, 0.085, 6, WOOD)
  s.tube(v(-0.3, 1.86, 0.2), v(0.3, 1.86, 0.2), 0.15, 0.15, 7, CLOTH, () => 1.1)
  // Torno para bajar el brazo.
  s.tube(v(-0.6, 0.86, -1.06), v(0.6, 0.86, -1.06), 0.075, 0.075, 6, DARK_WOOD)
  s.tube(v(-0.2, 0.86, -1.06), v(0.2, 0.86, -1.06), 0.115, 0.115, 7, ROPE)
  for (const x of [-0.62, 0.62]) for (const turn of [0, Math.PI / 2]) {
    const [dy, dz] = [Math.sin(turn + 0.5) * 0.26, Math.cos(turn + 0.5) * 0.26]
    s.tube(v(x, 0.86 - dy, -1.06 - dz), v(x, 0.86 + dy, -1.06 + dz), 0.03, 0.03, 4, PLANK)
  }
  // Mantelete: protege por delante.
  for (let k = 0; k < 5; k++) {
    const x = -0.44 + k * 0.22
    const top = 1.42 - Math.abs(k - 2) * 0.05
    s.quad(v(x - 0.105, 0.5, 1.36), v(x + 0.105, 0.5, 1.36), v(x + 0.105, top, 1.12), v(x - 0.105, top, 1.12), k % 2 ? CLOTH : DEEP_CLOTH, () => 1.1)
    s.quad(v(x + 0.105, 0.5, 1.28), v(x - 0.105, 0.5, 1.28), v(x - 0.105, top, 1.04), v(x + 0.105, top, 1.04), PLANK, () => 0.85)
    s.quad(v(x - 0.105, top, 1.12), v(x + 0.105, top, 1.12), v(x + 0.105, top, 1.04), v(x - 0.105, top, 1.04), WOOD)
  }
  for (const side of [-1, 1]) {
    const x = side * 0.545
    const edge = [v(x, 0.5, 1.36), v(x, 0.5, 1.28), v(x, 1.32, 1.04), v(x, 1.32, 1.12)] as const
    if (side > 0) s.quad(edge[0], edge[1], edge[2], edge[3], WOOD)
    else s.quad(edge[3], edge[2], edge[1], edge[0], WOOD)
  }
  // Banderín.
  s.tube(v(0.46, 1.9, 0.2), v(0.46, 2.36, 0.2), 0.025, 0.02, 4, DARK_WOOD)
  for (const back of [false, true]) {
    const [a, b, c] = [v(0.46, 2.34, 0.18), v(0.46, 2.06, 0.18), v(0.5, 2.18, -0.34)]
    if (back) s.tri(a, c, b, CLOTH, () => 0.85)
    else s.tri(a, b, c, CLOTH, () => 1.1)
  }
  return s
}

function axle(at: Vector3): Shape {
  const s = new Shape()
  s.tube(v(-0.74, at.y, at.z), v(0.74, at.y, at.z), 0.06, 0.06, 5, DARK_WOOD, undefined, false)
  for (const side of [-1, 1]) {
    const inner = side * 0.6
    const outer = side * 0.76
    const angle = (p: Vector3) => Math.atan2(p.y - at.y, p.z - at.z)
    // Tablones de dos tonos: así se ve girar.
    s.tube(v(inner, at.y, at.z), v(outer, at.y, at.z), WHEEL, WHEEL, 12, PLANK, (p) => 0.82 + 0.3 * Math.abs(Math.sin(angle(p) * 1.5)))
    s.box(v(outer + side * 0.012, at.y, at.z), v(0.05, WHEEL * 1.72, 0.12), DARK_WOOD)
    s.box(v(outer + side * 0.012, at.y, at.z), v(0.05, 0.12, WHEEL * 1.72), DARK_WOOD)
    s.tube(v(outer, at.y, at.z), v(outer + side * 0.09, at.y, at.z), 0.12, 0.09, 6, IRON)
  }
  return s
}

/** Punta del brazo en reposo: bajado hacia atrás. */
const TIP = v(0, 1.36, -1.22)

function arm(): Shape {
  const s = new Shape()
  const tip = TIP
  s.tube(PIVOT.clone().add(v(0, -0.12, 0.2)), tip, 0.1, 0.07, 6, WOOD)
  s.tube(v(-0.38, PIVOT.y, PIVOT.z), v(0.38, PIVOT.y, PIVOT.z), 0.11, 0.11, 6, ROPE)
  s.tube(tip.clone().add(v(0, -0.06, -0.12)), tip.clone().add(v(0, 0.12, -0.14)), 0.16, 0.27, 7, DARK_WOOD)
  return s
}

/** La piedra que espera en la cazoleta: mientras se carga no está. */
export function stone(): Shape {
  const s = new Shape()
  s.blob(TIP.clone().add(v(0, 0.22, -0.14)), v(0.22, 0.2, 0.22), 1, 0.12, createRng('piedra'), DARK_STONE, (p) => 0.8 + (p.y - 1.4) * 0.8)
  return s
}

/** Las piezas con el hueso que las mueve. */
export const createSiege = (): { geometry: BufferGeometry; bone: number }[] =>
  ([['cuerpo', frame()], ['delante', axle(AXLES.delante)], ['detras', axle(AXLES.detras)], ['brazo', arm()]] as [Bone, Shape][]).map(([bone, shape]) => ({ geometry: shape.build(), bone: SIEGE_BONES.indexOf(bone) }))

const about = (at: Vector3, turn: number) => new Matrix4().makeTranslation(at).multiply(new Matrix4().makeRotationX(turn)).multiply(new Matrix4().makeTranslation(at.clone().negate()))

/** Postura en un momento del ciclo, de 0 a 1. Rodando, las ruedas dan una vuelta y todo traquetea. */
export function poseSiege(rolling: boolean, t: number): Matrix4[] {
  const wave = (k: number, shift = 0) => Math.sin((t * k + shift) * Math.PI * 2)
  const body = rolling ? new Matrix4().makeTranslation(0, 0.012 * wave(3), 0).multiply(about(v(0, WHEEL, 0), 0.008 * wave(2, 0.2))) : new Matrix4()
  const turn = rolling ? t * Math.PI * 2 : 0
  return [body, about(AXLES.delante, turn), about(AXLES.detras, turn), body.clone().multiply(about(PIVOT, rolling ? 0.012 * wave(3, 0.3) : 0.006 * wave(1)))]
}

/** Segundos de un disparo con su recarga, momento en el que sale la piedra y en el que ya hay otra puesta. */
export const SIEGE_SHOT = { seconds: 4.3, loose: 0.5, loaded: 4 }

/** Giro del brazo cuando da contra el tope. */
const STOP = 1.17

/** El brazo salta, da contra el tope, la máquina cabecea y después se baja otra vez con el torno. */
export function fireSiege(seconds: number): Matrix4[] {
  const { loose, loaded } = SIEGE_SHOT
  const swing = Math.min(1, Math.max(0, (seconds - 0.34) / (loose - 0.34)))
  const after = Math.max(0, seconds - loose)
  // Sacudida que se va apagando.
  const shake = Math.exp(-after * 3.4) * Math.sin(after * 15) * (after > 0 ? 1 : 0)
  const strain = 0.05 * ease(seconds / 0.3) * (1 - swing)
  const back = ease((seconds - 1.25) / (loaded - 1.45))
  const turn = swing < 1 ? STOP * swing * swing - strain : (STOP - 0.16 * Math.abs(shake)) * (1 - back)
  const body = new Matrix4().makeTranslation(0, 0.05 * Math.max(0, shake), -0.05 * shake).multiply(about(AXLES.detras.clone().setY(0), 0.07 * shake))
  return [body, body.clone(), body.clone(), body.clone().multiply(about(PIVOT, turn))]
}

/** Segundos que tarda en venirse abajo. */
export const WRECK = 1

/** Revientan los ejes: el armazón cae al suelo de lado y las ruedas se abren. */
export function wreckSiege(seconds: number): Matrix4[] {
  const drop = Math.min(1, seconds / 0.55) ** 2
  const settle = 0.06 * Math.sin(Math.PI * Math.min(1, Math.max(0, (seconds - 0.55) / 0.3)))
  const lean = (at: Vector3, z: number, x: number) => new Matrix4().makeTranslation(at).multiply(new Matrix4().makeRotationZ(z)).multiply(new Matrix4().makeRotationX(x)).multiply(new Matrix4().makeTranslation(at.clone().negate()))
  const body = new Matrix4().makeTranslation(0.1 * drop, -0.34 * drop + settle, 0).multiply(lean(v(0, 0.5, 0), -0.24 * drop, 0.1 * drop))
  const front = new Matrix4().makeTranslation(0.3 * drop, -0.16 * drop, 0.28 * drop).multiply(lean(AXLES.delante, -0.42 * drop, 0.5 * drop))
  const rear = new Matrix4().makeTranslation(-0.2 * drop, -0.12 * drop, -0.24 * drop).multiply(lean(AXLES.detras, 0.34 * drop, -0.6 * drop))
  const arm = about(PIVOT, along([[0, 0], [0.4, 0.35], [0.8, -0.3], [WRECK, -0.26]], seconds))
  return [body, front, rear, body.clone().multiply(lean(PIVOT, 0.3 * drop, 0)).multiply(arm)]
}
