import { Matrix4, Vector3 } from 'three/webgpu'
import { blend, ease, reach } from './fight.ts'
import { human, type Character } from './kaykit.ts'

/**
 * Posturas con escudo. Los de KayKit lo llevan tumbado a lo largo del brazo; aquí tiene un hueso
 * para él solo, detrás de los del cuerpo, y así va de pie y por delante del que lo lleva.
 * El escudo se modela de pie, mirando hacia +z y con el puño en el origen.
 */
const v = (x: number, y: number, z: number) => new Vector3(x, y, z)

/** Dónde pone la mano quien se cubre, y hacia dónde mira el escudo: medidas del pecho en reposo. */
const HOLD = v(0.4, 0.79, 0.36)
const FACING = v(0.36, 0, 0.93)
/** Del puño al escudo. */
const GAP = 0.11

const frame = (at: Vector3, face: Vector3, up: Vector3) => {
  const z = face.clone().normalize()
  const x = new Vector3().crossVectors(up, z).normalize()
  return new Matrix4().makeBasis(x, new Vector3().crossVectors(z, x), z).setPosition(at)
}

/** El escudo sujeto a la mano, sin más: así lo llevan los jinetes y así cae. */
export function held(who: Character, pose: readonly Matrix4[]): Matrix4 {
  const slot = human('handslotl')
  // Con el brazo caído, lo que en reposo mira hacia arriba queda hacia fuera.
  return pose[slot]!.clone().multiply(frame(who.joints[slot]!.clone().add(v(0, GAP, 0)), v(0, 1, 0), v(-1, 0, 0)))
}

/** Se cubre: el brazo izquierdo sube el escudo y lo mantiene derecho, haga lo que haga el cuerpo. */
export function guard(who: Character, pose: Matrix4[]): Matrix4[] {
  const chest = pose[human('chest')]!
  const hand = HOLD.clone().applyMatrix4(chest)
  reach(who, pose, 'l', hand, v(0.9, -1, -0.3))
  const face = FACING.clone().transformDirection(chest)
  const up = v(0, 1, 0).transformDirection(chest).lerp(v(0, 1, 0), 0.6)
  face.y *= 0.3
  return [...pose, frame(hand.addScaledVector(face, GAP), face, up)]
}

/** Al caer, el escudo se queda con la mano que lo llevaba. */
export function dropGuard(who: Character, pose: Matrix4[], t: number): Matrix4[] {
  const loose = [...pose.map((m) => m.clone()), held(who, pose)]
  return blend(guard(who, pose), loose, ease(t / 0.45))
}
