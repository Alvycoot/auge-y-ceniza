import { createRng } from '../../src/sim/random.ts'
import { solid, type Paint, type Shape } from '../../src/render/shape.ts'
import { CLOTH, DARK_WOOD, GOLD, PLANK, SHADE, STONE, TRIM, WOOD } from '../../src/render/tones.ts'
import { amphora, balls, brazier, bush, catapultFrame, cypress, dummy, goldBox, horse, stall, target, torch, weapons } from './goods.ts'
import { arch, banner, column, gableWalls, hip, merlons, rampart, steps, tiledGable, tiles } from './masonry.ts'
import { base, on, own, type Style } from './style.ts'
import { beam, block, doorway, fence, hay, v, wheel, type Box, type Ground } from './timber.ts'

/** Roma: paredes claras con zócalo pintado, columnas de mármol, arcos y tejados de teja. */

const STUCCO = solid('#e9dcc2')
const MARBLE = solid('#f3eee3')
const PALE = solid('#d8ccb4')
const BRICK = solid('#b7694b')
const BLOCK = solid('#b9ae98')
const DARK_BLOCK = solid('#a1967f')
const WATER = solid('#4f9aa8')
const GROUND: Ground = { floor: solid('#b9a888'), edge: [solid('#cfc3aa'), solid('#b8ab92')] }

/** Paredes encaladas con el zócalo del color del bando. */
function walls(s: Shape, box: Box, dado = 0.3, paint: Paint = STUCCO): void {
  block(s, box, paint)
  block(s, { ...box, h: dado, w: box.w + 0.04, d: box.d + 0.04 }, CLOTH, 0, 1)
  block(s, { ...box, y: box.y + dado, h: 0.05, w: box.w + 0.07, d: box.d + 0.07 }, TRIM)
}

/** Ventana pequeña con reja y alféizar, en una pared que mira al sur. */
function opening(s: Shape, x: number, y: number, z: number, w = 0.24, h = 0.32): void {
  block(s, { x, y, z, w, h, d: 0.03 }, SHADE)
  block(s, { x, y: y - 0.05, z: z + 0.02, w: w + 0.12, h: 0.06, d: 0.09 }, PALE)
  beam(s, v(x, y, z + 0.03), v(x, y + h, z + 0.03), 0.018, DARK_WOOD)
}

const casa = async () => [
  ...base(3, 'casa-r', GROUND),
  ...own((s) => {
    // Torreón de dos pisos y un ala baja con porche.
    const tower: Box = { x: -0.68, y: 0, z: -0.4, w: 1.1, h: 1.72, d: 1.2 }
    walls(s, tower)
    hip(s, { ...tower, y: 1.72, h: 0.55 }, { over: 0.17, ribs: 6, seed: 'casa-r' })
    const wing: Box = { x: 0.52, y: 0, z: -0.5, w: 1.36, h: 1, d: 1.15 }
    walls(s, wing)
    tiledGable(s, { ...wing, y: 1, h: 0.42, x: 0.5 }, { over: 0.14, ribs: 7, seed: 'casa-r-ala' })
    gableWalls(s, { ...wing, y: 1, h: 0.42 }, STUCCO)
    opening(s, -0.68, 1.12, 0.21, 0.3, 0.34)
    opening(s, -0.3, 0.52, 0.21, 0.2, 0.26)
    opening(s, 1.05, 0.5, 0.09, 0.2, 0.26)
    doorway(s, 0.42, 0, 0.09, 0.42, 0.74)
    // Porche.
    const pane = [v(-0.05, 0.86, 0.86), v(1.2, 0.86, 0.86), v(1.2, 1.06, 0.02), v(-0.05, 1.06, 0.02)] as const
    tiles(s, pane, 7, createRng('porche'))
    for (const x of [0.08, 0.58, 1.08]) column(s, x, 0, 0.74, 0.86, 0.062, MARBLE)
    amphora(s, -0.35, 0, 0.6, 1.05, TRIM)
    amphora(s, -0.62, 0, 0.52, 0.85)
    cypress(s, -1.15, 0.72, 1.35, 0.2)
    bush(s, -0.92, 1.08, 0.17)
    bush(s, 1.16, 1.12, 0.16)
  }),
]

const casa_b = async () => [
  ...base(3, 'casa-rb', GROUND),
  ...own((s) => {
    // Casa con patio: los cuatro tejados echan el agua a un estanque.
    const half = 1.18
    block(s, { x: 0, y: 0, z: -0.12, w: half * 2, h: 0.09, d: half * 2 }, PALE)
    for (const [x, z, w, d] of [[0, -1.02, 2.36, 0.56], [-0.9, -0.12, 0.56, 2.36], [0.9, -0.12, 0.56, 2.36]] as const) walls(s, { x, y: 0, z, w, h: 1.08, d })
    walls(s, { x: -0.66, y: 0, z: 0.78, w: 1.04, h: 1.08, d: 0.56 })
    walls(s, { x: 0.66, y: 0, z: 0.78, w: 1.04, h: 1.08, d: 0.56 })
    const [out, inner, high, low, at] = [1.32, 0.52, 1.62, 1.02, -0.12]
    // El caballete corre por el centro de cada ala.
    const mid = 0.93
    const ring = (r: number, y: number) => [v(-r, y, at + r), v(r, y, at + r), v(r, y, at - r), v(-r, y, at - r)]
    const [eave, top, well] = [ring(out, low), ring(mid, high - 0.14), ring(inner, low + 0.05)]
    for (let k = 0; k < 4; k++) {
      const n = (k + 1) % 4
      tiles(s, [eave[k]!, eave[n]!, top[n]!, top[k]!], 11, createRng(`atrio-${k}`))
      tiles(s, [well[n]!, well[k]!, top[k]!, top[n]!], 6, createRng(`pozo-${k}`))
      s.tube(top[k]!.clone().add(v(0, 0.05, 0)), top[n]!.clone().add(v(0, 0.05, 0)), 0.07, 0.07, 5, TRIM)
    }
    for (const x of [-0.42, 0.42]) for (const z of [-0.54, 0.3]) column(s, x, 0.09, z, 0.94, 0.05, MARBLE)
    block(s, { x: 0, y: 0.09, z: -0.12, w: 0.6, h: 0.07, d: 0.6 }, MARBLE)
    block(s, { x: 0, y: 0.13, z: -0.12, w: 0.48, h: 0.04, d: 0.48 }, WATER)
    // Entrada.
    block(s, { x: 0, y: 0.92, z: 0.98, w: 0.72, h: 0.2, d: 0.34 }, MARBLE)
    doorway(s, 0, 0.09, 0.82, 0.42, 0.78)
    for (const x of [-0.3, 0.3]) column(s, x, 0, 1.1, 0.94, 0.055, MARBLE)
    opening(s, -0.8, 0.5, 1.07, 0.2, 0.24)
    opening(s, 0.8, 0.5, 1.07, 0.2, 0.24)
    bush(s, -0.62, 1.25, 0.14)
    bush(s, 0.62, 1.25, 0.14)
    amphora(s, 1.2, 0, 1.22, 0.8, TRIM)
  }),
]

/** El molino da vueltas a unas velas de tela, como los de las islas del Mediterráneo. */
const HUB = v(0.06, 2.52, 0.86)
const molino = async () => [
  ...base(3, 'molino-r', GROUND),
  ...own((s) => {
    const z = -0.16
    s.tube(v(0.06, 0, z), v(0.06, 0.5, z), 0.98, 0.93, 12, BLOCK)
    s.tube(v(0.06, 0.5, z), v(0.06, 2.55, z), 0.86, 0.72, 12, STUCCO)
    s.tube(v(0.06, 0.5, z), v(0.06, 0.62, z), 0.91, 0.9, 12, CLOTH)
    s.tube(v(0.06, 2.4, z), v(0.06, 2.6, z), 0.79, 0.82, 12, TRIM)
    // Tejado cónico.
    const n = 12
    const peak = v(0.06, 3.5, z)
    const rng = createRng('molino-r')
    for (let k = 0; k < n; k++) {
      const at = (q: number) => v(0.06 + Math.sin((q / n) * Math.PI * 2) * 0.98, 2.56, z + Math.cos((q / n) * Math.PI * 2) * 0.98)
      tiles(s, [at(k), at(k + 1), peak, peak], 2, rng)
    }
    s.tube(v(0.06, 3.46, z), v(0.06, 3.78, z), 0.08, 0.02, 6, GOLD)
    beam(s, v(0.06, 2.52, 0.3), v(0.06, 2.52, 0.92), 0.075, DARK_WOOD)
    doorway(s, 0.06, 0, 0.8, 0.46, 0.86)
    opening(s, 0.06, 1.42, 0.62, 0.22, 0.3)
    // Muela de repuesto, sacos de grano y ánforas.
    s.tube(v(-0.95, 0.36, 0.78), v(-1.08, 0.4, 0.86), 0.36, 0.36, 11, STONE)
    s.tube(v(-1.08, 0.4, 0.86), v(-1.1, 0.41, 0.87), 0.09, 0.09, 6, SHADE)
    amphora(s, 1.1, 0, 0.72, 0.95, TRIM)
    amphora(s, 1.18, 0, 1.06, 0.8)
    amphora(s, 0.88, 0, 1.1, 0.75)
    hay(s, 1.08, 0, -1.08, 0.5)
  }),
]
const fan = {
  hub: HUB.clone().add(v(0, 0.1, 0)),
  soup: own((s) => {
    const arms = 8
    const long = 1.3
    s.tube(v(0, 0, -0.06), v(0, 0, 0.3), 0.09, 0.05, 6, DARK_WOOD)
    const tip = (k: number, r: number, z = 0.05) => v(Math.sin((k / arms) * Math.PI * 2) * r, Math.cos((k / arms) * Math.PI * 2) * r, z)
    for (let k = 0; k < arms; k++) {
      beam(s, v(0, 0, 0.05), tip(k, long), 0.026, WOOD)
      beam(s, tip(k, long), tip(k + 1, long), 0.01, DARK_WOOD)
      beam(s, v(0, 0, 0.28), tip(k, long * 0.94), 0.008, DARK_WOOD)
      // Una vela triangular por palo, algo hinchada.
      const paint = k % 2 ? TRIM : CLOTH
      const [a, b, c] = [tip(k, long * 0.2, 0.07), tip(k, long * 0.96, 0.07), tip(k + 0.72, long * 0.8, 0.02)]
      const belly = a.clone().add(b).add(c).multiplyScalar(1 / 3).add(v(0, 0, -0.09))
      for (const [p, q] of [[a, b], [b, c], [c, a]] as const) {
        s.tri(q, p, belly, paint, () => 1)
        s.tri(p, q, belly, paint, () => 0.72)
      }
    }
  }, { y: -0.1 }),
}

const almacen: Style['designs'][string] = async (kit) => {
  const lumber = await kit.prop('resource_lumber')
  return [
    ...base(3, 'almacen-r', GROUND),
    ...own((s) => {
      // Cobertizo de pilares de ladrillo con arcos ciegos al fondo.
      const [back, front] = [-1.1, -0.18]
      block(s, { x: 0, y: 0, z: back - 0.04, w: 2.5, h: 1.2, d: 0.2 }, STUCCO)
      block(s, { x: 0, y: 0, z: back - 0.04, w: 2.54, h: 0.26, d: 0.25 }, CLOTH)
      for (const x of [-0.8, 0, 0.8]) arch(s, { x, y: 0.26, z: back + 0.07, w: 0.52, h: 0.78 }, BRICK, { thick: 0.08, out: 0.03 })
      for (const x of [-1.15, -0.38, 0.38, 1.15]) {
        block(s, { x, y: 0, z: front, w: 0.2, h: 1.16, d: 0.2 }, BRICK)
        block(s, { x, y: 0, z: front, w: 0.28, h: 0.12, d: 0.28 }, BLOCK)
        block(s, { x, y: 1.06, z: front, w: 0.28, h: 0.1, d: 0.28 }, PALE)
      }
      block(s, { x: 0, y: 1.16, z: front, w: 2.52, h: 0.12, d: 0.18 }, TRIM)
      tiles(s, [v(-1.36, 1.2, front + 0.3), v(1.36, 1.2, front + 0.3), v(1.36, 1.84, back - 0.22), v(-1.36, 1.84, back - 0.22)], 13, createRng('almacen-r'))
      s.quad(v(1.25, 1.2, front), v(1.25, 1.2, back - 0.14), v(1.25, 1.78, back - 0.14), v(1.25, 1.3, front), STUCCO)
      s.quad(v(-1.25, 1.2, back - 0.14), v(-1.25, 1.2, front), v(-1.25, 1.3, front), v(-1.25, 1.78, back - 0.14), STUCCO)
      s.quad(v(1.25, 1.1, back - 0.14), v(-1.25, 1.1, back - 0.14), v(-1.25, 1.8, back - 0.14), v(1.25, 1.8, back - 0.14), STUCCO)
      goldBox(s, 0.92, 1, -0.12)
      // Tambores de columna y sillares de mármol.
      for (const [x, y, z] of [[0.2, 0, 0.3], [0.62, 0, 0.34], [0.4, 0.26, 0.34]] as const) block(s, { x, y, z, w: 0.38, h: 0.25, d: 0.36 }, y ? MARBLE : PALE, x * 0.3)
      s.tube(v(-0.02, 0.17, 0.92), v(0.42, 0.17, 1.02), 0.17, 0.17, 9, MARBLE)
      amphora(s, 1.18, 0, 0.32, 0.95, TRIM)
      amphora(s, 1.0, 0, 0.5, 0.8)
    }),
    ...[0, 0.34].flatMap((x) => on(lumber, { x: -1.06 + x, z: 0.58, scale: 1.42, turn: 1.57 })),
    ...on(lumber, { x: -0.89, y: 0.4, z: 0.58, scale: 1.42, turn: 1.57 }),
  ]
}

/** Campamento amurallado con dos torres en la puerta. */
const cuartel = async () => [
  ...base(4, 'cuartel-r', GROUND),
  ...own((s) => {
    const fort: Box = { x: 0, y: 0, z: 0, w: 3.5, h: 1.05, d: 3.4 }
    rampart(s, fort, 1.1, 0.26, BLOCK, 0.99)
    merlons(s, { ...fort, y: 1.05 }, PALE, { size: 0.22, tall: 0.2, thick: 0.13, gap: 0.9 })
    // Edificio de mando, al fondo.
    const hall: Box = { x: 0, y: 0, z: -0.86, w: 2.6, h: 1.45, d: 1.25 }
    walls(s, hall, 0.36)
    tiledGable(s, { ...hall, y: 1.45, h: 0.62 }, { over: 0.18, ribs: 13, seed: 'cuartel-r', edge: PALE })
    gableWalls(s, { ...hall, y: 1.45, h: 0.62 }, STUCCO)
    arch(s, { x: 0, y: 0, z: -0.23, w: 0.56, h: 1.06 }, BRICK)
    for (const x of [-0.85, 0.85]) opening(s, x, 0.66, -0.22, 0.28, 0.36)
    // Puerta.
    for (const x of [-0.82, 0.82]) {
      const tower: Box = { x, y: 0, z: 1.46, w: 0.76, h: 2.05, d: 0.72 }
      block(s, tower, BLOCK, 0, 0.96)
      block(s, { ...tower, y: 1.95, h: 0.12, w: 0.84, d: 0.8 }, PALE)
      hip(s, { ...tower, y: 2.07, h: 0.62 }, { over: 0.15, ribs: 5, seed: `puerta-${x}` })
      block(s, { x, y: 1.3, z: 1.83, w: 0.16, h: 0.36, d: 0.03 }, SHADE)
      banner(s, x, 1.18, 1.85, 0.36, 0.82)
    }
    block(s, { x: 0, y: 1.0, z: 1.48, w: 1, h: 0.4, d: 0.5 }, BLOCK)
    arch(s, { x: 0, y: 0, z: 1.73, w: 0.7, h: 1.02 }, BRICK, { thick: 0.09 })
    merlons(s, { x: 0, y: 1.4, z: 1.48, w: 0.9, d: 0.5 }, PALE, { size: 0.18, tall: 0.16, thick: 0.12 })
    // Patio de armas.
    weapons(s, -0.95, 0.42, 0.8)
    dummy(s, 0.72, 0.62)
    dummy(s, 1.12, 0.3)
    FIRES.cuartel!.forEach((spot) => torch(s, spot))
  }),
]

/** Pórtico con columnas y, delante, el campo de tiro. */
const galeria: Style['designs'][string] = async (kit) => [
  ...base(4, 'galeria-r', GROUND),
  ...own((s) => {
    s.quad(v(-1.6, 0.012, 1.6), v(1.6, 0.012, 1.6), v(1.6, 0.012, -0.5), v(-1.6, 0.012, -0.5), solid('#8f9a5a'))
    // Pabellón de dos pisos.
    const tower: Box = { x: -1.12, y: 0, z: -1.08, w: 1.3, h: 2.2, d: 1.3 }
    walls(s, tower, 0.36)
    block(s, { ...tower, y: 1.18, h: 0.09, w: 1.38, d: 1.38 }, PALE)
    hip(s, { ...tower, y: 2.2, h: 0.72 }, { over: 0.2, ribs: 7, seed: 'galeria-r' })
    arch(s, { x: -1.12, y: 0, z: -0.41, w: 0.46, h: 0.92 }, BRICK)
    for (const x of [-1.4, -0.84]) arch(s, { x, y: 1.4, z: -0.42, w: 0.3, h: 0.54 }, BRICK, { thick: 0.06 })
    // Pórtico.
    block(s, { x: 0.65, y: 0, z: -1.6, w: 2.3, h: 1.62, d: 0.22 }, STUCCO)
    block(s, { x: 0.65, y: 0, z: -1.6, w: 2.34, h: 0.36, d: 0.27 }, CLOTH)
    block(s, { x: 0.65, y: 0.36, z: -1.6, w: 2.36, h: 0.05, d: 0.3 }, TRIM)
    block(s, { x: 0.65, y: 0, z: -1.05, w: 2.34, h: 0.12, d: 1.1 }, PALE)
    for (const x of [-0.28, 0.18, 0.65, 1.12, 1.6]) column(s, x, 0.12, -0.62, 1.08, 0.07, MARBLE)
    block(s, { x: 0.65, y: 1.2, z: -0.62, w: 2.2, h: 0.12, d: 0.2 }, TRIM)
    tiles(s, [v(-0.52, 1.24, -0.34), v(1.86, 1.24, -0.34), v(1.86, 1.86, -1.78), v(-0.52, 1.86, -1.78)], 12, createRng('portico-r'))
    target(s, -0.85, 0.72, 0.55, 0.36)
    target(s, 0.25, 0.3, 0.1, 0.36)
    target(s, 1.22, 0.62, -0.45, 0.36)
    cypress(s, 1.62, 1.42, 1.3, 0.2)
    cypress(s, -1.62, 1.42, 1.3, 0.2)
    bush(s, -1.6, 0.6, 0.18)
    bush(s, 1.62, 0.95, 0.17)
  }),
  ...on(await kit.prop('bucket_arrows'), { x: -0.2, z: 1.3, scale: 2.2, turn: 0.4 }),
]

/** Cuadras con una fila de arcos y un cuerpo central más alto. */
const establo = async () => [
  ...base(4, 'establo-r', GROUND),
  ...own((s) => {
    const barn: Box = { x: 0, y: 0, z: -0.8, w: 3.4, h: 1.12, d: 1.5 }
    walls(s, barn, 0.26)
    const roof = { ...barn, y: 1.12, h: 0.62 }
    tiledGable(s, roof, { over: 0.2, ribs: 16, seed: 'establo-r', edge: PALE })
    gableWalls(s, roof, STUCCO)
    const top: Box = { x: 0, y: 1.2, z: -0.8, w: 1.2, h: 0.86, d: 1.1 }
    block(s, top, STUCCO)
    for (const x of [-0.3, 0.3]) opening(s, x, 1.68, -0.24, 0.26, 0.26)
    tiledGable(s, { ...top, y: 2.06, h: 0.46 }, { over: 0.16, ribs: 7, seed: 'establo-r-alto', edge: PALE })
    gableWalls(s, { ...top, y: 2.06, h: 0.46 }, STUCCO)
    for (const x of [-1.24, -0.42, 0.42, 1.24]) arch(s, { x, y: 0, z: -0.04, w: 0.58, h: 0.92 }, BRICK, { thick: 0.09 })
    fence(s, v(-1.72, 0, 0.2), v(-1.72, 0, 1.7), 3)
    fence(s, v(-1.72, 0, 1.7), v(0.35, 0, 1.7), 4)
    fence(s, v(1.72, 0, 0.2), v(1.72, 0, 1.7), 3)
    hay(s, 1.32, 0, 0.8, 0.2)
    hay(s, 1.36, 0, 1.18, 0.05)
    hay(s, 1.32, 0.3, 0.98, 0.35)
    block(s, { x: -0.62, y: 0, z: 1.38, w: 0.95, h: 0.26, d: 0.34 }, PALE)
    block(s, { x: -0.62, y: 0.21, z: 1.38, w: 0.81, h: 0.06, d: 0.21 }, WATER)
  }),
  ...on(horse([0.5, 0.36, 0.22]), { x: -0.9, z: 0.68, scale: 0.6, turn: 1.25 }),
  ...on(horse([0.42, 0.2, 0.1]), { x: 1.24, y: 0.02, z: 0.08, scale: 0.58 }),
]

/** Nave abierta, una grúa de rueda y una catapulta a medio montar. */
const taller: Style['designs'][string] = async (kit) => [
  ...base(4, 'taller-r', GROUND),
  ...own((s) => {
    const [left, right, back, front] = [-1.62, 0.5, -1.55, -0.2]
    const middle = (left + right) / 2
    block(s, { x: middle, y: 0, z: back, w: right - left + 0.2, h: 1.36, d: 0.2 }, STUCCO)
    block(s, { x: middle, y: 0, z: back, w: right - left + 0.24, h: 0.3, d: 0.25 }, CLOTH)
    for (const x of [left, middle, right]) for (const z of [front, (front + back) / 2]) {
      block(s, { x, y: 0, z, w: 0.22, h: 1.34, d: 0.22 }, BRICK)
      block(s, { x, y: 0, z, w: 0.3, h: 0.12, d: 0.3 }, BLOCK)
      block(s, { x, y: 1.24, z, w: 0.3, h: 0.1, d: 0.3 }, PALE)
    }
    const roof: Box = { x: middle, y: 1.36, z: (back + front) / 2, w: right - left + 0.24, h: 0.7, d: front - back + 0.24 }
    tiledGable(s, roof, { over: 0.18, ribs: 12, seed: 'taller-r', edge: PALE })
    gableWalls(s, roof, STUCCO)
    for (const z of [back + 0.05, front]) beam(s, v(left - 0.1, 1.32, z), v(right + 0.1, 1.32, z), 0.08, TRIM)
    // Banco de trabajo y yunque.
    block(s, { x: -1.05, y: 0.36, z: -0.5, w: 0.8, h: 0.08, d: 0.4 }, PLANK)
    for (const x of [-1.38, -0.72]) block(s, { x, y: 0, z: -0.5, w: 0.08, h: 0.36, d: 0.34 }, WOOD)
    // Grúa: dos palos en punta, la rueda y un sillar colgando.
    const peak = v(1.28, 2.62, -0.22)
    for (const x of [0.92, 1.64]) beam(s, v(x, 0, -0.98), peak, 0.07)
    beam(s, v(0.98, 0.62, -0.84), v(1.58, 0.62, -0.84), 0.06, DARK_WOOD)
    beam(s, peak, v(1.28, 0.1, -1.72), 0.016, PLANK)
    wheel(s, v(1.28, 0.62, -0.84), 0.52, 0.26)
    beam(s, peak, v(1.28, 1.42, 0.02), 0.016, PLANK)
    block(s, { x: 1.28, y: 1.02, z: 0.02, w: 0.42, h: 0.34, d: 0.36 }, MARBLE, 0.3)
    beam(s, v(1.06, 1.38, 0.02), v(1.5, 1.38, 0.02), 0.02, DARK_WOOD)
    banner(s, 1.28, 2.5, -0.12, 0.3, 0.62)
    catapultFrame(s, 0.4, 0.98)
    balls(s, -0.62, 1.5, STONE)
    amphora(s, 1.62, 0, 1.6, 0.85, TRIM)
  }),
  ...on(await kit.prop('resource_lumber'), { x: -1.28, z: 0.95, scale: 1.7, turn: 1.45 }),
]

/** Torre de vigilancia de la frontera: piedra, balcón de madera y tejado de punta. */
const torre = async () => [
  ...base(2, 'torre-r', GROUND),
  ...own((s) => {
    const z = -0.08
    block(s, { x: 0, y: 0, z, w: 1.32, h: 0.4, d: 1.32 }, DARK_BLOCK, 0, 0.94)
    block(s, { x: 0, y: 0.4, z, w: 1.14, h: 1.85, d: 1.14 }, BLOCK, 0, 0.94)
    block(s, { x: 0, y: 1.36, z, w: 1.18, h: 0.08, d: 1.18 }, PALE)
    arch(s, { x: 0, y: 0, z: 0.55, w: 0.42, h: 0.86 }, BRICK, { thick: 0.08, out: 0.05 })
    // Balcón con antepecho pintado.
    block(s, { x: 0, y: 2.18, z, w: 1.62, h: 0.09, d: 1.62 }, WOOD)
    for (const x of [-0.62, 0.62]) for (const dz of [-0.62, 0.62]) beam(s, v(x * 0.82, 1.78, z + dz * 0.82), v(x * 1.18, 2.18, z + dz * 1.18), 0.05)
    for (const side of [-1, 1]) {
      block(s, { x: 0, y: 2.27, z: z + side * 0.77, w: 1.6, h: 0.34, d: 0.06 }, CLOTH)
      block(s, { x: side * 0.77, y: 2.27, z, w: 0.06, h: 0.34, d: 1.6 }, CLOTH)
      block(s, { x: 0, y: 2.6, z: z + side * 0.78, w: 1.7, h: 0.11, d: 0.14 }, TRIM)
      block(s, { x: side * 0.78, y: 2.6, z, w: 0.14, h: 0.11, d: 1.7 }, TRIM)
    }
    const room: Box = { x: 0, y: 2.27, z, w: 0.98, h: 0.95, d: 0.98 }
    block(s, room, STUCCO)
    arch(s, { x: 0, y: 2.36, z: z + 0.49, w: 0.36, h: 0.66 }, BRICK, { thick: 0.07, out: 0.04 })
    block(s, { x: 0.49, y: 2.66, z, w: 0.03, h: 0.32, d: 0.3 }, SHADE)
    for (const x of [-0.7, 0.7]) for (const dz of [-0.7, 0.7]) beam(s, v(x, 2.27, z + dz), v(x, 3.26, z + dz), 0.045)
    hip(s, { ...room, y: 3.22, h: 0.68, w: 1.3, d: 1.3 }, { over: 0.2, ribs: 6, seed: 'torre-r', tip: GOLD })
    FIRES.torre!.forEach((spot) => brazier(s, spot))
  }),
]

/** Templo con columnas sobre un podio, con el foro delante. */
/** Fuente de mármol: un pilón redondo y, en medio, una taza más alta. */
function fountain(s: Shape, x: number, z: number, r: number): void {
  s.tube(v(x, 0, z), v(x, 0.07, z), r * 1.24, r * 1.24, 10, PALE)
  s.tube(v(x, 0.07, z), v(x, 0.28, z), r, r * 1.05, 10, MARBLE)
  s.tube(v(x, 0.27, z), v(x, 0.3, z), r * 0.84, r * 0.84, 10, WATER)
  column(s, x, 0.28, z, 0.44, 0.07, MARBLE)
  s.tube(v(x, 0.7, z), v(x, 0.84, z), 0.08, r * 0.56, 8, MARBLE)
  s.tube(v(x, 0.83, z), v(x, 0.86, z), r * 0.44, r * 0.44, 8, WATER)
  s.tube(v(x, 0.86, z), v(x, 1.08, z), 0.05, 0.02, 6, GOLD)
}

const centro = async () => [
  ...base(6, 'centro-r', GROUND),
  // El templo está dibujado a otra escala, y aquí crece.
  ...own((s) => {
    const z = -0.42
    const podium: Box = { x: 0, y: 0, z, w: 3.36, h: 0.56, d: 3.3 }
    block(s, podium, PALE)
    block(s, { ...podium, h: 0.12, w: 3.5, d: 3.44 }, BLOCK)
    block(s, { ...podium, y: 0.5, h: 0.09, w: 3.48, d: 3.42 }, MARBLE)
    steps(s, { x: 0, y: 0, z: z + 1.7, w: 1.9 }, 5, 0.118, 0.15, [MARBLE, PALE])
    for (const x of [-1.12, 1.12]) block(s, { x, y: 0, z: z + 2.0, w: 0.32, h: 0.62, d: 0.66 }, MARBLE)
    // Cella con columnas alrededor.
    const floor = 0.59
    const tall = 1.62
    const cella: Box = { x: 0, y: floor, z: z - 0.5, w: 2.42, h: tall, d: 2.1 }
    walls(s, cella, 0.42, MARBLE)
    for (const x of [-1.42, -0.86, -0.3, 0.3, 0.86, 1.42]) column(s, x, floor, z + 1.44, tall, 0.115, MARBLE, MARBLE, 8)
    for (const x of [-1.42, 1.42]) for (const dz of [0.86, 0.28, -0.3, -0.88, -1.46]) column(s, x, floor, z + dz, tall, 0.105, MARBLE)
    doorway(s, 0, floor, z + 0.57, 0.66, 1.24)
    for (const x of [-0.82, 0.82]) banner(s, x, floor + 1.42, z + 0.6, 0.34, 0.92)
    // Entablamento, frontón y tejado.
    const top = floor + tall
    block(s, { x: 0, y: top, z, w: 3.18, h: 0.13, d: 3.2 }, MARBLE)
    block(s, { x: 0, y: top + 0.13, z, w: 3.12, h: 0.17, d: 3.14 }, TRIM)
    block(s, { x: 0, y: top + 0.3, z, w: 3.4, h: 0.09, d: 3.42 }, MARBLE)
    const roof: Box = { x: 0, y: top + 0.39, z, w: 3.3, h: 0.92, d: 3.24 }
    tiledGable(s, roof, { over: 0.13, ribs: 15, seed: 'centro-r', along: 'z', ridge: MARBLE, edge: MARBLE })
    gableWalls(s, roof, CLOTH, 'z')
    // Corona dorada en el frontón y un águila en lo alto.
    const front = z + 1.63
    s.tube(v(0, top + 0.74, front), v(0, top + 0.74, front + 0.06), 0.25, 0.25, 12, GOLD)
    s.tube(v(0, top + 0.74, front + 0.05), v(0, top + 0.74, front + 0.075), 0.15, 0.15, 10, CLOTH)
    for (const x of [-1.62, 1.62]) s.tube(v(x, top + 0.42, front + 0.08), v(x, top + 0.78, front + 0.08), 0.1, 0.02, 5, GOLD)
    const eagle = v(0, top + 1.42, front + 0.06)
    s.blob(eagle.clone().add(v(0, 0.14, 0)), v(0.1, 0.17, 0.09), 1, 0, createRng('aguila'), GOLD)
    s.blob(eagle.clone().add(v(0, 0.36, 0.05)), v(0.065, 0.07, 0.08), 1, 0, createRng('cabeza'), GOLD)
    for (const side of [-1, 1]) {
      const [root, high, far] = [eagle.clone().add(v(side * 0.07, 0.12, 0)), eagle.clone().add(v(side * 0.24, 0.52, -0.02)), eagle.clone().add(v(side * 0.46, 0.3, -0.04))]
      for (const flip of [false, true]) {
        const pick = flip ? [high, root, far] : [root, high, far]
        s.tri(pick[0]!, pick[1]!, pick[2]!, GOLD, () => (flip ? 0.8 : 1.1))
      }
    }
  }, { z: -0.12, scale: 1.18 }),
  ...own((s) => {
    // Foro: una fuente, un puesto de mercado, estandartes y dos filas de cipreses.
    fountain(s, -2.14, 2.12, 0.46)
    stall(s, 2.16, 2.02)
    for (const x of [-2.5, 2.5]) {
      beam(s, v(x, 0, 1.12), v(x, 2.2, 1.12), 0.045, DARK_WOOD)
      s.tube(v(x, 2.2, 1.12), v(x, 2.42, 1.12), 0.1, 0.02, 6, GOLD)
      banner(s, x, 2.1, 1.17, 0.48, 1.16)
      for (const [k, tall] of [1.95, 1.6, 1.8, 1.5].entries()) cypress(s, x, -2.4 + k * 0.84, tall, 0.25)
    }
    amphora(s, 1.42, 0, 2.6, 1, TRIM)
    amphora(s, -1.42, 0, 2.6, 1, TRIM)
    FIRES.centro!.forEach((spot) => brazier(s, spot, 0.73))
  }),
]

const FIRES: Style['fires'] = {
  centro: [[-1.32, 1.16, 1.75, 0.66], [1.32, 1.16, 1.75, 0.66]],
  torre: [[0.7, 0.5, 0.74, 0.6]],
  cuartel: [[-0.46, 0.98, 1.92, 0.38], [0.46, 0.98, 1.92, 0.38]],
}

export const romanos: Style = { designs: { casa, casa_b, molino, almacen, cuartel, galeria, establo, taller, torre, centro }, fan, fires: FIRES }
