import { Matrix4, Vector3 } from 'three/webgpu'
import { along, blend, carry, ease, reach } from './fight.ts'
import { GAITS, poseHorse, SEAT, type GaitName } from './horse.ts'
import { human, STRETCH, type Character } from './kaykit.ts'
import { YAW } from './standards.ts'

/** Posturas del jinete: las del cuerpo van seguidas de las del caballo. */
const v = (x: number, y: number, z: number) => new Vector3(x, y, z)
const turn = (at: Vector3, m: Matrix4) => carry(at, m, at)
const rotX = (a: number) => new Matrix4().makeRotationX(a)
const rotZ = (a: number) => new Matrix4().makeRotationZ(a)

/** Lo que se echa adelante la lanza en cada paso. */
const LANCE = { quieto: 0.06, paso: 0.12, trote: 0.3, galope: 0.55 }

/** El jinete va sentado: las piernas se colocan por código a los lados del caballo. */
function sit(who: Character, t: number): Matrix4[] {
  const pose = who.pose('Idle', who.seconds('Idle') * t)
  const stretch = new Matrix4().makeScale(STRETCH.x, STRETCH.y, STRETCH.z)
  const joint = (name: string) => who.joints[human(name)]!
  for (const [side, x] of [['l', 1], ['r', -1]] as const) {
    let at = v(0.275 * x, 0.57, 0.03)
    const chain = [`upperleg${side}`, `lowerleg${side}`, `foot${side}`, `toes${side}`]
    const turns = [rotZ(0.5 * x).multiply(rotX(-0.95)), rotZ(0.1 * x).multiply(rotX(0.2)), new Matrix4().makeRotationY(0.2 * x).multiply(rotX(-0.12))]
    chain.forEach((name, k) => {
      const bent = turns[Math.min(k, 2)]!.clone().multiply(stretch)
      const from = joint(name)
      pose[human(name)] = carry(from, bent, at)
      const next = chain[k + 1]
      if (next) at = at.clone().add(joint(next).clone().sub(from).applyMatrix4(bent))
    })
  }
  return pose
}

/** Pone la lanza en la mano, con lo que se echa adelante: con 0 va recta y con π/2, tumbada. */
function holdLance(who: Character, pose: Matrix4[], low: number, open = 0.06): void {
  const slot = human('handslotr')
  const grip = who.joints[slot]!
  pose[slot] = carry(grip, rotZ(-open).multiply(rotX(low)), grip.clone().applyMatrix4(pose[slot]!))
}

const mounted = (saddle: Matrix4) => saddle.clone().multiply(new Matrix4().makeTranslation(SEAT.clone().sub(v(0, 0.47, 0))))

export function ridePose(who: Character, gait: GaitName, t: number): Matrix4[] {
  const { bones, saddle } = poseHorse(GAITS[gait], t)
  const pose = sit(who, t)
  holdLance(who, pose, LANCE[gait])
  const mount = mounted(saddle)
  return [...pose.map((m) => mount.clone().multiply(m)), ...bones]
}

/** Segundos que dura la lanzada y momento en el que llega. */
export const THRUST = { seconds: 1.15, hit: 0.45 }

/** Baja la lanza, la echa atrás y la clava hacia delante, con el caballo empujando. */
export function thrustPose(who: Character, seconds: number): Matrix4[] {
  const { hit, seconds: end } = THRUST
  const rear = along([[0, 0], [0.24, 1], [hit, 0], [end, 0]], seconds)
  const lunge = along([[0, 0], [0.24, 0], [hit, 1], [0.6, 1], [end, 0]], seconds)
  const { bones, saddle } = poseHorse({ ...GAITS.quieto, bob: () => 0.05 * rear - 0.05 * lunge, pitch: () => -0.17 * rear + 0.1 * lunge, neck: () => -0.12 * rear + 0.3 * lunge, head: () => 0.12 * rear }, 0)
  const pose = sit(who, 0)
  const hip = v(0, 0.62, 0)
  // El cuerpo acompaña: primero se echa atrás y luego adelante.
  const lean = turn(hip, rotX(-0.14 * rear + 0.3 * lunge).multiply(new Matrix4().makeRotationY(-0.35 * rear + 0.4 * lunge)))
  for (const name of ['spine', 'chest', 'head', ...['l', 'r'].flatMap((s) => ['upperarm', 'lowerarm', 'wrist', 'hand', 'handslot'].map((b) => b + s))]) pose[human(name)] = lean.clone().multiply(pose[human(name)]!)
  const hand = along([[0, v(-0.48, 0.86, 0.1)], [0.24, v(-0.5, 1.12, -0.32)], [hit, v(-0.3, 1.16, 0.72)], [0.6, v(-0.3, 1.16, 0.7)], [end, v(-0.48, 0.86, 0.1)]], seconds)
  reach(who, pose, 'r', hand, v(-1, along([[0, -0.3], [0.24, 0.5], [hit, -0.6], [end, -0.3]], seconds), -0.6))
  const slot = human('handslotr')
  pose[slot] = carry(who.joints[slot]!, rotX(along([[0, 0.06], [0.24, 1.5], [hit, 1.78], [0.6, 1.78], [end, 0.06]], seconds)), hand)
  const mount = mounted(saddle)
  return [...pose.map((m) => mount.clone().multiply(m)), ...bones]
}

/** Segundos que tarda en caer. */
export const TUMBLE = 1.15

/** El caballo se vence de lado y el jinete sale despedido por encima. */
export function tumblePose(who: Character, seconds: number): Matrix4[] {
  // Cae cada vez más deprisa y da un pequeño rebote.
  const fall = Math.min(1, seconds / 0.72)
  const roll = 1.5 * fall * fall - 0.1 * Math.sin(Math.PI * Math.min(1, Math.max(0, (seconds - 0.72) / 0.3)))
  const edge = v(0.3, 0, 0)
  const tip = new Matrix4().makeTranslation(-0.72 * ease(fall), 0.02, 0).multiply(turn(edge, rotZ(-roll)))
  const limp = ease(seconds / 0.8)
  const { bones, saddle } = poseHorse({ ...GAITS.quieto, pitch: () => 0.12 * Math.sin(Math.PI * fall), bob: () => -0.1 * Math.sin(Math.PI * fall), neck: () => 0.5 * limp, head: () => -0.2 * limp, tail: 0.3 * limp }, 0)
  const horse = bones.map((m) => tip.clone().multiply(m))

  const seated = sit(who, 0)
  holdLance(who, seated, 0.06)
  const mount = tip.clone().multiply(mounted(saddle))
  const held = seated.map((m) => mount.clone().multiply(m))
  // Suelto ya de la silla, cae de espaldas junto al caballo.
  const air = ease((seconds - 0.18) / 0.62)
  const down = who.pose('Death_A', Math.min(1, seconds / 0.85) * who.seconds('Death_A') * 0.999)
  // La lanza o el estandarte queda tendido en el suelo, hacia fuera y con la tela plana.
  const slot = human('handslotr')
  down[slot] = carry(who.joints[slot]!, rotX(-Math.PI / 2).multiply(new Matrix4().makeRotationY(-YAW)), who.joints[slot]!.clone().applyMatrix4(down[slot]!))
  const spot = along([[0, v(0.2, 0.85, 0)], [0.4, v(0.95, 0.75, 0.1)], [0.8, v(1.42, 0, 0.25)], [TUMBLE, v(1.45, 0, 0.25)]], seconds)
  const ground = new Matrix4().makeTranslation(spot).multiply(new Matrix4().makeRotationY(-1.1 * air))
  return [...blend(held, down.map((m) => ground.clone().multiply(m)), air), ...horse]
}
