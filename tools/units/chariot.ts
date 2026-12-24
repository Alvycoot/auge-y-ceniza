import { Matrix4, Vector3 } from 'three/webgpu'
import { Shape, tinted } from '../../src/render/shape.ts'
import { DARK_WOOD, PLANK, WOOD } from '../../src/render/tones.ts'
import { GILT, LEATHER, v, wrap } from './craft.ts'
import { along, blend, carry, ease, reach, shootPose, turnTo } from './fight.ts'
import { BOW_GRIP } from './gear.ts'
import { GAITS, HORSE_BONES, poseHorse, strideOf, type GaitName } from './horse.ts'
import { human, type Character } from './kaykit.ts'
import { mask } from './paint.ts'

/**
 * El carro de guerra: dos caballos, la caja con sus ruedas y un arquero de pie en ella.
 * Los huesos van en este orden: persona, caballo derecho, caballo izquierdo, caja y ruedas.
 */
const PRIMARY = tinted(mask('primary'))
const SECONDARY = tinted(mask('secondary'))

/** Los caballos del tiro son algo más pequeños que los de montar. */
const PONY = 0.86
const TEAM = [-0.38, 0.38].map((x) => v(x, 0, 0.56))
/** En reposo están separados: si coincidieran, al simplificar el modelo se mezclarían. */
export const APART = TEAM.map(({ x }) => v(Math.sign(x) * 4, 0, 0))
const WHEEL = 0.5
const SPOKES = 6
const AXLE = v(0, WHEEL, -1)
/** Donde pisa el arquero. */
const FLOOR = v(0, 0.6, -0.98)
const YOKE = v(0, 1.13, 0.92)
export const CART_BONES = ['caja', 'ruedas'] as const
export const TEAM_BONES = HORSE_BONES.length * TEAM.length

/** Lo que une la caja con los caballos: la lanza, el yugo, el eje y las riendas. */
export function harness(s: Shape): void {
  s.tube(v(0, 0.5, -0.7), YOKE, 0.05, 0.04, 5, WOOD)
  s.tube(YOKE.clone().add(v(-0.64, 0.04, 0)), YOKE.clone().add(v(0.64, 0.04, 0)), 0.045, 0.045, 5, DARK_WOOD)
  for (const x of [-0.65, 0.65]) s.tube(YOKE.clone().add(v(x * 0.94, 0.04, 0)), YOKE.clone().add(v(x * 1.06, 0.1, 0)), 0.065, 0.05, 5, GILT)
  s.tube(AXLE.clone().add(v(-0.7, 0, 0)), AXLE.clone().add(v(0.7, 0, 0)), 0.05, 0.05, 5, DARK_WOOD)
  for (const x of [-0.36, 0.36]) s.tube(YOKE.clone().add(v(x, 0.08, 0.02)), v(x * 0.45, 1.54, -0.56), 0.014, 0.014, 3, LEATHER, undefined, false)
}

export function cart(): Shape {
  const s = new Shape()
  s.box(FLOOR.clone().add(v(0, -0.04, 0)), v(0.96, 0.08, 0.72), PLANK)
  // Barandilla en forma de herradura, abierta por detrás.
  const rail = [[0.54, 0.52, 0.42, -1.02], [0.68, 0.53, 0.43, -1.02], [1.16, 0.57, 0.48, -1.02], [1.28, 0.58, 0.49, -1.02]] as const
  wrap(s, rail, [-1.95, 1.95], 10, (r) => (r === 1 ? PRIMARY : r === 0 ? SECONDARY : GILT), (p) => 0.85 + 0.3 * (p.y - 0.56), 0.7)
  harness(s)
  // La aljaba de la caja.
  s.tube(v(0.6, 0.7, -0.7), v(0.68, 1.4, -1.06), 0.085, 0.11, 6, LEATHER)
  s.tube(v(0.665, 1.24, -0.98), v(0.68, 1.35, -1.04), 0.12, 0.12, 6, SECONDARY)
  return s
}

export function wheels(): Shape {
  const s = new Shape()
  const n = 12
  for (const side of [-1, 1]) {
    const x = side * 0.64
    const at = (k: number, r: number, dx: number) => v(x + dx, AXLE.y + Math.cos((k / n) * Math.PI * 2) * r, AXLE.z + Math.sin((k / n) * Math.PI * 2) * r)
    const half = 0.04
    for (let k = 0; k < n; k++) {
      const face = (r0: number, d0: number, r1: number, d1: number, paint = WOOD) => s.quad(at(k + 1, r0, d0), at(k, r0, d0), at(k, r1, d1), at(k + 1, r1, d1), paint)
      face(WHEEL, half, WHEEL, -half, DARK_WOOD)
      face(WHEEL - 0.09, half, WHEEL, half)
      face(WHEEL - 0.09, -half, WHEEL - 0.09, half)
      face(WHEEL, -half, WHEEL - 0.09, -half)
    }
    for (let k = 0; k < SPOKES / 2; k++) {
      const a = (k / SPOKES) * Math.PI * 2
      const spoke = v(0, Math.cos(a), Math.sin(a)).multiplyScalar(WHEEL - 0.06)
      const hub = AXLE.clone().setX(x)
      s.tube(hub.clone().sub(spoke), hub.clone().add(spoke), 0.026, 0.026, 4, PLANK, undefined, false)
    }
    s.tube(v(x - 0.07, AXLE.y, AXLE.z), v(x + 0.07, AXLE.y, AXLE.z), 0.085, 0.085, 6, GILT)
  }
  return s
}

const shift = (to: Vector3) => new Matrix4().makeTranslation(to)
const rotX = (a: number) => new Matrix4().makeRotationX(a)
const rotZ = (a: number) => new Matrix4().makeRotationZ(a)
const turn = (at: Vector3, m: Matrix4) => carry(at, m, at)

/** Los dos caballos, con el segundo un poco a destiempo para que no parezcan una copia. */
const team = (gait: Parameters<typeof poseHorse>[0], t: number, place: (k: number) => Matrix4 = () => new Matrix4()) =>
  TEAM.flatMap((spot, k) => {
    const root = place(k).multiply(shift(spot)).multiply(new Matrix4().makeScale(PONY, PONY, PONY))
    const home = shift(APART[k]!.clone().negate())
    return poseHorse(gait, (t + k * 0.12) % 1).bones.map((m) => root.clone().multiply(m).multiply(home))
  })

/** El arquero de pie en la caja, con las riendas en una mano y el arco en la otra. */
function drive(who: Character, t: number, sway: number): Matrix4[] {
  const pose = who.pose('Idle', who.seconds('Idle') * t)
  const bow = v(0.36, 1.02, 0.34)
  reach(who, pose, 'l', bow, v(0.6, -1, -0.2))
  reach(who, pose, 'r', v(-0.16, 0.96 + sway, 0.42), v(-0.7, -1, -0.2))
  pose[human('handslotl')] = carry(who.joints[human('handslotl')]!.clone().add(BOW_GRIP), turnTo(v(0, 1, 0), v(0, 0, 1), v(0.25, 0.1, 1), v(-0.2, 1, 0.1)), bow)
  return pose
}

const aboard = (pose: Matrix4[], body: Matrix4) => {
  const place = body.clone().multiply(shift(FLOOR))
  return pose.map((m) => place.clone().multiply(m))
}

/** Lo que gira la rueda en un ciclo: siempre un número entero de radios, para que no salte al volver a empezar. */
const roll = (gait: GaitName) => (Math.round(((strideOf(GAITS[gait]) * PONY) / WHEEL / (Math.PI * 2)) * SPOKES) / SPOKES) * Math.PI * 2
export const chariotStride = (gait: GaitName): number => strideOf(GAITS[gait]) * PONY

export function chariotPose(who: Character, gait: GaitName, t: number): Matrix4[] {
  const pace = strideOf(GAITS[gait])
  const wave = (k: number, phase = 0) => Math.sin((t * k + phase) * Math.PI * 2)
  const body = pace ? shift(v(0, 0.007 * pace * wave(2), 0)).multiply(turn(AXLE, rotX(0.007 * pace * wave(1, 0.2)))) : new Matrix4()
  return [...aboard(drive(who, t, pace ? 0.02 * wave(2, 0.3) : 0), body), ...team(GAITS[gait], t), body, turn(AXLE, rotX(roll(gait) * t))]
}

export function chariotShoot(who: Character, seconds: number, t: number): Matrix4[] {
  return [...aboard(shootPose(who, seconds), new Matrix4()), ...team(GAITS.quieto, t), new Matrix4(), new Matrix4()]
}

/** Segundos que tarda en volcar. */
export const CRASH = 1.2

/** Los caballos caen cada uno para su lado, la caja se clava de morros y el arquero sale despedido. */
export function chariotCrash(who: Character, seconds: number): Matrix4[] {
  const drop = (from: number, long: number) => Math.min(1, Math.max(0, (seconds - from) / long))
  const horses = team({ ...GAITS.quieto, neck: () => 0.5 * ease(seconds / 0.8), head: () => -0.2 * ease(seconds / 0.8), tail: 0.3 }, 0, (k) => {
    const side = k === 0 ? -1 : 1
    const fall = drop(k * 0.12, 0.7) ** 2
    const edge = TEAM[k]!.clone().add(v(side * 0.24, 0, 0))
    return shift(v(side * 0.2 * fall, 0.02, 0)).multiply(turn(edge, rotZ(-side * 1.5 * fall)))
  })
  const nose = drop(0.05, 0.55) ** 2
  const body = shift(v(0, -0.1 * nose, 0.12 * nose)).multiply(turn(AXLE, rotZ(0.2 * nose).multiply(rotX(0.42 * nose))))
  const wheel = shift(v(0, -0.02 * nose, 0.12 * nose)).multiply(turn(AXLE, rotZ(0.2 * nose).multiply(rotX(1.1 * ease(seconds / 0.6)))))
  const standing = aboard(drive(who, 0, 0), body)
  const down = who.pose('Death_A', Math.min(1, seconds / 0.9) * who.seconds('Death_A') * 0.999)
  const spot = along([[0, FLOOR], [0.35, v(-0.2, 1, -1.3)], [0.75, v(-0.35, 0, -1.7)], [CRASH, v(-0.35, 0, -1.72)]], seconds)
  const ground = shift(spot)
  return [...blend(standing, down.map((m) => ground.clone().multiply(m)), ease((seconds - 0.08) / 0.5)), ...horses, body, wheel]
}
