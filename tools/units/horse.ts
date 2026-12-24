import { Matrix4, Vector3, type BufferGeometry } from 'three/webgpu'
import { createRng } from '../../src/sim/random.ts'
import { Shape, solid, tinted, type Ring, type Shade } from '../../src/render/shape.ts'
import { mask } from './paint.ts'

/**
 * El caballo: geometría y pasos, todo por código. Mide en las mismas unidades que
 * los personajes de KayKit y mira hacia +z.
 */
export type Weights = [bone: number, weight: number][]
export interface Piece {
  geometry: BufferGeometry
  weigh(p: Vector3): Weights
}

const v = (x: number, y: number, z: number) => new Vector3(x, y, z)

const LEGS = ['delante_izq', 'delante_der', 'detras_izq', 'detras_der'] as const
export const HORSE_BONES = ['caballo', 'cuello', 'cabeza', 'cola', 'cola_baja', ...LEGS.flatMap((leg) => [`muslo_${leg}`, `cana_${leg}`, `casco_${leg}`])]
const bone = (name: string) => HORSE_BONES.indexOf(name)

/** Articulaciones en reposo. */
const BODY = v(0, 0.95, 0)
const NECK = v(0, 1.12, 0.5)
const HEAD = v(0, 1.86, 1.0)
const TAIL = v(0, 1.18, -0.9)
const TAIL_LOW = v(0, 0.86, -1.1)
interface Leg {
  hip: Vector3
  knee: Vector3
  fetlock: Vector3
  /** Hacia dónde dobla: la rodilla, adelante; el corvejón, atrás. */
  bend: 1 | -1
}
const front = (x: number): Leg => ({ hip: v(x, 0.9, 0.46), knee: v(x, 0.47, 0.47), fetlock: v(x, 0.15, 0.45), bend: 1 })
const hind = (x: number): Leg => ({ hip: v(x, 0.95, -0.56), knee: v(x, 0.48, -0.76), fetlock: v(x, 0.15, -0.68), bend: -1 })
const JOINTS: Record<(typeof LEGS)[number], Leg> = { delante_izq: front(0.2), delante_der: front(-0.2), detras_izq: hind(0.21), detras_der: hind(-0.21) }

/** Altura a la que se sienta el jinete. */
export const SEAT = v(0, 1.3, -0.06)

const COAT = tinted(mask('coat'))
const DARK = tinted(mask('coat'), 0.34)
const HOOF = solid('#2c2622')
const LEATHER = solid('#5b3524')

/** Anillo perpendicular al plano por el que avanza el caballo; `tilt` lo inclina hacia delante. */
const ring = (y: number, z: number, wide: number, tall: number, tilt = 0): Ring => ({ center: v(0, y, z), u: v(wide, 0, 0), v: v(0, Math.cos(tilt) * tall, -Math.sin(tilt) * tall) })
const smooth = (from: number, to: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - from) / (to - from)))
  return t * t * (3 - 2 * t)
}

/** Con silla para montar o sin ella, para tirar de un carro. */
export function createHorse(ridden = true): Piece[] {
  const pieces: Piece[] = []
  const add = (shape: Shape, weigh: Piece['weigh']) => pieces.push({ geometry: shape.build(), weigh })
  const rigid = (name: string): Piece['weigh'] => () => [[bone(name), 1]]
  const belly: Shade = (p) => 0.72 + 0.4 * smooth(0.6, 1.25, p.y)

  const torso = new Shape()
  torso.loft([ring(1.1, -0.97, 0.12, 0.13), ring(1.05, -0.86, 0.27, 0.27), ring(1.0, -0.6, 0.36, 0.36), ring(0.95, -0.24, 0.33, 0.33), ring(0.93, 0.1, 0.34, 0.34), ring(0.97, 0.42, 0.33, 0.36), ring(1.04, 0.66, 0.25, 0.31), ring(1.07, 0.79, 0.12, 0.17)], 10, COAT, belly)
  add(torso, rigid('caballo'))

  // Cuello y cabeza en una sola pieza: así no se ve la costura al moverlos.
  const neck = new Shape()
  neck.loft([ring(1.06, 0.42, 0.25, 0.33, 0.75), ring(1.33, 0.68, 0.185, 0.27, 0.95), ring(1.6, 0.86, 0.14, 0.2, 1.0), ring(1.86, 0.98, 0.125, 0.165, 1.0)], 8, COAT, (p) => 0.85 + 0.25 * smooth(1.1, 1.9, p.y))
  add(neck, (p) => {
    const up = smooth(1.05, 1.35, p.y + (p.z - 0.6) * 0.35)
    const top = smooth(1.62, 1.9, p.y)
    return [[bone('caballo'), 1 - up], [bone('cuello'), up * (1 - top)], [bone('cabeza'), up * top]]
  })
  const head = new Shape()
  head.loft([ring(1.93, 0.9, 0.09, 0.1, 0.5), ring(1.9, 1.02, 0.145, 0.175, 0.45), ring(1.8, 1.2, 0.125, 0.165, 0.5), ring(1.68, 1.4, 0.095, 0.12, 0.5), ring(1.6, 1.53, 0.095, 0.105, 0.45), ring(1.57, 1.59, 0.06, 0.065, 0.4)], 8, (r) => (r === 4 ? tinted(mask('coat'), 0.6) : COAT), (p) => 0.9 + 0.25 * smooth(1.6, 2.0, p.y))
  for (const side of [-1, 1]) {
    head.tube(v(0.075 * side, 2.0, 0.93), v(0.1 * side, 2.2, 0.95), 0.05, 0, 4, COAT)
    head.box(v(0.13 * side, 1.86, 1.13), v(0.03, 0.05, 0.05), solid('#17110e'))
    // Cabezada de cuero.
    head.tube(v(0.138 * side, 1.98, 1.03), v(0.108 * side, 1.7, 1.37), 0.02, 0.018, 4, LEATHER, undefined, false)
  }
  head.loft([ring(1.7, 1.36, 0.115, 0.142, 0.5), ring(1.68, 1.41, 0.112, 0.138, 0.5)], 8, LEATHER, undefined, false)
  add(head, rigid('cabeza'))

  // Crin en mechones: una hilera de cuñas por el filo del cuello.
  const mane = new Shape()
  const rng = createRng('crin')
  for (let k = 0; k < 7; k++) {
    const t = k / 6
    const y = 1.44 + t * 0.62
    const z = 0.36 + t * 0.52
    mane.box(v(rng.range(-0.015, 0.015), y, z), v(0.085, 0.23, 0.2), DARK, 0, 0.55, () => 1 + rng.range(-0.12, 0.2))
  }
  mane.box(v(0, 2.04, 1.03), v(0.08, 0.13, 0.2), DARK, 0, 0.6)
  add(mane, (p) => {
    const top = smooth(1.65, 1.95, p.y)
    const up = smooth(1.3, 1.5, p.y)
    return [[bone('caballo'), 1 - up], [bone('cuello'), up * (1 - top)], [bone('cabeza'), up * top]]
  })

  const tail = new Shape()
  const hair = (y: number, z: number, r: number, tilt: number): Ring => ({ center: v(0, y, z), u: v(r, 0, 0), v: v(0, Math.sin(tilt) * r, Math.cos(tilt) * r) })
  tail.loft([hair(1.2, -0.88, 0.05, 0.9), hair(1.14, -1.03, 0.085, 0.8), hair(0.9, -1.14, 0.12, 0.25), hair(0.62, -1.18, 0.105, 0.05), hair(0.42, -1.16, 0.03, 0)], 6, DARK, (p) => 0.85 + 0.5 * smooth(0.4, 1.2, p.y))
  add(tail, (p) => {
    const low = smooth(1.0, 0.72, p.y)
    return [[bone('cola'), 1 - low], [bone('cola_baja'), low]]
  })

  for (const name of LEGS) {
    const { hip, knee, fetlock, bend } = JOINTS[name]
    const fore = bend === 1
    const cut = (y: number, z: number, rx: number, rz: number): Ring => ({ center: v(hip.x, y, z), u: v(rx, 0, 0), v: v(0, 0, rz) })
    const leg = new Shape()
    const rings = fore
      ? [cut(1.02, 0.46, 0.13, 0.2), cut(0.82, 0.46, 0.125, 0.165), cut(0.6, 0.47, 0.085, 0.105), cut(0.47, 0.475, 0.075, 0.085), cut(0.3, 0.46, 0.055, 0.06), cut(0.17, 0.45, 0.068, 0.075), cut(0.1, 0.47, 0.066, 0.075)]
      : [cut(1.1, -0.58, 0.14, 0.27), cut(0.86, -0.57, 0.14, 0.23), cut(0.64, -0.66, 0.095, 0.135), cut(0.5, -0.755, 0.07, 0.09), cut(0.32, -0.72, 0.056, 0.064), cut(0.17, -0.68, 0.068, 0.075), cut(0.1, -0.66, 0.066, 0.075)]
    leg.loft(rings, 7, (r) => (r >= 3 ? DARK : COAT), (p) => 0.8 + 0.25 * smooth(0.4, 1.0, p.y) + (p.y < 0.5 ? 0.25 : 0))
    add(leg, (p) => {
      const low = smooth(knee.y + 0.09, knee.y - 0.07, p.y)
      const foot = smooth(fetlock.y + 0.05, fetlock.y - 0.03, p.y)
      return [[bone(`muslo_${name}`), 1 - low], [bone(`cana_${name}`), low * (1 - foot)], [bone(`casco_${name}`), low * foot]]
    })
    const hoof = new Shape()
    hoof.loft([cut(0.12, fetlock.z + 0.02, 0.075, 0.085), cut(0, fetlock.z + 0.045, 0.1, 0.12)], 7, HOOF)
    add(hoof, rigid(`casco_${name}`))
  }

  // Gualdrapa con el color del jugador, silla y cincha.
  const cloth = new Shape()
  const drape = (z: number): Ring[] => {
    const k = Math.abs(z + 0.08) / 0.42
    return [ring(0.985 + 0.02 * k, z, 0.385, 0.375)]
  }
  const around = [-0.52, -0.3, -0.06, 0.18, 0.36].flatMap(drape)
  cloth.loft(around, 14, (r) => {
    // La vuelta empieza por el costado; la parte de abajo queda al aire y se quita después.
    const edge = r === 0 || r === around.length - 2
    return tinted(mask(edge ? 'secondary' : 'primary'), 1)
  }, (p) => 0.75 + 0.35 * smooth(0.7, 1.3, p.y), false)
  add(cutBelow(cloth, 0.78), rigid('caballo'))
  if (!ridden) return pieces
  const saddle = new Shape()
  saddle.loft([ring(1.29, -0.34, 0.12, 0.15), ring(1.27, -0.27, 0.2, 0.13), ring(1.28, -0.08, 0.2, 0.09), ring(1.29, 0.1, 0.16, 0.1), ring(1.3, 0.17, 0.08, 0.14)], 8, LEATHER, (p) => 0.8 + 0.5 * smooth(1.25, 1.45, p.y))
  add(saddle, rigid('caballo'))
  return pieces
}

/** Quita las caras que quedan enteras por debajo de una altura. */
function cutBelow(shape: Shape, height: number): Shape {
  const kept = new Shape()
  const g = shape.build()
  const p = g.getAttribute('position')
  const c = g.getAttribute('color')
  const at = (i: number) => new Vector3().fromBufferAttribute(p, i)
  for (let i = 0; i < p.count; i += 3) {
    const corner = [at(i), at(i + 1), at(i + 2)] as const
    if (corner.every((q) => q.y < height)) continue
    const shades = [0, 1, 2].map((k) => c.getX(i + k) * 2)
    const paint = tinted(c.getW(i))
    let k = 0
    kept.tri(corner[0], corner[1], corner[2], paint, () => shades[k++]!)
    // Por dentro también se ve al ondear.
    k = 0
    kept.tri(corner[0], corner[2], corner[1], paint, () => shades[[0, 2, 1][k++]!]! * 0.6)
  }
  return kept
}

interface Gait {
  /** Duración de un ciclo. */
  seconds: number
  /** Parte del ciclo que cada casco pasa en el suelo. */
  duty: number
  reach: number
  lift: number
  /** Momento en el que pisa cada pata, en el orden de `LEGS`. */
  strike: [number, number, number, number]
  bob(t: number): number
  pitch(t: number): number
  neck(t: number): number
  head(t: number): number
  tail: number
  /** Cuánto se echa adelante el jinete y cuánto bota. */
  lean: number
  bounce(t: number): number
}

const wave = (t: number, shift = 0) => Math.sin((t - shift) * Math.PI * 2)

export const GAITS: Record<'quieto' | 'paso' | 'trote' | 'galope', Gait> = {
  quieto: { seconds: 3.2, duty: 1, reach: 0, lift: 0, strike: [0, 0, 0, 0], bob: (t) => 0.008 * wave(t), pitch: () => 0, neck: (t) => 0.05 * wave(t, 0.1) + 0.03 * wave(2 * t), head: (t) => 0.06 * wave(t, 0.3), tail: 0, lean: 0, bounce: () => 0 },
  paso: { seconds: 1, duty: 0.6, reach: 0.32, lift: 0.13, strike: [0.25, 0.75, 0, 0.5], bob: (t) => -0.02 + 0.012 * wave(2 * t), pitch: (t) => 0.012 * wave(2 * t, 0.1), neck: (t) => 0.06 + 0.05 * wave(2 * t, 0.05), head: (t) => -0.03 * wave(2 * t, 0.1), tail: 0.1, lean: 0.02, bounce: (t) => 0.01 * wave(2 * t, 0.1) },
  trote: { seconds: 0.6, duty: 0.4, reach: 0.42, lift: 0.22, strike: [0, 0.5, 0.5, 0], bob: (t) => -0.015 + 0.045 * wave(2 * t, 0.2), pitch: (t) => 0.012 * wave(2 * t), neck: (t) => 0.04 + 0.03 * wave(2 * t, 0.3), head: (t) => 0.04 * wave(2 * t, 0.2), tail: 0.35, lean: 0.08, bounce: (t) => 0.035 * wave(2 * t, 0.28) },
  galope: { seconds: 0.5, duty: 0.27, reach: 0.5, lift: 0.34, strike: [0.5, 0.38, 0.12, 0], bob: (t) => -0.01 + 0.07 * wave(t, 0.66), pitch: (t) => 0.13 * wave(t, 0.33), neck: (t) => 0.24 + 0.13 * wave(t, 0.12), head: (t) => -0.12 + 0.08 * wave(t, 0.2), tail: 0.8, lean: 0.24, bounce: (t) => 0.04 * wave(t, 0.72) },
}
export type GaitName = keyof typeof GAITS

/** Distancia que avanza en un ciclo. */
export const strideOf = ({ duty, reach }: Gait) => (reach === 0 ? 0 : (2 * reach) / duty)

const turnX = (pivot: Vector3, angle: number, to = pivot) => new Matrix4().makeTranslation(to).multiply(new Matrix4().makeRotationX(angle)).multiply(new Matrix4().makeTranslation(-pivot.x, -pivot.y, -pivot.z))
/** Ángulo de un vector en el plano de perfil; girar en X le suma lo que se gire. */
const slant = (d: Vector3) => Math.atan2(d.z, d.y)

/** Postura en un momento del ciclo (0 a 1): una matriz por hueso y la de la silla. */
export function poseHorse(gait: Gait, t: number): { bones: Matrix4[]; saddle: Matrix4 } {
  const bones = HORSE_BONES.map(() => new Matrix4())
  const lifted = v(BODY.x, BODY.y + gait.bob(t), BODY.z)
  const body = turnX(BODY, gait.pitch(t), lifted)
  bones[bone('caballo')] = body
  const neck = body.clone().multiply(turnX(NECK, gait.neck(t)))
  bones[bone('cuello')] = neck
  bones[bone('cabeza')] = neck.clone().multiply(turnX(HEAD, gait.head(t)))
  const sway = gait.reach === 0 ? 0.28 * wave(t) * Math.max(0, wave(t, 0.6)) : 0.08 * wave(t)
  const swing = (pivot: Vector3, angle: number, side: number) => turnX(pivot, angle).multiply(new Matrix4().makeTranslation(pivot).multiply(new Matrix4().makeRotationZ(side)).multiply(new Matrix4().makeTranslation(-pivot.x, -pivot.y, -pivot.z)))
  const tail = body.clone().multiply(swing(TAIL, gait.tail + 0.06 * gait.tail * wave(t, 0.3), sway))
  bones[bone('cola')] = tail
  bones[bone('cola_baja')] = tail.clone().multiply(swing(TAIL_LOW, 0.35 * gait.tail * wave(t, 0.5), sway * 1.6))

  LEGS.forEach((name, i) => {
    const { hip, knee, fetlock, bend } = JOINTS[name]
    const p = (((t - gait.strike[i]!) % 1) + 1) % 1
    let z = 0
    let y = 0
    let tip = 0
    if (gait.reach > 0) {
      if (p < gait.duty) {
        const s = p / gait.duty
        z = gait.reach * (1 - 2 * s)
        tip = 0.55 * smooth(0.62, 1, s)
        y = 0.05 * smooth(0.62, 1, s)
      } else {
        const s = (p - gait.duty) / (1 - gait.duty)
        z = gait.reach * (2 * smooth(0, 1, s) - 1)
        y = 0.05 * (1 - s) + gait.lift * Math.sin(Math.PI * Math.min(1, s * 1.08)) * (bend === 1 ? 1 : 0.85)
        tip = 0.55 + (1.15 - 0.55) * Math.sin(Math.PI * Math.min(1, s * 1.5)) - 0.75 * smooth(0.35, 1, s)
        if (s > 0.9) y = Math.max(0, y)
      }
    }
    const from = hip.clone().applyMatrix4(body)
    // El casco gira sobre su punta; de ahí sale dónde queda el menudillo.
    const toe = v(hip.x, y, fetlock.z + 0.1 + z)
    const target = v(0, fetlock.y, -0.1).applyMatrix4(new Matrix4().makeRotationX(tip)).add(toe)
    const upper = hip.distanceTo(knee)
    const lower = knee.distanceTo(fetlock)
    const reach = new Vector3().subVectors(target, from)
    const d = Math.min(reach.length(), (upper + lower) * 0.998)
    const open = Math.acos(Math.min(1, Math.max(-1, (upper * upper + d * d - lower * lower) / (2 * upper * d))))
    // Con la pata hacia abajo, un ángulo menor lleva la rodilla hacia delante.
    const thigh = slant(reach) - bend * open
    const joint = v(hip.x, from.y + Math.cos(thigh) * upper, from.z + Math.sin(thigh) * upper)
    const end = from.clone().addScaledVector(reach.normalize(), d)
    bones[bone(`muslo_${name}`)] = turnX(hip, thigh - slant(new Vector3().subVectors(knee, hip)), from)
    bones[bone(`cana_${name}`)] = turnX(knee, slant(new Vector3().subVectors(end, joint)) - slant(new Vector3().subVectors(fetlock, knee)), joint)
    bones[bone(`casco_${name}`)] = turnX(fetlock, tip, end)
  })

  const seat = SEAT.clone().applyMatrix4(body)
  seat.y += gait.bounce(t)
  return { bones, saddle: turnX(SEAT, gait.pitch(t) * 0.45 + gait.lean, seat) }
}
