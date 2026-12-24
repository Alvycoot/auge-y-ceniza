import { Matrix4, Quaternion, Vector3 } from 'three/webgpu'
import { BOW_GRIP } from './gear.ts'
import { human, type Character } from './kaykit.ts'

/**
 * Posturas de pelea hechas por código: el paquete de KayKit no trae arcos ni lanzas a
 * caballo. Los brazos se colocan diciendo dónde va la mano y hacia dónde queda el codo.
 */
const v = (x: number, y: number, z: number) => new Vector3(x, y, z)

export const ease = (t: number): number => {
  const k = Math.min(1, Math.max(0, t))
  return k * k * (3 - 2 * k)
}

/** Va de una postura a otra: de cada una se dice el segundo y el punto. */
export function along<T extends Vector3 | number>(keys: readonly (readonly [seconds: number, value: T])[], seconds: number): T {
  let k = 0
  while (k + 2 < keys.length && seconds > keys[k + 1]![0]) k++
  const [from, a] = keys[k]!
  const [to, b] = keys[k + 1]!
  const t = ease((seconds - from) / (to - from))
  return (a instanceof Vector3 ? a.clone().lerp(b as Vector3, t) : (a as number) + ((b as number) - (a as number)) * t) as T
}

const shift = (to: Vector3) => new Matrix4().makeTranslation(to)
/** Lleva una pieza de su sitio en reposo a otro, girada. */
export const carry = (from: Vector3, turn: Matrix4, to: Vector3): Matrix4 => shift(to).multiply(turn).multiply(shift(from.clone().negate()))

/** Giro que lleva dos ejes a otros dos; del segundo solo cuenta lo que tiene de perpendicular al primero. */
export function turnTo(a0: Vector3, b0: Vector3, a1: Vector3, b1: Vector3): Matrix4 {
  const frame = (a: Vector3, b: Vector3) => {
    const x = a.clone().normalize()
    const y = b.clone().addScaledVector(x, -b.dot(x)).normalize()
    return new Matrix4().makeBasis(x, y, new Vector3().crossVectors(x, y))
  }
  return frame(a1, b1).multiply(frame(a0, b0).transpose())
}

/** Dobla un brazo para que la mano llegue a un punto. `elbow` es hacia dónde sale el codo. */
export function reach(who: Character, pose: Matrix4[], side: 'l' | 'r', hand: Vector3, elbow: Vector3): void {
  const rest = (name: string) => who.joints[human(name + side)]!
  const out = v(side === 'l' ? 1 : -1, 0, 0)
  const back = v(0, 0, -1)
  const shoulder = rest('upperarm').clone().applyMatrix4(pose[human(`upperarm${side}`)]!)
  const upper = rest('upperarm').distanceTo(rest('lowerarm'))
  const lower = rest('lowerarm').distanceTo(rest('handslot'))
  const line = hand.clone().sub(shoulder)
  const far = Math.min(line.length(), (upper + lower) * 0.995)
  line.normalize()
  const cos = Math.min(1, Math.max(-1, (upper * upper + far * far - lower * lower) / (2 * upper * far)))
  const bend = elbow.clone().addScaledVector(line, -elbow.dot(line)).normalize()
  const joint = shoulder.clone().addScaledVector(line, cos * upper).addScaledVector(bend, Math.sqrt(1 - cos * cos) * upper)
  const end = shoulder.clone().addScaledVector(line, far)
  pose[human(`upperarm${side}`)] = carry(rest('upperarm'), turnTo(out, back, joint.clone().sub(shoulder), elbow), shoulder)
  const forearm = carry(rest('lowerarm'), turnTo(out, back, end.clone().sub(joint), elbow), joint)
  for (const name of ['lowerarm', 'wrist', 'hand']) pose[human(name + side)] = forearm
}

/** Mezcla dos posturas, hueso a hueso. */
export function blend(from: readonly Matrix4[], to: readonly Matrix4[], t: number): Matrix4[] {
  const [p0, p1, s0, s1] = [v(0, 0, 0), v(0, 0, 0), v(1, 1, 1), v(1, 1, 1)]
  const [q0, q1] = [new Quaternion(), new Quaternion()]
  return from.map((m, k) => {
    m.decompose(p0, q0, s0)
    to[k]!.decompose(p1, q1, s1)
    return new Matrix4().compose(p0.lerp(p1, t), q0.slerp(q1, t), s0.lerp(s1, t))
  })
}

/** Segundos de un ciclo de tiro, y momentos en los que sale la flecha y en los que saca otra. */
export const SHOT = { seconds: 1.7, loose: 0.6, drawn: 1 }

/** El arquero tensa, suelta, coge otra flecha del carcaj y la monta. */
export function shootPose(who: Character, seconds: number): Matrix4[] {
  const pose = who.pose('2H_Ranged_Aiming', 0.8)
  const string = v(0.02, 1.43, 0.66)
  const cheek = v(-0.13, 1.44, 0.2)
  const bow = along([[0, v(0.09, 1.42, 0.86)], [SHOT.loose, v(0.09, 1.43, 0.87)], [0.68, v(0.1, 1.45, 0.9)], [1, v(0.16, 1.26, 0.8)], [1.15, v(0.16, 1.26, 0.8)], [1.55, v(0.09, 1.42, 0.86)], [SHOT.seconds, v(0.09, 1.42, 0.86)]], seconds)
  const hand = along([[0, string], [0.34, cheek], [SHOT.loose, cheek.clone().add(v(-0.01, 0, -0.03))], [0.66, v(-0.27, 1.47, 0.08)], [0.95, v(-0.3, 1.68, -0.26)], [1.1, v(-0.3, 1.66, -0.27)], [1.55, string], [SHOT.seconds, string]], seconds)
  // Al soltar, el arco cabecea; al buscar otra flecha se ladea.
  const nod = along([[0, 0], [SHOT.loose, 0], [0.7, 0.28], [1, 0.12], [1.55, 0], [SHOT.seconds, 0]], seconds)
  const cant = along([[0, 0.08], [0.7, 0.08], [1, 0.5], [1.15, 0.5], [1.55, 0.08], [SHOT.seconds, 0.08]], seconds)

  reach(who, pose, 'l', bow, v(0.5, -1, 0))
  reach(who, pose, 'r', hand, v(-1, along([[0, 0.1], [0.95, 0.9], [1.1, 0.9], [1.55, 0.1]], seconds), -0.25))
  // El arco va de pie: en reposo está tumbado a lo largo de z y dispara hacia arriba.
  const aim = new Matrix4().makeRotationZ(-cant).multiply(new Matrix4().makeRotationX(nod)).multiply(turnTo(v(0, 1, 0), v(0, 0, 1), v(0, 0, 1), v(0, 1, 0)))
  pose[human('handslotl')] = carry(who.joints[human('handslotl')]!.clone().add(BOW_GRIP), aim, bow)
  // La flecha apunta al arco; recién sacada del carcaj, hacia abajo.
  const nocked = bow.clone().add(v(-0.04, 0.02, 0)).sub(hand)
  const drawn = v(0.35, -1, 0.25)
  const from = along([[0, 0], [0.7, 0], [0.95, 1], [1.12, 1], [1.45, 0]], seconds)
  pose[human('handslotr')] = carry(who.joints[human('handslotr')]!, turnTo(v(0, 0, 1), v(0, 1, 0), nocked.normalize().lerp(drawn.normalize(), from), v(0, 1, 0.01)), hand)
  return pose
}
