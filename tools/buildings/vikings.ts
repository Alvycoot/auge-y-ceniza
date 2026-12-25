import { Vector3 } from 'three/webgpu'
import { createRng } from '../../src/sim/random.ts'
import { solid, type Shape } from '../../src/render/shape.ts'
import { CLOTH, DARK_STONE, DARK_WOOD, GOLD, IRON, PLANK, SHADE, STONE, TRIM, WOOD } from '../../src/render/tones.ts'
import { balls, brazier, catapultFrame, dummy, goldBox, horse, ladder, target, torch, weapons } from './goods.ts'
import { hip, shingles } from './masonry.ts'
import { base, on, own, type Style } from './style.ts'
import { beam, block, doorway, fence, hay, v, type Box, type Ground } from './timber.ts'

/** El norte: troncos, tejados altísimos de tablillas, escudos en las paredes y cabezas de dragón. */

const LOG = solid('#8a5a3c')
const DARK_LOG = solid('#74482f')
const TAR = solid('#54382b')
const TURF = solid('#6f8f45')
const BONE = solid('#e8ddc2')
const HIDE = solid('#a87f55')
const GROUND: Ground = { floor: solid('#7f6b4c'), edge: [solid('#8d8a80'), solid('#74716a')] }

/** Paredes de troncos tumbados, cruzados en las esquinas. */
function logs(s: Shape, { x, y, z, w, h, d }: Box, rows = Math.round(h / 0.17)): void {
  block(s, { x, y, z, w: w - 0.08, h, d: d - 0.08 }, SHADE)
  const r = h / rows / 2
  for (let k = 0; k < rows; k++) {
    const up = y + r * (2 * k + 1)
    const paint = k % 2 ? LOG : DARK_LOG
    for (const side of [-1, 1]) {
      s.tube(v(x - w / 2 - 0.1, up, z + (side * d) / 2), v(x + w / 2 + 0.1, up, z + (side * d) / 2), r * 1.12, r * 1.12, 6, paint)
      s.tube(v(x + (side * w) / 2, up, z - d / 2 - 0.1), v(x + (side * w) / 2, up, z + d / 2 + 0.1), r * 1.12, r * 1.12, 6, paint, () => 0.94)
    }
  }
}

/** Paredes de tablas de pie con postes en las esquinas. */
function staves(s: Shape, { x, y, z, w, h, d }: Box, paint = LOG): void {
  block(s, { x, y, z, w, h, d }, paint)
  const row = (long: number, place: (u: number) => [number, number], across: boolean) => {
    const n = Math.round(long / 0.24)
    for (let k = 0; k < n; k++) {
      const [px, pz] = place(-long / 2 + (long * (k + 0.5)) / n)
      const light = k % 2 ? 0.88 : 1.06
      s.box(v(px, y + h / 2, pz), v(across ? 0.05 : (long / n) * 0.86, h, across ? (long / n) * 0.86 : 0.05), paint, 0, 1, () => light)
    }
  }
  for (const side of [-1, 1]) {
    row(w, (u) => [x + u, z + side * (d / 2 + 0.015)], false)
    row(d, (u) => [x + side * (w / 2 + 0.015), z + u], true)
    for (const front of [-1, 1]) s.tube(v(x + (side * w) / 2, y, z + (front * d) / 2), v(x + (side * w) / 2, y + h + 0.05, z + (front * d) / 2), 0.075, 0.07, 6, TAR)
  }
}

interface RoofOptions {
  over?: number
  cols?: number
  rows?: number
  seed?: string
  along?: 'x' | 'z'
  /** Lo que suben las puntas de la cumbrera, como la borda de un barco. */
  bow?: number
  /** Cabezas de dragón en las dos puntas, o solo tablas cruzadas. */
  dragons?: boolean
  /** Hilera de tablillas del segundo color, contando desde el alero. */
  band?: number
}
/** Lo que se levanta el tejado para librar los troncos de la pared. */
const CLEAR = 0.1

/** Tejado alto de tablillas, con la cumbrera combada y las tablas de los hastiales cruzadas. */
function steep(s: Shape, { x, y, z, w, h, d }: Box, { over = 0.2, cols = 7, rows = 4, seed = 'tablillas', along = 'x', bow = 0.14, dragons = false, band = -1 }: RoofOptions = {}): void {
  const rng = createRng(seed)
  const [long, deep] = along === 'x' ? [w / 2 + over, d / 2] : [d / 2 + over, w / 2]
  const reach = deep + over * 0.8
  const rise = (u: number) => bow * (u / long) ** 2
  const low = (u: number) => y + CLEAR - (h * over * 0.8) / deep + rise(u) * 0.35
  const top = (u: number) => y + CLEAR + h + rise(u)
  const at = (u: number, up: number, t: number) => (along === 'x' ? v(x + u, up, z + t) : v(x + t, up, z - u))
  const paint = (row: number) => (row === band ? TRIM : CLOTH)
  for (let k = 0; k < cols; k++) {
    const [a, b] = [-long + (2 * long * k) / cols, -long + (2 * long * (k + 1)) / cols]
    shingles(s, [at(a, low(a), reach), at(b, low(b), reach), at(b, top(b), 0), at(a, top(a), 0)], rows, rng, paint)
    shingles(s, [at(b, low(b), -reach), at(a, low(a), -reach), at(a, top(a), 0), at(b, top(b), 0)], rows, rng, paint)
    beam(s, at(a, top(a) + 0.05, 0), at(b, top(b) + 0.05, 0), 0.075, TRIM)
  }
  for (const end of [-1, 1]) {
    const u = end * (long + 0.02)
    for (const side of [-1, 1]) {
      const [foot, tip] = [at(u, low(u) - 0.04, side * (reach + 0.02)), at(u, top(u), 0)]
      const past = tip.clone().addScaledVector(new Vector3().subVectors(tip, foot).normalize(), dragons ? 0.02 : 0.32)
      beam(s, foot, past, 0.06, dragons ? TRIM : TAR)
      if (!dragons) beam(s, past, past.clone().add(at(0, 0.1, -side * 0.1).sub(at(0, 0, 0))), 0.045, TAR)
    }
    if (dragons) dragon(s, at(u, top(u) - 0.05, 0), at(end, 0, 0).sub(at(0, 0, 0)), 1)
  }
}

/** Los dos triángulos de tablas bajo un tejado alto. */
function gables(s: Shape, { x, y, z, w, h: rise, d }: Box, along: 'x' | 'z' = 'x', paint = PLANK): void {
  const n = 6
  const h = rise + CLEAR
  const wide = along === 'x' ? d : w
  const at = (t: number, up: number, side: number) => (along === 'x' ? v(x + side * (w / 2 + 0.01), y + up, z - side * t) : v(x + side * t, y + up, z + side * (d / 2 + 0.01)))
  for (const side of [-1, 1]) {
    for (let k = 0; k < n; k++) {
      const [a, b] = [-wide / 2 + (wide * k) / n, -wide / 2 + (wide * (k + 1)) / n]
      const high = (t: number) => h * (1 - Math.abs(t) / (wide / 2))
      s.quad(at(a, 0, side), at(b, 0, side), at(b, high(b), side), at(a, high(a), side), paint, () => (k % 2 ? 0.86 : 1.05))
    }
  }
}

/** Cabeza de dragón tallada en la punta de una viga: cuello curvo, morro, cresta y lengua. */
function dragon(s: Shape, at: Vector3, out: Vector3, size: number): void {
  const side = new Vector3(0, 1, 0).cross(out)
  const p = (forward: number, up: number, across = 0) => at.clone().addScaledVector(out, forward * size).add(v(0, up * size, 0)).addScaledVector(side, across * size)
  const neck = [p(-0.1, 0), p(0.12, 0.16), p(0.22, 0.36), p(0.2, 0.54)]
  for (let k = 0; k < 3; k++) s.tube(neck[k]!, neck[k + 1]!, (0.11 - k * 0.014) * size, (0.096 - k * 0.014) * size, 6, TAR, () => 1.15, false)
  s.tube(p(0.1, 0.56), p(0.46, 0.5), 0.105 * size, 0.055 * size, 6, TAR, () => 1.25)
  s.tube(p(0.16, 0.46), p(0.4, 0.38), 0.05 * size, 0.03 * size, 5, TAR)
  for (const t of [-1, 1]) {
    s.tube(p(0.14, 0.62, t * 0.05), p(-0.06, 0.78, t * 0.09), 0.03 * size, 0.004, 4, BONE)
    s.blob(p(0.24, 0.6, t * 0.075), v(0.03, 0.03, 0.03).multiplyScalar(size), 0, 0, createRng('ojo'), GOLD)
  }
  for (let k = 0; k < 3; k++) {
    const q = neck[k]!.clone().lerp(neck[k + 1]!, 0.6)
    s.tube(q, q.clone().addScaledVector(out, -0.2 * size).add(v(0, 0.08 * size, 0)), 0.045 * size, 0.004, 4, TRIM)
  }
}

/** Escudo redondo colgado de una pared: cuartos de los dos colores y bloca de hierro. */
function shield(s: Shape, at: Vector3, out: Vector3, r = 0.2, swap = false): void {
  const side = new Vector3(0, 1, 0).cross(out).normalize()
  const up = new Vector3().crossVectors(out, side)
  const n = 12
  const rim = (k: number, size: number, front: number) => at.clone().addScaledVector(side, Math.cos((k / n) * Math.PI * 2) * size).addScaledVector(up, Math.sin((k / n) * Math.PI * 2) * size).addScaledVector(out, front)
  const middle = at.clone().addScaledVector(out, 0.07)
  for (let k = 0; k < n; k++) {
    const paint = Math.floor((k / n) * 4) % 2 === (swap ? 1 : 0) ? CLOTH : TRIM
    s.tri(rim(k, r * 0.88, 0.05), rim(k + 1, r * 0.88, 0.05), middle, paint)
    s.quad(rim(k, r, 0.035), rim(k + 1, r, 0.035), rim(k + 1, r * 0.88, 0.05), rim(k, r * 0.88, 0.05), DARK_WOOD)
    s.quad(rim(k, r, 0), rim(k + 1, r, 0), rim(k + 1, r, 0.035), rim(k, r, 0.035), DARK_WOOD, () => 0.8)
  }
  s.tube(at.clone().addScaledVector(out, 0.05), at.clone().addScaledVector(out, 0.12), r * 0.26, r * 0.14, 6, IRON)
}
const SOUTH = v(0, 0, 1)

/** Empalizada de estacas afiladas. */
function palisade(s: Shape, from: Vector3, to: Vector3, tall = 0.95, seed = 'estacas'): void {
  const rng = createRng(seed)
  const n = Math.round(from.distanceTo(to) / 0.17)
  for (let k = 0; k <= n; k++) {
    const p = from.clone().lerp(to, k / n)
    const high = tall * rng.range(0.9, 1.08)
    const paint = rng.next() < 0.5 ? LOG : DARK_LOG
    s.tube(p, p.clone().add(v(0, high, 0)), 0.085, 0.08, 5, paint, () => 1, false)
    s.tube(p.clone().add(v(0, high, 0)), p.clone().add(v(0, high + 0.17, 0)), 0.08, 0, 5, PLANK, () => 1.15)
  }
}

/** Poste tallado, con anillos de color y remate en punta. */
function totem(s: Shape, x: number, y: number, z: number, h: number, r = 0.075): void {
  s.tube(v(x, y, z), v(x, y + h, z), r, r * 0.86, 6, TAR)
  for (const [t, paint] of [[0.3, CLOTH], [0.5, TRIM], [0.72, CLOTH]] as const) s.tube(v(x, y + h * t, z), v(x, y + h * t + 0.09, z), r * 1.22, r * 1.22, 6, paint)
  s.tube(v(x, y + h, z), v(x, y + h + 0.16, z), r * 1.15, 0, 6, GOLD)
}

const casa: Style['designs'][string] = async (kit) => [
  ...base(3, 'casa-v', GROUND),
  ...own((s) => {
    // La puerta va en el hastial, de cara al sur.
    const hut: Box = { x: 0.1, y: 0.1, z: -0.3, w: 1.75, h: 0.72, d: 1.9 }
    block(s, { ...hut, y: 0, h: 0.14, w: 1.95, d: 2.1 }, STONE)
    logs(s, hut, 4)
    const roof = { ...hut, y: 0.8, h: 1.45 }
    gables(s, { ...roof, d: hut.d + 0.06 }, 'z')
    steep(s, roof, { along: 'z', cols: 6, rows: 5, seed: 'casa-v', over: 0.22 })
    doorway(s, 0.1, 0.1, 0.71, 0.46, 0.82)
    shield(s, v(0.1, 1.42, 0.69), SOUTH, 0.2)
    shield(s, v(-0.5, 0.56, 0.74), SOUTH, 0.15, true)
    // Leña bajo el alero y un secadero de pescado.
    for (const [y, n] of [[0.1, 4], [0.28, 3], [0.44, 2]] as const) for (let k = 0; k < n; k++) s.tube(v(-1.18, y, -0.9 + k * 0.19 + y * 0.5), v(-0.86, y, -0.9 + k * 0.19 + y * 0.5), 0.09, 0.09, 6, k % 2 ? LOG : PLANK)
    for (const x of [-1.2, -0.55]) for (const side of [-1, 1]) beam(s, v(x, 0, 0.98 + side * 0.16), v(x, 0.72, 0.98 - side * 0.04), 0.03)
    beam(s, v(-1.26, 0.68, 0.98), v(-0.48, 0.68, 0.98), 0.025)
    for (let k = 0; k < 4; k++) s.tube(v(-1.1 + k * 0.16, 0.66, 0.98), v(-1.1 + k * 0.16, 0.36, 0.98), 0.02, 0.05, 4, BONE)
  }),
  ...on(await kit.prop('barrel'), { x: 1.1, z: 0.95, scale: 2.4, turn: 0.4 }),
]

const casa_b: Style['designs'][string] = async (kit) => [
  ...base(3, 'casa-vb', GROUND),
  ...own((s) => {
    const hut: Box = { x: 0, y: 0.1, z: -0.42, w: 2.2, h: 0.8, d: 1.42 }
    block(s, { ...hut, y: 0, h: 0.14, w: 2.42, d: 1.62 }, STONE)
    logs(s, hut, 4)
    const roof = { ...hut, y: 0.88, h: 1.1 }
    gables(s, roof)
    steep(s, roof, { cols: 8, rows: 4, seed: 'casa-vb', over: 0.2, bow: 0.18 })
    // Porche con su tejadillo.
    const porch: Box = { x: -0.25, y: 0.86, z: 0.45, w: 0.86, h: 0.62, d: 0.72 }
    steep(s, porch, { along: 'z', cols: 2, rows: 3, over: 0.1, bow: 0.04, seed: 'porche-v' })
    for (const x of [-0.66, 0.16]) beam(s, v(x, 0, 0.74), v(x, 0.88, 0.74), 0.06, TAR)
    doorway(s, -0.25, 0.1, 0.36, 0.46, 0.7)
    shield(s, v(0.7, 0.52, 0.36), SOUTH, 0.17)
    // Piel tensada a secar y tajo con el hacha.
    for (const x of [0.62, 1.22]) beam(s, v(x, 0, 1.02), v(x, 0.82, 0.92), 0.028)
    beam(s, v(0.56, 0.78, 0.93), v(1.28, 0.78, 0.93), 0.028)
    for (const flip of [1, -1]) s.quad(v(0.92 - flip * 0.24, 0.16, 1.0 + flip * 0.004), v(0.92 + flip * 0.24, 0.16, 1.0 + flip * 0.004), v(0.92 + flip * 0.22, 0.74, 0.93 + flip * 0.004), v(0.92 - flip * 0.22, 0.74, 0.93 + flip * 0.004), HIDE)
    s.tube(v(-0.95, 0, 0.98), v(-0.95, 0.26, 0.98), 0.16, 0.15, 7, PLANK)
    beam(s, v(-0.95, 0.24, 0.98), v(-0.76, 0.58, 1.02), 0.022)
    block(s, { x: -0.93, y: 0.22, z: 0.98, w: 0.14, h: 0.12, d: 0.03 }, IRON)
  }),
  ...on(await kit.prop('sack'), { x: -1.15, z: 0.42, scale: 2.8, turn: 0.9 }),
]

/** Molino de poste: toda la caseta se apoya en un caballete. */
const HUB = v(0.05, 2.5, 0.86)
const molino: Style['designs'][string] = async (kit) => [
  ...base(3, 'molino-v', GROUND),
  ...own((s) => {
    const z = -0.12
    for (const [dx, dz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]] as const) {
      beam(s, v(0.05 + dx * 0.86, 0, z + dz * 0.72), v(0.05 + dx * 0.12, 1.2, z + dz * 0.12), 0.09, TAR)
      block(s, { x: 0.05 + dx * 0.86, y: 0, z: z + dz * 0.72, w: 0.3, h: 0.14, d: 0.3 }, STONE)
    }
    s.tube(v(0.05, 0, z), v(0.05, 1.3, z), 0.16, 0.14, 8, LOG)
    for (const dz of [-0.4, 0.4]) beam(s, v(-0.66, 0.42, z + dz), v(0.76, 0.42, z + dz), 0.06, TAR)
    const cabin: Box = { x: 0.05, y: 1.15, z, w: 1.28, h: 1.25, d: 1.42 }
    block(s, { ...cabin, y: 1.06, h: 0.12, w: 1.42, d: 1.56 }, TAR)
    staves(s, cabin)
    const roof = { ...cabin, y: 2.4, h: 1.02 }
    gables(s, { ...roof, d: cabin.d + 0.08 }, 'z', LOG)
    steep(s, roof, { along: 'z', cols: 5, rows: 4, seed: 'molino-v', over: 0.18, bow: 0.1, band: 1 })
    beam(s, v(0.05, 2.5, 0.3), v(0.05, 2.5, 0.94), 0.09, TAR)
    shield(s, v(0.05, 1.62, z + 0.75), SOUTH, 0.22)
    // Escalera de atrás, vista de lado.
    ladder(s, v(-1.12, 0, -0.5), v(-0.58, 1.18, -0.3), 0.36)
    hay(s, 1.08, 0, -1, 0.5)
    hay(s, 0.74, 0, 1.08, 0.1, 0.9)
  }),
  ...on(await kit.prop('sack'), { x: -0.86, z: 1.02, scale: 2.8, turn: 0.3 }),
  ...on(await kit.prop('sack'), { x: -1.14, z: 0.76, scale: 2.5, turn: 1.6 }),
]
const fan = {
  hub: HUB.clone().add(v(0, 0.1, 0)),
  soup: own((s) => {
    s.tube(v(0, 0, -0.05), v(0, 0, 0.14), 0.13, 0.09, 6, TAR)
    for (let k = 0; k < 4; k++) {
      const a = (k * Math.PI) / 2 + 0.3
      const p = (r: number, across: number, z: number) => v(Math.sin(a) * r + Math.cos(a) * across, Math.cos(a) * r - Math.sin(a) * across, z)
      beam(s, v(0, 0, 0.04), p(1.34, 0, 0.04), 0.045, DARK_WOOD)
      // Aspa de tablas a un lado del palo, con la punta pintada.
      const boards = 6
      for (let b = 0; b < boards; b++) {
        const [r0, r1] = [0.32 + b * 0.17, 0.32 + b * 0.17 + 0.155]
        const paint = b >= 4 ? CLOTH : b === 3 ? TRIM : PLANK
        const light = b % 2 ? 0.92 : 1.06
        const corners = [p(r0, -0.06, 0.07), p(r0, 0.34, 0.03), p(r1, 0.34, 0.03), p(r1, -0.06, 0.07)] as const
        s.quad(corners[3], corners[2], corners[1], corners[0], paint, () => light)
        s.quad(corners[0], corners[1], corners[2], corners[3], paint, () => light * 0.7)
      }
      beam(s, p(0.3, 0.34, 0.035), p(1.34, 0.34, 0.035), 0.025, DARK_WOOD)
    }
  }, { y: -0.1 }),
}

/** Granero sobre postes, para que no entren los ratones, y el género a su lado. */
const almacen: Style['designs'][string] = async (kit) => {
  const lumber = await kit.prop('resource_lumber')
  const stone = await kit.prop('resource_stone')
  return [
    ...base(3, 'almacen-v', GROUND),
    ...own((s) => {
      for (const x of [-0.78, 0, 0.78]) for (const z of [-0.98, -0.3]) {
        s.tube(v(x, 0, z), v(x, 0.34, z), 0.13, 0.08, 6, DARK_STONE)
        block(s, { x, y: 0.34, z, w: 0.32, h: 0.07, d: 0.32 }, STONE)
      }
      block(s, { x: 0, y: 0.4, z: -0.64, w: 1.98, h: 0.1, d: 1.1 }, TAR)
      const store: Box = { x: 0, y: 0.5, z: -0.64, w: 1.8, h: 0.72, d: 0.94 }
      logs(s, store, 4)
      const roof = { ...store, y: 1.22, h: 0.86 }
      gables(s, roof)
      steep(s, roof, { cols: 8, rows: 4, seed: 'almacen-v', over: 0.26, bow: 0.12 })
      doorway(s, 0, 0.5, -0.12, 0.44, 0.54)
      for (let k = 0; k < 3; k++) block(s, { x: 0, y: 0, z: 0.02 + (2 - k) * 0.15, w: 0.5, h: 0.14 * (k + 1), d: 0.15 }, PLANK)
      shield(s, v(-0.56, 0.8, -0.1), SOUTH, 0.16)
      shield(s, v(0.56, 0.8, -0.1), SOUTH, 0.16, true)
      goldBox(s, 0.96, 1.02, -0.12)
    }),
    ...[0, 0.34].flatMap((x) => on(lumber, { x: -1.08 + x, z: 0.66, scale: 1.42, turn: 1.57 })),
    ...on(lumber, { x: -0.91, y: 0.4, z: 0.66, scale: 1.42, turn: 1.57 }),
    ...on(stone, { x: 0.3, z: 0.86, scale: 1.45, turn: 0.3 }),
    ...on(await kit.prop('barrel'), { x: 1.14, z: 0.28, scale: 2.2 }),
  ]
}

/** Salón de guerreros: largo, con los escudos en la pared. */
const cuartel: Style['designs'][string] = async (kit) => [
  ...base(4, 'cuartel-v', GROUND),
  ...own((s) => {
    const hall: Box = { x: 0, y: 0.12, z: -0.68, w: 2.9, h: 0.98, d: 1.55 }
    block(s, { ...hall, y: 0, h: 0.16, w: 3.14, d: 1.8 }, STONE)
    staves(s, hall)
    const roof = { ...hall, y: 1.08, h: 1.62 }
    gables(s, roof)
    steep(s, roof, { cols: 11, rows: 5, seed: 'cuartel-v', over: 0.24, bow: 0.34, dragons: true, band: 1 })
    // Entrada, con su propio hastial.
    const porch: Box = { x: 0, y: 1.05, z: 0.3, w: 1.06, h: 0.95, d: 0.9 }
    gables(s, porch, 'z')
    steep(s, porch, { along: 'z', cols: 3, rows: 4, over: 0.13, bow: 0.06, seed: 'entrada-v' })
    for (const x of [-0.5, 0.5]) totem(s, x, 0, 0.74, 1.1, 0.07)
    doorway(s, 0, 0.12, 0.15, 0.6, 0.96)
    for (const [k, x] of [-1.24, -0.8, 0.8, 1.24].entries()) shield(s, v(x, 0.64, 0.15), SOUTH, 0.2, k % 2 === 1)
    shield(s, v(0, 1.46, 0.77), SOUTH, 0.17, true)
    palisade(s, v(-1.72, 0, 0.5), v(-1.72, 0, 1.68), 0.62, 'cuartel-izq')
    palisade(s, v(1.72, 0, 0.5), v(1.72, 0, 1.68), 0.62, 'cuartel-der')
    weapons(s, -1.02, 1.12, 0.8)
    dummy(s, 0.95, 1.2, solid('#a88a5a'))
    FIRES.cuartel!.forEach((spot) => torch(s, spot))
  }),
  ...on(await kit.prop('barrel'), { x: 1.42, z: 0.72, scale: 2.3 }),
]

/** Campo de tiro cerrado por una empalizada, con un cobertizo. */
const galeria: Style['designs'][string] = async (kit) => [
  ...base(4, 'galeria-v', GROUND),
  ...own((s) => {
    s.quad(v(-1.65, 0.012, 1.65), v(1.65, 0.012, 1.65), v(1.65, 0.012, -0.4), v(-1.65, 0.012, -0.4), TURF)
    palisade(s, v(-1.72, 0, -1.72), v(1.72, 0, -1.72), 1.15, 'tiro-fondo')
    palisade(s, v(1.72, 0, -1.6), v(1.72, 0, 0.2), 1.05, 'tiro-lado')
    // Torreón de vigía sobre cuatro postes.
    const lookout: Box = { x: -1.02, y: 1.42, z: -0.92, w: 1.12, h: 0.9, d: 1.12 }
    for (const dx of [-1, 1]) for (const dz of [-1, 1]) beam(s, v(-1.02 + dx * 0.62, 0, -0.92 + dz * 0.62), v(-1.02 + dx * 0.5, 2.35, -0.92 + dz * 0.5), 0.075, TAR)
    block(s, { ...lookout, y: 1.32, h: 0.1, w: 1.36, d: 1.36 }, PLANK)
    for (const side of [-1, 1]) {
      block(s, { x: -1.02, y: 1.42, z: -0.92 + side * 0.62, w: 1.3, h: 0.36, d: 0.06 }, LOG)
      block(s, { x: -1.02 + side * 0.62, y: 1.42, z: -0.92, w: 0.06, h: 0.36, d: 1.3 }, LOG)
    }
    shield(s, v(-1.32, 1.6, -0.27), SOUTH, 0.18)
    shield(s, v(-0.74, 1.6, -0.27), SOUTH, 0.18, true)
    hip(s, { ...lookout, y: 2.32, h: 1.1 }, { over: 0.24, rows: 4, seed: 'galeria-v', band: 1 })
    ladder(s, v(-0.2, 0, -0.62), v(-0.42, 1.4, -0.8))
    // Cobertizo.
    for (const x of [0.02, 1.5]) for (const [z, h] of [[-0.72, 1.02], [-1.5, 1.42]] as const) beam(s, v(x, 0, z), v(x, h, z), 0.06, TAR)
    const rng = createRng('cobertizo-v')
    for (let k = 0; k < 5; k++) {
      const [a, b] = [-0.16 + k * 0.37, -0.16 + (k + 1) * 0.37]
      shingles(s, [v(a, 1.04, -0.52), v(b, 1.04, -0.52), v(b, 1.56, -1.62), v(a, 1.56, -1.62)], 3, rng, (row) => (row === 1 ? TRIM : CLOTH))
    }
    target(s, -0.85, 0.82, 0.55, 0.38)
    target(s, 0.25, 0.4, 0.1, 0.38)
    target(s, 1.2, 0.74, -0.45, 0.38)
    hay(s, 0.5, 0, -1.2, 0.05)
    hay(s, 1.08, 0, -1.2, -0.05)
  }),
  ...on(await kit.prop('bucket_arrows'), { x: -0.15, z: 1.36, scale: 2.2, turn: 0.4 }),
]

/** Cuadra larga con el tejado de tablillas y hierba en el alero. */
const establo = async () => [
  ...base(4, 'establo-v', GROUND),
  ...own((s) => {
    const barn: Box = { x: 0, y: 0.1, z: -0.82, w: 3.2, h: 1.04, d: 1.4 }
    block(s, { ...barn, y: 0, h: 0.14, w: 3.4, d: 1.6 }, STONE)
    logs(s, barn, 6)
    const roof = { ...barn, y: 1.12, h: 1.2 }
    gables(s, roof)
    steep(s, roof, { cols: 11, rows: 4, seed: 'establo-v', over: 0.24, bow: 0.2 })
    for (const x of [-1.05, 0, 1.05]) {
      doorway(s, x, 0.1, -0.05, 0.62, 0.78, null)
      if (x !== 0) block(s, { x, y: 0.1, z: -0.01, w: 0.6, h: 0.4, d: 0.05 }, PLANK)
    }
    shield(s, v(-0.52, 0.6, -0.02), SOUTH, 0.15)
    shield(s, v(0.52, 0.6, -0.02), SOUTH, 0.15, true)
    fence(s, v(-1.72, 0, 0.2), v(-1.72, 0, 1.7), 3)
    fence(s, v(-1.72, 0, 1.7), v(0.35, 0, 1.7), 4)
    fence(s, v(1.72, 0, 0.2), v(1.72, 0, 1.7), 3)
    hay(s, 1.32, 0, 0.72, 0.2)
    hay(s, 1.36, 0, 1.1, 0.05)
    hay(s, 1.32, 0.3, 0.9, 0.35)
    // Abrevadero hecho de un tronco vaciado.
    s.tube(v(-1.1, 0.14, 1.36), v(-0.2, 0.14, 1.36), 0.17, 0.17, 7, LOG)
    block(s, { x: -0.65, y: 0.25, z: 1.36, w: 0.76, h: 0.07, d: 0.2 }, solid('#4f8f9a'))
  }),
  ...on(horse([0.55, 0.5, 0.45]), { x: -0.88, z: 0.66, scale: 0.6, turn: 1.25 }),
  ...on(horse([0.3, 0.2, 0.15]), { x: 1.05, y: 0.06, z: -0.3, scale: 0.58 }),
]

/** Nave de carpinteros de ribera: el tejado llega al suelo y delante hay una catapulta y un mascarón. */
const taller: Style['designs'][string] = async (kit) => [
  ...base(4, 'taller-v', GROUND),
  ...own((s) => {
    const hall: Box = { x: -0.5, y: 0.35, z: -0.72, w: 1.9, h: 1.95, d: 1.75 }
    for (const x of [-1, 1]) block(s, { x: hall.x + x * 1.02, y: 0, z: hall.z, w: 0.22, h: 0.42, d: 1.9 }, STONE)
    block(s, { x: hall.x, y: 0, z: hall.z - hall.d / 2, w: 1.9, h: 0.42, d: 0.1 }, STONE)
    s.quad(v(hall.x - 0.95, 0.35, hall.z + 0.55), v(hall.x + 0.95, 0.35, hall.z + 0.55), v(hall.x, 2.25, hall.z + 0.55), v(hall.x, 2.25, hall.z + 0.55), SHADE)
    block(s, { x: hall.x, y: 0, z: hall.z + 0.53, w: 1.86, h: 0.4, d: 0.04 }, SHADE)
    gables(s, { ...hall, d: hall.d }, 'z', LOG)
    s.quad(v(hall.x - 0.62, 0, hall.z + 0.9), v(hall.x + 0.62, 0, hall.z + 0.9), v(hall.x + 0.34, 1.3, hall.z + 0.9), v(hall.x - 0.34, 1.3, hall.z + 0.9), SHADE)
    steep(s, hall, { along: 'z', cols: 6, rows: 6, seed: 'taller-v', over: 0.2, bow: 0.2, dragons: true })
    // Fragua con su lumbre.
    block(s, { x: 1.18, y: 0, z: -1.2, w: 0.8, h: 0.5, d: 0.7 }, DARK_STONE, 0, 0.94)
    block(s, { x: 1.18, y: 0.5, z: -1.36, w: 0.5, h: 1.15, d: 0.34 }, STONE, 0, 0.8)
    block(s, { x: 1.18, y: 0.5, z: -1.02, w: 0.46, h: 0.05, d: 0.28 }, solid('#ff8a2a'))
    s.tube(v(1.22, 0, -0.42), v(1.22, 0.32, -0.42), 0.17, 0.16, 7, LOG)
    block(s, { x: 1.22, y: 0.32, z: -0.42, w: 0.4, h: 0.14, d: 0.16 }, IRON)
    catapultFrame(s, 0.74, 0.98)
    balls(s, -0.2, 1.55, DARK_STONE)
    // Mascarón a medio tallar, sobre unos tacos.
    for (const x of [-1.5, -0.95]) block(s, { x, y: 0, z: 0.96, w: 0.12, h: 0.16, d: 0.36 }, PLANK)
    s.tube(v(-1.62, 0.26, 0.96), v(-0.9, 0.26, 0.96), 0.11, 0.1, 6, LOG)
    dragon(s, v(-0.98, 0.26, 0.96), v(1, 0, 0), 0.95)
  }),
  ...on(await kit.prop('resource_lumber'), { x: -1.3, z: 1.55, scale: 1.6, turn: 1.45 }),
]

/** Torre de troncos sobre cuatro patas, con una empalizada al pie. */
const torre = async () => [
  ...base(2, 'torre-v', GROUND),
  ...own((s) => {
    const z = -0.06
    const foot = 0.72
    const head = 0.5
    const leg = (dx: number, dz: number, up: number) => v(dx * (foot + (head - foot) * (up / 2.3)), up, z + dz * (foot + (head - foot) * (up / 2.3)))
    for (const dx of [-1, 1]) for (const dz of [-1, 1]) s.tube(leg(dx, dz, 0), leg(dx, dz, 3.1), 0.085, 0.07, 6, TAR)
    for (const [a, b] of [[0.55, 1.35], [1.35, 2.15]] as const) {
      for (const side of [-1, 1]) {
        beam(s, leg(-1, side, a), leg(1, side, b), 0.04, LOG)
        beam(s, leg(1, side, a), leg(-1, side, b), 0.04, LOG)
        beam(s, leg(side, -1, a), leg(side, 1, b), 0.04, LOG)
        beam(s, leg(side, 1, a), leg(side, -1, b), 0.04, LOG)
      }
    }
    // Cuarto bajo, de troncos.
    logs(s, { x: 0, y: 0, z, w: 1.08, h: 0.66, d: 1.08 }, 4)
    block(s, { x: 0, y: 0.64, z, w: 1.2, h: 0.07, d: 1.2 }, PLANK)
    doorway(s, 0, 0, z + 0.62, 0.4, 0.6)
    block(s, { x: 0, y: 2.18, z, w: 1.64, h: 0.1, d: 1.64 }, PLANK)
    for (const side of [-1, 1]) {
      block(s, { x: 0, y: 2.28, z: z + side * 0.78, w: 1.62, h: 0.38, d: 0.07 }, LOG)
      block(s, { x: side * 0.78, y: 2.28, z, w: 0.07, h: 0.38, d: 1.62 }, LOG)
      block(s, { x: 0, y: 2.64, z: z + side * 0.78, w: 1.7, h: 0.06, d: 0.1 }, TAR)
      block(s, { x: side * 0.78, y: 2.64, z, w: 0.1, h: 0.06, d: 1.7 }, TAR)
      for (const t of [-0.4, 0.4]) {
        shield(s, v(t, 2.42, z + side * 0.82), v(0, 0, side), 0.23, t > 0)
        shield(s, v(side * 0.82, 2.42, z + t), v(side, 0, 0), 0.23, t < 0)
      }
    }
    hip(s, { x: 0, y: 3.12, z, w: 1.06, h: 1.02, d: 1.06 }, { over: 0.2, rows: 4, seed: 'torre-v', tip: GOLD, band: 1 })
    ladder(s, v(-0.52, 0.62, z + 0.72), v(-0.36, 2.2, z + 0.6), 0.24)
    FIRES.torre!.forEach((spot) => brazier(s, spot))
  }),
]

/** Gran salón del jefe: doble tejado, dragones en las puntas y una hoguera delante. */
const centro: Style['designs'][string] = async (kit) => [
  ...base(6, 'centro-v', GROUND),
  // La casa larga está dibujada a otra escala, y aquí crece.
  ...own((s) => {
    const hall: Box = { x: 0, y: 0.28, z: -0.92, w: 3.7, h: 1.16, d: 2.05 }
    block(s, { ...hall, y: 0, h: 0.32, w: 4, d: 2.36 }, STONE)
    staves(s, hall)
    // Tejado bajo alrededor y otro más alto encima, como en las iglesias de madera.
    const roof = { ...hall, y: 1.4, h: 1.5 }
    gables(s, roof)
    steep(s, roof, { cols: 13, rows: 5, seed: 'centro-v', over: 0.28, bow: 0.42, dragons: true, band: 1 })
    const loft: Box = { x: 0, y: 2.3, z: -0.92, w: 1.3, h: 0.72, d: 1.0 }
    staves(s, loft, DARK_LOG)
    steep(s, { ...loft, y: 3.0, h: 0.98 }, { cols: 5, rows: 4, seed: 'desvan-v', over: 0.2, bow: 0.16 })
    gables(s, { ...loft, y: 3.0, h: 0.98 })
    // Portada, con hastial propio y postes tallados.
    const porch: Box = { x: 0, y: 1.5, z: 0.5, w: 1.5, h: 1.2, d: 1.3 }
    gables(s, porch, 'z')
    steep(s, porch, { along: 'z', cols: 4, rows: 4, seed: 'portada-v', over: 0.18, bow: 0.14, dragons: true })
    for (const x of [-0.68, 0.68]) totem(s, x, 0.1, 1.06, 1.45, 0.095)
    block(s, { x: 0, y: 0, z: 0.72, w: 1.7, h: 0.2, d: 1.1 }, STONE)
    block(s, { x: 0, y: 0, z: 1.34, w: 1.3, h: 0.1, d: 0.2 }, DARK_STONE)
    doorway(s, 0, 0.28, 0.14, 0.78, 1)
    shield(s, v(0, 2.02, 1.16), SOUTH, 0.24)
    for (const [k, x] of [-1.6, -1.12, 1.12, 1.6].entries()) shield(s, v(x, 0.88, 0.14), SOUTH, 0.23, k % 2 === 1)
  }, { z: -0.1, scale: 1.17 }),
  ...own((s) => {
    // Hoguera rodeada de piedras, con dos troncos para sentarse.
    const [fx, , fz] = FIRES.centro![0]!
    for (let k = 0; k < 9; k++) s.blob(v(fx + Math.cos(k * 0.698) * 0.4, 0.06, fz + Math.sin(k * 0.698) * 0.4), v(0.12, 0.11, 0.12), 0, 0.15, createRng(`hogar-${k}`), k % 2 ? STONE : DARK_STONE)
    for (let k = 0; k < 4; k++) beam(s, v(fx + Math.cos(k * 1.57) * 0.27, 0.02, fz + Math.sin(k * 1.57) * 0.27), v(fx, 0.38, fz), 0.05, DARK_WOOD)
    s.tube(v(fx - 0.86, 0.11, fz - 0.42), v(fx - 0.74, 0.11, fz + 0.4), 0.12, 0.12, 6, LOG)
    s.tube(v(fx - 0.4, 0.11, fz + 0.76), v(fx + 0.48, 0.11, fz + 0.72), 0.12, 0.12, 6, DARK_LOG)
    // Mesa larga con sus bancos y jarras, piedra rúnica y bandera.
    block(s, { x: 1.72, y: 0.36, z: 2.12, w: 1.3, h: 0.07, d: 0.42 }, PLANK)
    for (const x of [1.22, 2.22]) block(s, { x, y: 0, z: 2.12, w: 0.09, h: 0.36, d: 0.34 }, WOOD)
    for (const z of [1.74, 2.5]) block(s, { x: 1.72, y: 0.12, z, w: 1.2, h: 0.07, d: 0.16 }, WOOD)
    for (const [k, x] of [1.3, 1.62, 1.95, 2.18].entries()) s.tube(v(x, 0.43, 2.06 + (k % 2) * 0.14), v(x, 0.55, 2.06 + (k % 2) * 0.14), 0.045, 0.05, 5, k % 2 ? BONE : DARK_WOOD)
    s.box(v(2.46, 0.68, 1.1), v(0.54, 1.36, 0.22), STONE, -0.25, 0.72)
    for (const [y, w] of [[0.36, 0.38], [0.64, 0.33], [0.92, 0.27]] as const) s.box(v(2.43, y, 1.2), v(w, 0.1, 0.09), CLOTH, -0.25)
    s.tube(v(-2.52, 0, 0.72), v(-2.52, 2.5, 0.72), 0.055, 0.045, 6, TAR)
    for (const flip of [1, -1]) {
      const [a, b, c] = [v(-2.51, 2.46, 0.72 + flip * 0.006), v(-2.51, 1.76, 0.72 + flip * 0.006), v(-1.7, 2.22, 0.77 + flip * 0.006)]
      if (flip > 0) s.tri(b, c, a, CLOTH)
      else s.tri(c, b, a, CLOTH, () => 0.7)
    }
    FIRES.centro!.slice(1).forEach((spot) => brazier(s, spot))
  }),
  ...on(await kit.prop('barrel'), { x: -1.62, z: 0.5, scale: 2.5 }),
  ...on(await kit.prop('barrel'), { x: -2.02, z: 0.62, scale: 2.4, turn: 0.8 }),
  ...on(await kit.prop('crate_long_A'), { x: 1.86, z: 0.5, scale: 2.2 }),
]

const FIRES: Style['fires'] = {
  centro: [[-1.72, 0.24, 1.86, 0.7], [1.32, 0.62, 1.24, 0.6]],
  torre: [[0.72, 0.5, 0.78, 0.6]],
  cuartel: [[-0.52, 0.92, 1.7, 0.38], [0.52, 0.92, 1.7, 0.38]],
}

export const vikingos: Style = { designs: { casa, casa_b, molino, almacen, cuartel, galeria, establo, taller, torre, centro }, fan, fires: FIRES }
