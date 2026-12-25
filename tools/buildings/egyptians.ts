import { createRng } from '../../src/sim/random.ts'
import { solid, type Paint, type Ring, type Shape } from '../../src/render/shape.ts'
import { CLOTH, DARK_WOOD, GOLD, PLANK, SHADE, TRIM, WOOD } from '../../src/render/tones.ts'
import { amphora, balls, brazier, bush, catapultFrame, dummy, goldBox, horse, palm, stall, target, torch, weapons } from './goods.ts'
import { banner, canopy, merlons, rampart, steps } from './masonry.ts'
import { base, on, own, type Style } from './style.ts'
import { beam, block, fence, hay, v, wheel, type Box, type Ground } from './timber.ts'

/** El Nilo: muros de adobe y arenisca en talud, azoteas con toldos, cornisas pintadas y obeliscos. */

const SAND = solid('#e3c48e')
const PALE = solid('#efdcb2')
const ADOBE = solid('#d3a66f')
const DARK_ADOBE = solid('#b98a57')
const LIME = solid('#f2ead8')
const GRANITE = solid('#c08a78')
const WATER = solid('#4a9db0')
const REED = solid('#6d9447')
const GROUND: Ground = { floor: solid('#cfae78'), edge: [solid('#dcc08e'), solid('#c6a673')] }

const disc = (x: number, y: number, z: number, rx: number, rz = rx): Ring => ({ center: v(x, y, z), u: v(rx, 0, 0), v: v(0, 0, rz) })

/** Muro en talud: más ancho abajo que arriba. `w` y `d` son los de abajo. */
const batter = 0.92
const wall = (s: Shape, box: Box, paint: Paint = SAND, taper = batter) => block(s, box, paint, 0, taper)

/** Suelo de azotea pintado, con su orla: desde arriba es lo que dice de qué bando es el edificio. */
function terrace(s: Shape, { x, y, z, w, d }: Omit<Box, 'h'>, paints: readonly [Paint, Paint] = [CLOTH, TRIM]): void {
  const rug = (inset: number, up: number, paint: Paint) => {
    const [a, b] = [w / 2 - inset, d / 2 - inset]
    s.quad(v(x - a, y + up, z + b), v(x + a, y + up, z + b), v(x + a, y + up, z - b), v(x - a, y + up, z - b), paint)
  }
  rug(0, 0.008, paints[1])
  rug(0.07, 0.016, paints[0])
}

/** Cornisa egipcia: una moldura, una garganta que se abre hacia fuera y un filete. `w` y `d` son los del muro. */
function cornice(s: Shape, { x, y, z, w, d }: Omit<Box, 'h'>, size = 0.2, paints: readonly [Paint, Paint] = [CLOTH, TRIM]): void {
  block(s, { x, y: y - 0.02, z, w: w + 0.06, h: 0.07, d: d + 0.06 }, paints[1])
  const [low, high] = [y + 0.05, y + 0.05 + size]
  const grow = size * 0.62
  const at = (r: number, up: number) => [v(x - w / 2 - r, up, z + d / 2 + r), v(x + w / 2 + r, up, z + d / 2 + r), v(x + w / 2 + r, up, z - d / 2 - r), v(x - w / 2 - r, up, z - d / 2 - r)]
  const [a, b, c] = [at(0, low), at(grow * 0.35, low + size * 0.6), at(grow, high)]
  for (let k = 0; k < 4; k++) {
    const n = (k + 1) % 4
    s.quad(a[k]!, a[n]!, b[n]!, b[k]!, paints[0], () => 0.92)
    s.quad(b[k]!, b[n]!, c[n]!, c[k]!, paints[0], () => 1.02)
  }
  s.quad(c[0]!, c[1]!, c[2]!, c[3]!, PALE)
  block(s, { x, y: high, z, w: w + grow * 2 + 0.02, h: 0.05, d: d + grow * 2 + 0.02 }, PALE)
  terrace(s, { x, y: high + 0.05, z, w: w + grow * 2 - 0.2, d: d + grow * 2 - 0.2 })
}

/** Antepecho de una azotea. */
function parapet(s: Shape, { x, y, z, w, d }: Omit<Box, 'h'>, paint: Paint = ADOBE, tall = 0.15, thick = 0.1): void {
  for (const side of [-1, 1]) {
    block(s, { x, y, z: z + side * (d / 2 - thick / 2), w, h: tall, d: thick }, paint)
    block(s, { x: x + side * (w / 2 - thick / 2), y, z, w: thick, h: tall, d: d - thick * 2 }, paint)
  }
}

/** Casa de adobe con azotea y una franja pintada bajo el antepecho. */
function adobe(s: Shape, box: Box, paint: Paint = ADOBE, band: Paint = CLOTH): void {
  const { x, y, z, w, h, d } = box
  wall(s, box, paint, 0.95)
  const [tw, td] = [w * 0.95, d * 0.95]
  block(s, { x, y: y + h - 0.17, z, w: tw + 0.05, h: 0.14, d: td + 0.05 }, band)
  block(s, { x, y: y + h - 0.02, z, w: tw + 0.02, h: 0.03, d: td + 0.02 }, PALE)
  parapet(s, { x, y: y + h, z, w: tw + 0.04, d: td + 0.04 }, paint)
  terrace(s, { x, y: y + h + 0.01, z, w: tw - 0.34, d: td - 0.34 })
}

/** Puerta con marco de piedra y dintel pintado. */
function portal(s: Shape, x: number, y: number, z: number, w: number, h: number, frame: Paint = PALE): void {
  block(s, { x, y, z, w, h, d: 0.05 }, SHADE)
  for (const side of [-1, 1]) block(s, { x: x + side * (w / 2 + 0.05), y, z: z + 0.02, w: 0.1, h: h + 0.02, d: 0.1 }, frame)
  block(s, { x, y: y + h, z: z + 0.02, w: w + 0.24, h: 0.1, d: 0.12 }, CLOTH)
  block(s, { x, y: y + h + 0.1, z: z + 0.03, w: w + 0.3, h: 0.05, d: 0.15 }, TRIM)
}

/** Ventanuco alto. */
const slit = (s: Shape, x: number, y: number, z: number, w = 0.12, h = 0.24) => block(s, { x, y, z, w, h, d: 0.03 }, SHADE)

/** Columna en forma de papiro, con el capitel abierto y anillos de color. */
function papyrus(s: Shape, x: number, y: number, z: number, h: number, r = 0.09): void {
  s.tube(v(x, y, z), v(x, y + r * 0.6, z), r * 1.5, r * 1.5, 8, PALE)
  const neck = y + h * 0.76
  s.loft([disc(x, y + r * 0.6, z, r * 0.86), disc(x, y + h * 0.2, z, r * 1.05), disc(x, neck, z, r * 0.82)], 7, LIME)
  s.tube(v(x, neck - 0.05, z), v(x, neck + 0.03, z), r * 0.98, r * 0.98, 7, TRIM)
  s.loft([disc(x, neck + 0.03, z, r * 0.8), disc(x, y + h * 0.88, z, r * 1.05), disc(x, y + h - r * 0.4, z, r * 1.7)], 8, CLOTH)
  block(s, { x, y: y + h - r * 0.4, z, w: r * 2.1, h: r * 0.4, d: r * 2.1 }, PALE)
}

/** Obelisco de granito con la punta dorada. */
function obelisk(s: Shape, x: number, z: number, h: number, w = 0.3): void {
  block(s, { x, y: 0, z, w: w * 1.7, h: 0.14, d: w * 1.7 }, PALE)
  block(s, { x, y: 0.14, z, w, h: h - 0.14, d: w }, GRANITE, 0, 0.7)
  const top = w * 0.35
  const tip = v(x, h + w * 0.8, z)
  const c = [v(x - top, h, z + top), v(x + top, h, z + top), v(x + top, h, z - top), v(x - top, h, z - top)]
  for (let k = 0; k < 4; k++) s.tri(c[k]!, c[(k + 1) % 4]!, tip, GOLD)
  for (const t of [0.3, 0.55]) block(s, { x, y: h * t, z: z + w * 0.5 * (1 - 0.3 * t), w: w * 0.4, h: h * 0.12, d: 0.02 }, GOLD)
}

/** Toldo sobre cuatro palos. `low` y `high` son la altura delante y detrás. */
function awning(s: Shape, { x, z, w, d }: { x: number; z: number; w: number; d: number }, y: number, low: number, high: number, stripes = 5): void {
  for (const side of [-1, 1]) {
    beam(s, v(x + side * (w / 2 - 0.05), y, z + d / 2 - 0.05), v(x + side * (w / 2 - 0.05), low, z + d / 2 - 0.05), 0.032)
    if (high > y) beam(s, v(x + side * (w / 2 - 0.05), y, z - d / 2 + 0.05), v(x + side * (w / 2 - 0.05), high, z - d / 2 + 0.05), 0.032)
  }
  canopy(s, [v(x - w / 2, low, z + d / 2), v(x + w / 2, low, z + d / 2), v(x + w / 2, high, z - d / 2), v(x - w / 2, high, z - d / 2)], stripes, 0.06)
}

/** Mástil con gallardetes largos, como los de la fachada de un templo. */
function mast(s: Shape, x: number, y: number, z: number, h: number): void {
  beam(s, v(x, y, z), v(x, y + h, z), 0.038, WOOD)
  s.tube(v(x, y + h, z), v(x, y + h + 0.14, z), 0.06, 0.01, 5, GOLD)
  for (const [k, paint] of [CLOTH, TRIM].entries()) {
    const top = y + h - 0.06 - k * 0.2
    const [a, b, c, d] = [v(x, top, z), v(x + 0.34, top - 0.05, z + 0.05), v(x + 0.36, top - 0.2, z + 0.03), v(x, top - 0.17, z)]
    s.quad(d, c, b, a, paint)
    s.quad(a, b, c, d, paint, () => 0.7)
  }
}

/** Escalera pegada a un muro, que sube hacia el norte. */
function stair(s: Shape, { x, z, w }: { x: number; z: number; w: number }, count: number, rise: number, run: number, paint: Paint = ADOBE): void {
  for (let k = 0; k < count; k++) block(s, { x, y: 0, z: z - run * k, w, h: rise * (k + 1), d: run * 1.02 }, paint)
}

const casa = async () => [
  ...base(3, 'casa-e', GROUND),
  ...own((s) => {
    const house: Box = { x: -0.2, y: 0, z: -0.35, w: 1.9, h: 1.22, d: 1.65 }
    adobe(s, house)
    // Cuarto de la azotea.
    const room: Box = { x: -0.62, y: 1.22, z: -0.62, w: 0.92, h: 0.82, d: 0.92 }
    adobe(s, room, PALE, TRIM)
    slit(s, -0.62, 1.55, -0.16, 0.16, 0.22)
    awning(s, { x: 0.36, z: -0.4, w: 0.78, d: 1.3 }, 1.22, 1.86, 2.02, 4)
    portal(s, -0.35, 0, 0.45, 0.42, 0.74)
    slit(s, 0.3, 0.62, 0.45)
    slit(s, -0.86, 0.62, 0.45)
    stair(s, { x: 0.98, z: 0.62, w: 0.42 }, 7, 0.17, 0.19)
    amphora(s, 0.36, 0, 0.72, 0.95, CLOTH, LIME)
    amphora(s, 0.1, 0, 0.82, 0.75)
    amphora(s, 0.55, 0, 0.98, 0.7)
    palm(s, -1.12, 0.95, 1.75, 0.16, 'casa-e')
  }),
]

const casa_b = async () => [
  ...base(3, 'casa-eb', GROUND),
  ...own((s) => {
    const house: Box = { x: 0, y: 0, z: -0.72, w: 2.4, h: 1.12, d: 1.12 }
    adobe(s, house)
    const upper: Box = { x: 0.66, y: 1.12, z: -0.74, w: 1.02, h: 0.92, d: 0.98 }
    adobe(s, upper, PALE, TRIM)
    slit(s, 0.46, 1.46, -0.24, 0.14, 0.24)
    slit(s, 0.86, 1.46, -0.24, 0.14, 0.24)
    // Patio con tapia, toldo y horno de pan.
    block(s, { x: -1.14, y: 0, z: 0.5, w: 0.14, h: 0.46, d: 1.42 }, ADOBE)
    block(s, { x: 1.14, y: 0, z: 0.5, w: 0.14, h: 0.46, d: 1.42 }, ADOBE)
    block(s, { x: -0.72, y: 0, z: 1.16, w: 0.96, h: 0.46, d: 0.14 }, ADOBE)
    block(s, { x: 0.78, y: 0, z: 1.16, w: 0.84, h: 0.46, d: 0.14 }, ADOBE)
    awning(s, { x: -0.42, z: 0.32, w: 1.24, d: 1.06 }, 0, 0.92, 1.0, 5)
    portal(s, 0.62, 0, -0.17, 0.4, 0.7)
    s.loft([disc(0.72, 0, 0.72, 0.3), disc(0.72, 0.24, 0.72, 0.28), disc(0.72, 0.44, 0.72, 0.17), disc(0.72, 0.52, 0.72, 0.06)], 9, DARK_ADOBE)
    s.blob(v(0.72, 0.16, 0.98), v(0.11, 0.1, 0.04), 0, 0, createRng('horno'), SHADE)
    amphora(s, -0.95, 0, 0.95, 0.8, CLOTH, LIME)
    amphora(s, -0.72, 0, 0.98, 0.65)
    amphora(s, -0.75, 1.12, -0.6, 0.6)
    amphora(s, -0.95, 1.12, -0.85, 0.7, TRIM)
    bush(s, 1.3, 1.3, 0.13)
  }),
]

/** Silos de grano en forma de colmena; el grande lleva unas velas de tela. */
const HUB = v(0.12, 2.28, 0.86)
function silo(s: Shape, x: number, z: number, r: number, h: number): void {
  const rings = [[0, 1], [0.16, 1.02], [0.4, 0.98], [0.62, 0.84], [0.8, 0.6], [0.93, 0.32], [1, 0.14]] as const
  s.loft(rings.map(([t, k]) => disc(x, h * t, z, r * k)), 12, (ring) => (ring === 1 ? CLOTH : ring === 3 ? TRIM : LIME))
  s.tube(v(x, h - 0.02, z), v(x, h + 0.1, z), r * 0.17, r * 0.13, 7, DARK_ADOBE)
}
const molino: Style['designs'][string] = async (kit) => [
  ...base(3, 'molino-e', GROUND),
  ...own((s) => {
    silo(s, 0.12, -0.2, 0.96, 3)
    silo(s, -0.98, -0.88, 0.46, 1.45)
    silo(s, 1.12, -1.0, 0.4, 1.2)
    beam(s, v(0.12, 2.28, 0), v(0.12, 2.28, 0.95), 0.08, DARK_WOOD)
    for (const x of [-0.1, 0.34]) beam(s, v(x, 1.96, 0.42), v(0.12, 2.28, 0.6), 0.04, DARK_WOOD)
    portal(s, 0.12, 0, 0.74, 0.42, 0.68)
    // Montón de grano y espuertas.
    s.loft([disc(-0.86, 0, 0.72, 0.42), disc(-0.86, 0.16, 0.72, 0.28), disc(-0.86, 0.3, 0.72, 0.05)], 9, solid('#e0b04a'))
    amphora(s, 1.1, 0, 0.42, 0.9, CLOTH, LIME)
    amphora(s, 1.22, 0, 0.75, 0.75)
    amphora(s, 0.92, 0, 0.95, 0.75, TRIM)
  }),
  ...on(await kit.prop('sack'), { x: -0.45, z: 1.12, scale: 2.7, turn: 0.4 }),
]
const fan = {
  hub: HUB.clone().add(v(0, 0.1, 0)),
  soup: own((s) => {
    const arms = 6
    const long = 1.18
    s.tube(v(0, 0, -0.05), v(0, 0, 0.16), 0.11, 0.07, 6, DARK_WOOD)
    const p = (a: number, r: number, across: number, z: number) => v(Math.sin(a) * r + Math.cos(a) * across, Math.cos(a) * r - Math.sin(a) * across, z)
    for (let k = 0; k < arms; k++) {
      const a = (k / arms) * Math.PI * 2 + 0.2
      beam(s, v(0, 0, 0.05), p(a, long, 0, 0.05), 0.03, WOOD)
      // Vela de listas, sujeta a un palo.
      const paint = k % 2 ? TRIM : CLOTH
      const [r0, r1, r2] = [long * 0.3, long * 0.66, long * 0.98]
      for (const [from, to, w0, w1] of [[r0, r1, 0.24, 0.32], [r1, r2, 0.32, 0.4]] as const) {
        const q = [p(a, from, 0, 0.07), p(a, from, w0, 0.0), p(a, to, w1, 0.0), p(a, to, 0, 0.07)] as const
        s.quad(q[3], q[2], q[1], q[0], paint, () => (from === r0 ? 0.92 : 1.05))
        s.quad(q[0], q[1], q[2], q[3], paint, () => 0.7)
      }
      beam(s, p(a, long * 0.98, -0.02, 0.05), p(a, long * 0.98, 0.42, 0.01), 0.018, DARK_WOOD)
    }
  }, { y: -0.1 }),
}

/** Tres bóvedas de almacén y un patio con el género. */
const almacen: Style['designs'][string] = async (kit) => {
  const lumber = await kit.prop('resource_lumber')
  return [
    ...base(3, 'almacen-e', GROUND),
    ...own((s) => {
      const [back, front] = [-1.25, -0.2]
      for (const x of [-0.8, 0, 0.8]) {
        const r = 0.42
        const n = 7
        const at = (q: number, z: number, grow = 0) => v(x - Math.cos((q / n) * Math.PI) * (r + grow), 0.62 + Math.sin((q / n) * Math.PI) * (r + grow), z)
        block(s, { x, y: 0, z: (back + front) / 2, w: r * 2, h: 0.62, d: front - back }, LIME)
        const bands = [[0, 0.3, CLOTH], [0.3, 0.4, TRIM], [0.4, 0.74, LIME], [0.74, 0.8, TRIM], [0.8, 1, CLOTH]] as const
        for (let q = 0; q < n; q++) {
          const light = q % 2 ? 0.94 : 1.04
          for (const [from, to, paint] of bands) {
            const [z0, z1] = [front + (back - front) * from, front + (back - front) * to]
            s.quad(at(q, z0), at(q + 1, z0), at(q + 1, z1), at(q, z1), paint, () => light)
          }
          s.tri(at(q + 1, front), at(q, front), v(x, 0.62, front), PALE)
          s.tri(at(q, back), at(q + 1, back), v(x, 0.62, back), PALE)
        }
        block(s, { x, y: 0, z: front + 0.02, w: 0.36, h: 0.56, d: 0.05 }, SHADE)
        block(s, { x, y: 0.56, z: front + 0.03, w: 0.5, h: 0.08, d: 0.08 }, PALE)
      }
      // Toldo a un lado.
      awning(s, { x: -0.72, z: 0.72, w: 1.24, d: 0.98 }, 0, 0.98, 1.1, 6)
      goldBox(s, 0.95, 1.02, -0.12)
      for (const [x, y, z] of [[0.36, 0, 0.42], [0.78, 0, 0.4], [0.56, 0.27, 0.4]] as const) block(s, { x, y, z, w: 0.38, h: 0.26, d: 0.36 }, y ? PALE : SAND, x * 0.2)
      amphora(s, 0.1, 0, 0.9, 0.85, CLOTH, LIME)
      amphora(s, 0.3, 0, 1.14, 0.75)
      amphora(s, 1.22, 0, 0.3, 0.9, TRIM)
    }),
    ...[0, 0.34].flatMap((x) => on(lumber, { x: -1.02 + x, z: 0.72, scale: 1.36, turn: 1.57 })),
  ]
}

/** Dos torres en talud a los lados de una puerta. `x` es el centro de cada una. */
function pylon(s: Shape, { x, y, z, w, h, d }: Box): void {
  wall(s, { x, y, z, w, h, d }, SAND, 0.84)
  // Zócalo y paño pintados.
  wall(s, { x, y, z, w: w + 0.05, h: h * 0.16, d: d + 0.05 }, CLOTH, 0.975)
  const front = z + d / 2
  const panel = (t0: number, t1: number, width: number, out: number, paint: Paint) => {
    const at = (side: number, t: number) => v(x + (side * width) / 2, y + h * t, front - d * 0.08 * t + out)
    s.quad(at(-1, t0), at(1, t0), at(1, t1), at(-1, t1), paint)
  }
  panel(0.24, 0.88, w * 0.6, 0.014, PALE)
  for (const t of [0.29, 0.44, 0.59, 0.74]) panel(t, t + 0.09, w * 0.48, 0.03, t === 0.44 || t === 0.74 ? TRIM : CLOTH)
  cornice(s, { x, y: y + h, z, w: w * 0.84, d: d * 0.84 }, 0.2)
}

/** Fortaleza del desierto: muralla en talud, puerta entre dos torres y tiendas dentro. */
const cuartel = async () => [
  ...base(4, 'cuartel-e', GROUND),
  ...own((s) => {
    const fort: Box = { x: 0, y: 0, z: -0.1, w: 3.5, h: 1.15, d: 3.2 }
    rampart(s, fort, 1.2, 0.3, SAND, 0.97)
    merlons(s, { ...fort, y: 1.15, w: 3.4, d: 3.1 }, PALE, { size: 0.24, tall: 0.18, thick: 0.13, gap: 0.8 })
    for (const x of [-1, 1]) pylon(s, { x: x * 0.92, y: 0, z: 1.38, w: 0.98, h: 2.2, d: 0.62 })
    block(s, { x: 0, y: 1.02, z: 1.36, w: 1.0, h: 0.5, d: 0.4 }, SAND)
    cornice(s, { x: 0, y: 1.5, z: 1.36, w: 0.94, d: 0.4 }, 0.13)
    s.tube(v(0, 1.26, 1.56), v(0, 1.26, 1.6), 0.14, 0.14, 10, GOLD)
    for (const x of [-0.45, 0.45]) block(s, { x, y: 0, z: 1.4, w: 0.12, h: 1.04, d: 0.44 }, PALE)
    // Edificio del fondo con azotea entoldada.
    adobe(s, { x: 0, y: 0, z: -1.02, w: 2.5, h: 1.42, d: 1.02 }, PALE)
    awning(s, { x: -0.5, z: -1.02, w: 1.3, d: 0.86 }, 1.42, 1.98, 2.1, 6)
    portal(s, 0, 0, -0.52, 0.46, 0.78)
    slit(s, -0.8, 0.7, -0.52)
    slit(s, 0.8, 0.7, -0.52)
    mast(s, 0.9, 1.42, -1.1, 1.25)
    weapons(s, -0.92, 0.32, 0.8)
    dummy(s, 0.86, 0.42, solid('#c98f45'))
    for (const x of [-0.42, 0.42]) mast(s, x * 3.35, 1.1, 1.86 - 0.1, 1.6)
    FIRES.cuartel!.forEach((spot) => torch(s, spot))
  }),
]

/** Pórtico de columnas de papiro y dianas sobre la arena. */
const galeria: Style['designs'][string] = async (kit) => [
  ...base(4, 'galeria-e', GROUND),
  ...own((s) => {
    // Torre con azotea.
    const tower: Box = { x: -1.12, y: 0, z: -1.05, w: 1.34, h: 2.25, d: 1.34 }
    wall(s, tower, SAND, 0.88)
    wall(s, { ...tower, w: 1.39, d: 1.39, h: 0.36 }, CLOTH, 0.98)
    cornice(s, { x: -1.12, y: 2.25, z: -1.05, w: 1.18, d: 1.18 }, 0.22)
    merlons(s, { x: -1.12, y: 2.56, z: -1.05, w: 1.3, d: 1.3 }, PALE, { size: 0.22, tall: 0.17, thick: 0.12, gap: 0.9 })
    awning(s, { x: -1.12, z: -1.05, w: 0.98, d: 0.98 }, 2.5, 3.12, 3.24, 4)
    portal(s, -1.12, 0, -0.34, 0.42, 0.76)
    slit(s, -1.36, 1.35, -0.46, 0.13, 0.32)
    slit(s, -0.88, 1.35, -0.46, 0.13, 0.32)
    // Pórtico.
    block(s, { x: 0.68, y: 0, z: -1.55, w: 2.3, h: 1.36, d: 0.24 }, SAND)
    block(s, { x: 0.68, y: 0, z: -1.05, w: 2.34, h: 0.12, d: 1.2 }, PALE)
    for (const x of [-0.24, 0.37, 0.98, 1.6]) papyrus(s, x, 0.12, -0.66, 1.2, 0.09)
    block(s, { x: 0.68, y: 1.32, z: -1.08, w: 2.3, h: 0.14, d: 1.12 }, SAND)
    cornice(s, { x: 0.68, y: 1.46, z: -1.08, w: 2.26, d: 1.08 }, 0.18)
    for (const x of [0.1, 0.68, 1.26]) banner(s, x, 1.2, -1.41, 0.3, 0.8)
    target(s, -0.85, 0.72, 0.55, 0.36)
    target(s, 0.25, 0.3, 0.1, 0.36)
    target(s, 1.22, 0.62, -0.45, 0.36)
    palm(s, 1.62, 1.45, 1.7, -0.14, 'galeria-e')
    bush(s, 1.42, 1.62, 0.14)
    bush(s, -1.6, 1.62, 0.16)
  }),
  ...on(await kit.prop('bucket_arrows'), { x: -0.2, z: 1.3, scale: 2.2, turn: 0.4 }),
]

/** Cuadras con pilares y azotea, y un carro en el corral. */
const establo = async () => [
  ...base(4, 'establo-e', GROUND),
  ...own((s) => {
    const barn: Box = { x: 0, y: 0, z: -0.86, w: 3.4, h: 1.28, d: 1.36 }
    wall(s, { ...barn, z: -1.1, d: 0.88 }, SAND, 0.98)
    for (const x of [-1.62, -0.82, 0, 0.82, 1.62]) wall(s, { x, y: 0, z: -0.36, w: 0.26, h: 1.16, d: 0.26 }, PALE, 0.9)
    block(s, { x: 0, y: 0, z: -0.62, w: 3.2, h: 1.1, d: 0.06 }, SHADE)
    block(s, { x: 0, y: 1.14, z: -0.86, w: 3.42, h: 0.18, d: 1.34 }, SAND)
    cornice(s, { x: 0, y: 1.32, z: -0.86, w: 3.36, d: 1.3 }, 0.2)
    for (const x of [-1.22, -0.41, 0.41, 1.22]) block(s, { x, y: 0, z: -0.34, w: 0.56, h: 0.36, d: 0.05 }, PLANK)
    // Cuarto del forraje, en la azotea.
    adobe(s, { x: -1.02, y: 1.6, z: -0.9, w: 0.95, h: 0.66, d: 0.86 }, PALE, TRIM)
    awning(s, { x: 0.52, z: -0.88, w: 1.62, d: 0.96 }, 1.58, 2.06, 2.18, 7)
    hay(s, 0.2, 1.6, -1.1, 0.1)
    hay(s, 0.76, 1.6, -1.12, -0.1)
    fence(s, v(-1.72, 0, 0.1), v(-1.72, 0, 1.7), 3)
    fence(s, v(-1.72, 0, 1.7), v(0.2, 0, 1.7), 4)
    block(s, { x: -0.72, y: 0, z: 1.38, w: 0.95, h: 0.26, d: 0.34 }, SAND)
    block(s, { x: -0.72, y: 0.21, z: 1.38, w: 0.81, h: 0.06, d: 0.21 }, WATER)
    // Carro de guerra desenganchado.
    for (const x of [0.86, 1.56]) wheel(s, v(x, 0.34, 0.92), 0.34, 0.06)
    beam(s, v(0.82, 0.34, 0.92), v(1.6, 0.34, 0.92), 0.035, DARK_WOOD)
    beam(s, v(1.21, 0.36, 0.9), v(1.21, 0.14, 1.74), 0.035, WOOD)
    block(s, { x: 1.21, y: 0.36, z: 0.86, w: 0.56, h: 0.05, d: 0.46 }, PLANK)
    block(s, { x: 1.21, y: 0.41, z: 1.08, w: 0.56, h: 0.36, d: 0.05 }, CLOTH)
    for (const x of [0.94, 1.48]) block(s, { x, y: 0.41, z: 0.9, w: 0.05, h: 0.26, d: 0.4 }, CLOTH)
    block(s, { x: 1.21, y: 0.76, z: 1.08, w: 0.6, h: 0.05, d: 0.08 }, TRIM)
    palm(s, 1.62, 1.6, 1.7, -0.14, 'establo-e')
  }),
  ...on(horse([0.85, 0.8, 0.74]), { x: -0.86, z: 0.62, scale: 0.6, turn: 1.25 }),
]

/** Cantería: horno, catapulta a medio montar y un obelisco tumbado en su trineo. */
const taller: Style['designs'][string] = async (kit) => [
  ...base(4, 'taller-e', GROUND),
  ...own((s) => {
    const hall: Box = { x: -0.62, y: 0, z: -1.02, w: 2.3, h: 1.5, d: 1.36 }
    adobe(s, hall, SAND)
    block(s, { x: -0.62, y: 0, z: -0.34, w: 1.5, h: 1.04, d: 0.06 }, SHADE)
    for (const x of [-1.42, -0.62, 0.18]) wall(s, { x, y: 0, z: -0.32, w: 0.22, h: 1.08, d: 0.16 }, PALE, 0.92)
    block(s, { x: -0.62, y: 1.06, z: -0.32, w: 1.92, h: 0.13, d: 0.18 }, TRIM)
    awning(s, { x: -0.62, z: 0.12, w: 2.1, d: 0.84 }, 0, 0.94, 1.22, 8)
    adobe(s, { x: -1.16, y: 1.5, z: -1.1, w: 0.95, h: 0.62, d: 0.9 }, PALE, TRIM)
    for (const [k, z] of [-1.32, -0.9].entries()) amphora(s, 0.05 + k * 0.24, 1.5, z, 0.75, k ? CLOTH : null, LIME)
    // Horno de fundición.
    s.loft([disc(1.2, 0, -1.02, 0.56), disc(1.2, 0.5, -1.02, 0.52), disc(1.2, 1.1, -1.02, 0.36), disc(1.2, 1.7, -1.02, 0.26)], 10, (ring) => (ring === 1 ? DARK_ADOBE : ADOBE))
    s.tube(v(1.2, 1.66, -1.02), v(1.2, 1.74, -1.02), 0.3, 0.3, 10, CLOTH)
    s.tube(v(1.2, 1.72, -1.02), v(1.2, 1.76, -1.02), 0.2, 0.2, 9, SHADE)
    block(s, { x: 1.2, y: 0.08, z: -0.5, w: 0.34, h: 0.32, d: 0.08 }, solid('#ff8a2a'))
    block(s, { x: 1.2, y: 0.4, z: -0.5, w: 0.5, h: 0.1, d: 0.14 }, PALE)
    catapultFrame(s, 0.82, 0.92)
    balls(s, 0.02, 0.98, GRANITE)
    // Obelisco tumbado, sobre un trineo.
    for (const z of [1.34, 1.66]) beam(s, v(-1.72, 0.07, z), v(0.0, 0.07, z), 0.05, DARK_WOOD)
    for (const x of [-1.5, -0.86, -0.22]) beam(s, v(x, 0.14, 1.26), v(x, 0.14, 1.74), 0.045, WOOD)
    const [thin, thick, length] = [0.11, 0.17, 1.5]
    const end = (x: number, r: number) => [v(x, 0.34 - r, 1.5 + r), v(x, 0.34 - r, 1.5 - r), v(x, 0.34 + r, 1.5 - r), v(x, 0.34 + r, 1.5 + r)]
    const [a, b] = [end(-1.66, thick), end(-1.66 + length, thin)]
    for (let k = 0; k < 4; k++) s.quad(b[k]!, a[k]!, a[(k + 1) % 4]!, b[(k + 1) % 4]!, GRANITE)
    s.quad(a[1]!, a[0]!, a[3]!, a[2]!, GRANITE)
    for (let k = 0; k < 4; k++) s.tri(b[(k + 1) % 4]!, v(0.08, 0.34, 1.5), b[k]!, GOLD)
  }),
  ...on(await kit.prop('resource_lumber'), { x: 1.5, z: 1.72, scale: 1.3, turn: 0.1 }),
]

/** Torre en talud con cornisa pintada, almenas y un toldo arriba. */
const torre = async () => [
  ...base(2, 'torre-e', GROUND),
  ...own((s) => {
    const z = -0.08
    const tower: Box = { x: 0, y: 0, z, w: 1.42, h: 2.62, d: 1.42 }
    wall(s, tower, SAND, 0.76)
    wall(s, { ...tower, w: 1.48, d: 1.48, h: 0.4 }, CLOTH, 0.965)
    block(s, { x: 0, y: 1.52, z, w: 1.27, h: 0.1, d: 1.27 }, TRIM)
    portal(s, 0, 0, 0.67, 0.38, 0.72)
    slit(s, 0, 1.78, 0.5, 0.13, 0.36)
    block(s, { x: 0.6, y: 1.78, z, w: 0.03, h: 0.36, d: 0.13 }, SHADE)
    cornice(s, { x: 0, y: 2.62, z, w: 1.08, d: 1.08 }, 0.3)
    merlons(s, { x: 0, y: 3, z, w: 1.42, d: 1.42 }, PALE, { size: 0.26, tall: 0.2, thick: 0.13, gap: 0.8 })
    awning(s, { x: 0, z, w: 1.02, d: 1.02 }, 2.98, 3.72, 3.88, 4)
    mast(s, 0.55, 2.98, -0.55, 1.35)
    FIRES.torre!.forEach((spot) => brazier(s, spot))
  }),
]

/** Templo: dos grandes pilonos, sala de columnas con azotea y dos obeliscos en la entrada. */
/** Estanque sagrado, con matas de papiro en las esquinas. */
function pond(s: Shape, x: number, z: number, w: number, d: number): void {
  block(s, { x, y: 0, z, w, h: 0.14, d }, PALE)
  block(s, { x, y: 0.13, z, w: w - 0.2, h: 0.03, d: d - 0.2 }, WATER)
  const rng = createRng('papiros')
  for (const [side, front] of [[-1, -1], [1, -1], [-1, 1]] as const) {
    for (let k = 0; k < 4; k++) {
      const [px, pz] = [x + side * (w / 2 - 0.18) + rng.range(-0.08, 0.08), z + front * (d / 2 - 0.18) + rng.range(-0.06, 0.06)]
      const tip = v(px + rng.range(-0.08, 0.08), rng.range(0.42, 0.62), pz + rng.range(-0.05, 0.05))
      s.tube(v(px, 0.14, pz), tip, 0.014, 0.012, 3, REED)
      s.tube(tip, tip.clone().add(v(0, 0.09, 0)), 0.02, 0.08, 5, REED, () => 1.25)
    }
  }
}

const centro = async () => [
  ...base(6, 'centro-e', GROUND),
  // El templo está dibujado a otra escala, y aquí crece.
  ...own((s) => {
    // Sala, con el cuerpo central más alto.
    const hall: Box = { x: 0, y: 0, z: -1.06, w: 4.1, h: 1.62, d: 2.3 }
    wall(s, hall, SAND, 0.95)
    wall(s, { ...hall, w: 4.16, d: 2.36, h: 0.34 }, CLOTH, 0.99)
    cornice(s, { x: 0, y: 1.62, z: -1.06, w: 3.88, d: 2.16 }, 0.2)
    const nave: Box = { x: 0, y: 1.82, z: -1.06, w: 1.72, h: 0.82, d: 2.0 }
    wall(s, nave, PALE, 0.95)
    cornice(s, { x: 0, y: 2.64, z: -1.06, w: 1.6, d: 1.86 }, 0.2, [TRIM, CLOTH])
    for (const side of [-1, 1]) for (const z of [-1.6, -1.06, -0.52]) block(s, { x: side * 0.85, y: 2.06, z, w: 0.05, h: 0.34, d: 0.2 }, SHADE)
    awning(s, { x: -1.42, z: -1.06, w: 0.92, d: 1.6 }, 1.85, 2.42, 2.56, 5)
    awning(s, { x: 1.42, z: -1.06, w: 0.92, d: 1.6 }, 1.85, 2.42, 2.56, 5)
    // Fachada.
    for (const x of [-1, 1]) {
      pylon(s, { x: x * 1.28, y: 0, z: 0.5, w: 1.62, h: 3, d: 0.86 })
      for (const dx of [-0.42, 0.42]) mast(s, x * 1.28 + dx, 0, 1.02, 3.75)
    }
    block(s, { x: 0, y: 1.5, z: 0.5, w: 1.1, h: 0.42, d: 0.6 }, SAND)
    cornice(s, { x: 0, y: 1.9, z: 0.5, w: 1.02, d: 0.6 }, 0.16)
    block(s, { x: 0, y: 0, z: 0.3, w: 0.9, h: 1.5, d: 0.06 }, SHADE)
    for (const x of [-0.5, 0.5]) block(s, { x, y: 0, z: 0.52, w: 0.14, h: 1.52, d: 0.64 }, PALE)
    // Disco solar con alas sobre la puerta.
    s.tube(v(0, 1.7, 0.8), v(0, 1.7, 0.85), 0.14, 0.14, 10, GOLD)
    for (const side of [-1, 1]) for (const [k, paint] of [CLOTH, TRIM].entries()) {
      const [a, b, c, d] = [v(side * 0.13, 1.76 - k * 0.1, 0.82), v(side * 0.5, 1.8 - k * 0.1, 0.82), v(side * 0.46, 1.7 - k * 0.1, 0.82), v(side * 0.13, 1.67 - k * 0.1, 0.82)]
      if (side > 0) s.quad(d, c, b, a, paint)
      else s.quad(a, b, c, d, paint)
    }
    steps(s, { x: 0, y: 0, z: 0.88, w: 1.1 }, 1, 0.1, 0.34, [PALE, SAND])
  }, { z: -0.06, scale: 1.17 }),
  ...own((s) => {
    // Avenida: dos obeliscos y cuatro leones de piedra.
    for (const x of [-1, 1]) {
      obelisk(s, x * 1.02, 1.62, 2.7, 0.4)
      for (const z of [1.78, 2.46]) {
        block(s, { x: x * 0.5, y: 0, z, w: 0.28, h: 0.14, d: 0.58 }, PALE)
        block(s, { x: x * 0.5, y: 0.14, z: z - 0.04, w: 0.21, h: 0.17, d: 0.44 }, SAND, 0, 0.9)
        s.blob(v(x * 0.5, 0.39, z + 0.15), v(0.105, 0.135, 0.105), 1, 0.02, createRng('leon'), GOLD)
        block(s, { x: x * 0.5, y: 0.22, z: z + 0.11, w: 0.25, h: 0.21, d: 0.1 }, CLOTH, 0, 0.7)
      }
      palm(s, x * 2.58, 1.48, 1.95, -x * 0.14, `centro-e${x}`)
    }
    // Estanque sagrado y puesto de ofrendas.
    pond(s, -2.02, 2.24, 1.3, 0.84)
    stall(s, 2.06, 2.0)
    amphora(s, 1.36, 0, 2.62, 0.95, CLOTH, LIME)
    amphora(s, 1.16, 0, 2.42, 0.75)
    amphora(s, -1.2, 0, 2.66, 0.95, CLOTH, LIME)
    FIRES.centro!.forEach((spot) => brazier(s, spot))
  }),
]

const FIRES: Style['fires'] = {
  centro: [[-1.6, 0.62, 1.5, 0.6], [1.6, 0.62, 1.5, 0.6]],
  torre: [[0.7, 0.5, 0.76, 0.6]],
  cuartel: [[-0.5, 0.98, 1.88, 0.38], [0.5, 0.98, 1.88, 0.38]],
}

export const egipcios: Style = { designs: { casa, casa_b, molino, almacen, cuartel, galeria, establo, taller, torre, centro }, fan, fires: FIRES }
