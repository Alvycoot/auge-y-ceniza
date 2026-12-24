import { Vector3, type BufferGeometry } from 'three/webgpu'
import { createRng } from '../../src/sim/random.ts'
import { Shape } from '../../src/render/shape.ts'
import { DARK_STONE, DARK_WOOD, GOLD, IRON, PLANK, SHADE, STONE, WOOD } from '../../src/render/tones.ts'
import { createHorse } from '../units/horse.ts'
import { put, soupOf, type Kit, type Soup } from './kit.ts'
import { awning, beam, block, doorway, fence, FLOOR, gable, gableEnds, hay, pennant, timberWalls, v, wheel, yard } from './timber.ts'

const own = (draw: (s: Shape) => void): Soup => {
  const s = new Shape()
  draw(s)
  return put(soupOf(s.build()), { y: FLOOR })
}
const base = (side: number, seed: string) => soupOf(yard(side, seed).build())
/** Las piezas se apoyan en el patio. */
const on = (soup: Soup, spot: Parameters<typeof put>[1]) => put(soup, { ...spot, y: FLOOR + (spot.y ?? 0) })

/** Un caballo parado, con el pelaje ya elegido. */
function horse(coat: [number, number, number]): Soup {
  return createHorse().flatMap(({ geometry }) =>
    soupOf(geometry as BufferGeometry).map(({ p, color, team }) => ({ p, team: 0, color: team > 0.3 ? (color.map((c, k) => c * coat[k]!) as [number, number, number]) : color })),
  )
}

export async function casa(kit: Kit): Promise<Soup> {
  return [
    ...base(3, 'casa'),
    ...on(await kit.building('home_A'), { z: -0.12, scale: 3 }),
    ...on(await kit.prop('barrel'), { x: 1.02, z: 0.95, scale: 2.5, turn: 0.4 }),
    ...on(await kit.prop('sack'), { x: 0.62, z: 1.1, scale: 3, turn: 0.9 }),
    ...on(await kit.prop('resource_lumber'), { x: -1.08, z: 0.55, scale: 1.45, turn: 1.57 }),
  ]
}

export async function casa_b(kit: Kit): Promise<Soup> {
  return [
    ...base(3, 'casa-b'),
    ...on(await kit.building('home_B'), { z: -0.18, scale: 2.45 }),
    ...on(await kit.prop('crate_A_small'), { x: 1.05, z: 1, scale: 2.4, turn: 0.3 }),
    ...on(await kit.prop('barrel'), { x: -1.08, z: 0.98, scale: 2.4, turn: 1.4 }),
  ]
}

export async function molino(kit: Kit): Promise<Soup> {
  return [
    ...base(3, 'molino'),
    ...on(await kit.building('windmill', { without: 'fan' }), { scale: 2.45 }),
    ...own((s) => {
      hay(s, 1.02, 0, -0.85, 0.5)
      hay(s, 0.62, 0, -1.08, 0.1, 0.9)
    }),
  ]
}
/** Las aspas giran, así que van aparte: aquí, dónde está su eje. */
export async function aspas(kit: Kit): Promise<{ soup: Soup; hub: Vector3 }> {
  const hub = await kit.hub('windmill', 'fan')
  const soup = put(await kit.building('windmill', { only: 'fan' }), { x: -hub.x, y: -hub.y, z: -hub.z })
  return { soup: put(soup, { scale: 2.45 }), hub: hub.multiplyScalar(2.45).add(v(0, FLOOR, 0)) }
}

/** Cobertizo con el género delante, a la vista: desde arriba, un tejado grande lo taparía. */
export async function almacen(kit: Kit): Promise<Soup> {
  const lumber = await kit.prop('resource_lumber')
  const stone = await kit.prop('resource_stone')
  const [back, front] = [-1.08, -0.1]
  return [
    ...base(3, 'almacen'),
    ...own((s) => {
      for (const x of [-1.15, 0, 1.15]) {
        for (const z of [back, front]) {
          s.box(v(x, 0.62, z), v(0.17, 1.24, 0.17), WOOD)
          block(s, { x, y: 0, z, w: 0.3, h: 0.14, d: 0.3 }, STONE)
        }
      }
      for (const z of [back, front]) beam(s, v(-1.22, 1.2, z), v(1.22, 1.2, z), 0.085)
      for (const x of [-1.15, 1.15]) beam(s, v(x, 1.2, back), v(x, 1.2, front), 0.075)
      // Pared del fondo, de tablas.
      for (let k = 0; k < 9; k++) block(s, { x: -0.99 + k * 0.248, y: 0, z: back - 0.02, w: 0.235, h: 0.92 + ((k * 5) % 4) * 0.045, d: 0.06 }, k % 3 ? PLANK : WOOD)
      const roof = { x: 0, y: 1.24, z: (back + front) / 2, w: 2.36, h: 0.62, d: front - back }
      gable(s, roof, { over: 0.2, boards: 10, seed: 'almacen' })
      gableEnds(s, roof, PLANK)
      // Cajón con pepitas de oro.
      block(s, { x: 0.9, y: 0, z: 0.98, w: 0.72, h: 0.28, d: 0.5 }, WOOD, -0.12)
      const rng = createRng('pepitas')
      for (let k = 0; k < 12; k++) s.blob(v(0.66 + (k % 4) * 0.16 + rng.range(-0.03, 0.03), 0.31 + rng.range(0, 0.06), 0.85 + Math.floor(k / 4) * 0.13), v(0.11, 0.11, 0.1), 0, 0.2, rng, GOLD)
    }),
    // Troncos en dos pisos, sillares y el oro.
    ...[0, 0.34, 0.68].flatMap((x) => on(lumber, { x: -1.08 + x, z: 0.62, scale: 1.42, turn: 1.57 })),
    ...[0.17, 0.51].flatMap((x) => on(lumber, { x: -1.08 + x, y: 0.4, z: 0.62, scale: 1.42, turn: 1.57 })),
    ...on(stone, { x: 0.36, z: 0.36, scale: 1.55, turn: 0.1 }),
    ...on(stone, { x: 0.22, z: 0.98, scale: 1.3, turn: 1.5 }),
    ...on(await kit.prop('barrel'), { x: 1.05, z: 0.33, scale: 2.2 }),
  ]
}

export async function cuartel(kit: Kit): Promise<Soup> {
  return [...base(4, 'cuartel'), ...on(await kit.building('barracks'), { z: -0.12, scale: 2.36 })]
}

export async function galeria(kit: Kit): Promise<Soup> {
  return [...base(4, 'galeria'), ...on(await kit.building('archeryrange'), { x: -0.05, z: -0.1, scale: 2.08 })]
}

/** Cuadra con tres puertas y un corral delante. */
export async function establo(): Promise<Soup> {
  const wall = { x: 0, y: 0.16, z: -0.72, w: 3.3, h: 1.22, d: 1.75 }
  return [
    ...base(4, 'establo'),
    ...own((s) => {
      block(s, { ...wall, y: 0, w: wall.w + 0.14, h: 0.2, d: wall.d + 0.14 }, STONE)
      timberWalls(s, wall, { posts: 6, rail: 0.52 })
      const roof = { x: 0, y: 1.38, z: -0.72, w: 3.3, h: 1.05, d: 1.75 }
      gable(s, roof, { over: 0.24, boards: 14, seed: 'establo' })
      gableEnds(s, roof)
      for (const x of [-1.1, 0, 1.1]) {
        doorway(s, x, 0.16, 0.16, 0.66, 0.98, null)
        // Media puerta: por arriba asoma el caballo.
        if (x !== 0) block(s, { x, y: 0.16, z: 0.2, w: 0.64, h: 0.46, d: 0.05 }, PLANK)
      }
      fence(s, v(-1.72, 0, 0.35), v(-1.72, 0, 1.72), 3)
      fence(s, v(-1.72, 0, 1.72), v(0.42, 0, 1.72), 4)
      fence(s, v(1.72, 0, 0.35), v(1.72, 0, 1.72), 3)
      hay(s, 1.3, 0, 0.72, 0.2)
      hay(s, 1.34, 0, 1.08, 0.05)
      hay(s, 1.3, 0.3, 0.88, 0.35)
      // Abrevadero.
      block(s, { x: -0.62, y: 0, z: 1.42, w: 0.85, h: 0.24, d: 0.3 }, WOOD)
      block(s, { x: -0.62, y: 0.2, z: 1.42, w: 0.73, h: 0.05, d: 0.19 }, { color: STONE.color.clone().set('#4f8f9a'), mask: 0 })
    }),
    ...on(horse([0.42, 0.2, 0.1]), { x: -0.85, z: 0.72, scale: 0.6, turn: 1.25 }),
    ...on(horse([0.5, 0.36, 0.22]), { x: 1.1, y: 0.1, z: -0.36, scale: 0.6 }),
  ]
}

/** Fragua grande con una catapulta a medio montar. */
export async function taller(kit: Kit): Promise<Soup> {
  const lumber = await kit.prop('resource_lumber')
  return [
    ...base(4, 'taller'),
    ...on(await kit.building('blacksmith'), { x: -0.42, z: -0.66, scale: 2.1 }),
    ...own((s) => {
      // Bastidor de la catapulta.
      for (const x of [0.62, 1.42]) {
        beam(s, v(x, 0.34, -0.1), v(x, 0.34, 1.5), 0.075)
        beam(s, v(x, 0.34, 0.95), v(x, 1.05, 0.62), 0.06)
        beam(s, v(x, 0.34, 0.25), v(x, 1.05, 0.62), 0.06)
      }
      for (const z of [0, 1.4]) beam(s, v(0.55, 0.34, z), v(1.49, 0.34, z), 0.07)
      beam(s, v(0.55, 1.05, 0.62), v(1.49, 1.05, 0.62), 0.07, DARK_WOOD)
      beam(s, v(1.02, 0.4, 1.3), v(1.02, 1.5, 0.2), 0.055, PLANK)
      s.blob(v(1.02, 1.52, 0.16), v(0.17, 0.1, 0.17), 1, 0.05, createRng('cuenco'), DARK_WOOD)
      wheel(s, v(1.58, 0.34, 0.1), 0.34, 0.09)
      wheel(s, v(1.58, 0.34, 1.3), 0.34, 0.09)
      wheel(s, v(0.5, 0.34, 0.1), 0.34, 0.09)
      wheel(s, v(0.02, 0.3, 1.62), 0.32, 0.08, 1.35)
      for (const [x, y, z] of [[-0.42, 0.13, 1.5], [-0.68, 0.13, 1.42], [-0.55, 0.13, 1.7], [-0.55, 0.34, 1.54]] as const) s.blob(v(x, y, z), v(0.145, 0.14, 0.145), 1, 0.08, createRng(`bola-${x}`), DARK_STONE)
    }),
    ...on(lumber, { x: -1.3, z: 1.3, scale: 1.75, turn: 1.45 }),
  ]
}

/** Dónde arden los braseros de cada edificio, a la altura de la llama. */
export const FIRES: Record<string, [number, number, number][]> = { centro: [[-0.22, 0.55, 1.3], [1.32, 0.55, 1.16]], torre: [[0.7, 0.5, 0.72]] }

/** Pie de hierro para un fuego. */
function brazier(s: Shape, x: number, y: number, z: number): void {
  for (let k = 0; k < 3; k++) {
    const a = k * 2.094 + 0.5
    s.tube(v(x + Math.cos(a) * 0.17, 0, z + Math.sin(a) * 0.17), v(x + Math.cos(a) * 0.08, y - 0.1, z + Math.sin(a) * 0.08), 0.026, 0.026, 4, IRON)
  }
  s.tube(v(x, y - 0.16, z), v(x, y, z), 0.07, 0.19, 7, IRON)
}

/** Torre de vigía, con galería de madera y flechas de repuesto al pie. */
export async function torre(kit: Kit): Promise<Soup> {
  return [
    ...base(2, 'torre'),
    ...on(await kit.building('tower_B'), { z: -0.06, scale: 1.62 }),
    ...own((s) => FIRES.torre!.forEach(([x, y, z]) => brazier(s, x, y, z))),
    ...on(await kit.prop('bucket_arrows'), { x: -0.68, z: 0.72, scale: 2.3, turn: 0.4 }),
  ]
}

/** Gran casa de piedra y madera, con su torre, un pozo y un puesto de mercado. */
export async function centro(kit: Kit): Promise<Soup> {
  const hall = { x: 0.55, y: 0.5, z: -0.75, w: 3.1, h: 1.35, d: 2.1 }
  const roof = { ...hall, y: hall.y + hall.h, h: 1.35 }
  return [
    ...base(5, 'centro'),
    ...on(await kit.building('tower_A'), { x: -1.45, z: -0.85, scale: 2.05 }),
    ...own((s) => {
      block(s, { ...hall, y: 0, w: hall.w + 0.2, h: 0.55, d: hall.d + 0.2 }, STONE, 0, 0.98)
      timberWalls(s, hall, { posts: 5, rail: 0.5 })
      gable(s, roof, { over: 0.26, boards: 13, seed: 'centro' })
      gableEnds(s, roof)
      const front = hall.z + hall.d / 2
      // Entrada con porche y escalinata.
      doorway(s, 0.55, 0.5, front + 0.02, 0.72, 1.02)
      for (let k = 0; k < 4; k++) block(s, { x: 0.55, y: 0, z: front + 0.24 + (3 - k) * 0.17, w: 1.25 - k * 0.04, h: 0.125 * (k + 1), d: 0.18 }, k % 2 ? DARK_STONE : STONE)
      for (const x of [-0.08, 1.18]) beam(s, v(x, 0.1, front + 0.62), v(x, 1.72, front + 0.62), 0.07)
      awning(s, { x0: -0.28, x1: 1.38, near: front + 0.86, far: front - 0.05, low: 1.62, high: 2 })
      beam(s, v(-0.3, 1.65, front + 0.86), v(1.4, 1.65, front + 0.86), 0.05)
      for (const x of [-0.62, 1.72]) {
        block(s, { x, y: 0.95, z: front + 0.01, w: 0.34, h: 0.46, d: 0.05 }, SHADE)
        block(s, { x, y: 0.9, z: front + 0.03, w: 0.46, h: 0.07, d: 0.1 }, WOOD)
      }
      pennant(s, -0.24, 1.62, front + 0.05, 0.3, 0.72)
      pennant(s, 1.34, 1.62, front + 0.05, 0.3, 0.72)
      for (const [x, y, z] of FIRES.centro!) brazier(s, x, y, z)
      // Chimenea.
      block(s, { x: 1.5, y: 2.3, z: -1.1, w: 0.36, h: 1.15, d: 0.36 }, STONE)
      block(s, { x: 1.5, y: 3.4, z: -1.1, w: 0.48, h: 0.12, d: 0.48 }, DARK_STONE)
    }),
    ...on(await kit.building('well'), { x: -1.5, z: 1.45, scale: 2.15, turn: 0.5 }),
    ...on(await kit.prop('crate_long_A'), { x: 1.72, z: 1.55, scale: 2.4, turn: 0.2 }),
    ...on(await kit.prop('crate_long_C'), { x: 1.05, z: 1.85, scale: 2.4, turn: -0.12 }),
    ...on(await kit.prop('barrel'), { x: 2.05, z: 0.95, scale: 2.5 }),
    ...on(await kit.prop('wheelbarrow'), { x: -0.45, z: 1.9, scale: 2.2, turn: 2.3 }),
  ]
}
