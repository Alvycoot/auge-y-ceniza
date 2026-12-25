import { describe, expect, it } from 'vitest'
import { buildingsIn, hitBuilding, hitNode, nearest, unitAt, unitsIn, type Shown } from '../../src/app/picking.ts'
import type { Building } from '../../src/sim/economy/buildings.ts'
import type { Nodes } from '../../src/sim/economy/nodes.ts'
import { BUILDINGS } from '../../src/sim/economy/rules.ts'
import { UNIT_TYPES, Units, type UnitType } from '../../src/sim/units.ts'

/** Cámara de prueba: 20 píxeles por casilla, mirando desde el sur e inclinada 45 grados. */
const TILE = 20
const TILT = Math.SQRT1_2
const project = (x: number, y: number, z: number, out: { x: number; y: number; depth: number }) => {
  out.x = x * TILE
  out.y = (z - y) * TILT * TILE
  out.depth = 100 - (z + y) * TILT
  return true
}

function field(...list: [type: UnitType, x: number, z: number, player?: number][]): { units: Units; shown: Shown; ids: number[] } {
  const units = new Units()
  const ids = list.map(([type, x, z, player = 0]) => units.add(type, player, x, z))
  const { Position } = units.data
  return { units, ids, shown: { x: Position.x, y: new Float32Array(Position.x.length), z: Position.y } }
}
/** Píxel en el que se ve un punto a cierta altura. */
const pixel = (x: number, y: number, z: number): [number, number] => [x * TILE, (z - y) * TILT * TILE]

describe('puntería: recursos y edificios', () => {
  /** Árbol en (10, 10), mata en (12, 10) y oro en (10, 11). */
  const SIZE = 40
  const cells = [10 * SIZE + 10, 10 * SIZE + 12, 11 * SIZE + 10]
  const nodes = { kind: [1, 0, 2], find: (cell: number) => cells.indexOf(cell) } as unknown as Nodes
  /** Lo que haya en el píxel donde se ve un punto, suponiendo el suelo llano. */
  const at = (x: number, y: number, z: number) => {
    const [px, py] = pixel(x, y, z)
    return hitNode(nodes, SIZE, () => 0, project, px, py, { x, z: z - y })?.id ?? null
  }

  it('acierta en el tronco y en la copa de un árbol', () => {
    expect(at(10.5, 0.1, 10.5)).toBe(0)
    expect(at(10.5, 1.9, 10.5)).toBe(0)
    expect(at(10.5, 3, 10.5)).toBeNull()
  })

  it('distingue una mata del árbol de al lado y de una mina que está delante', () => {
    expect(at(12.5, 0.4, 10.5)).toBe(1)
    expect(at(10.5, 0.2, 11.5)).toBe(2)
    expect(at(11.55, 0.1, 10.5)).toBeNull()
  })

  const house = { id: 7, type: 'casa', x: 20, y: 20, side: 3, done: true } as Building
  const field = { id: 8, type: 'cultivo', x: 26, y: 20, side: 3, done: true } as Building
  const hit = (x: number, y: number, z: number, list = [house, field]) => hitBuilding(list, { floorOf: () => 0, tallOf: () => BUILDINGS.casa.alto }, project, ...pixel(x, y, z))?.id ?? null

  it('acierta en el tejado y en las paredes de un edificio', () => {
    expect(hit(21.5, 2.3, 21.5)).toBe(7)
    expect(hit(21.5, 1, 23)).toBe(7)
    expect(hit(19.5, 0, 21.5)).toBeNull()
    expect(hit(21.5, 0, 23.6)).toBeNull()
  })

  it('un cultivo y una obra son bajos: no tapan lo que hay detrás', () => {
    expect(hit(27.5, 0.1, 21.5)).toBe(8)
    expect(hit(27.5, 2.3, 20)).toBeNull()
    const site = { ...house, done: false } as Building
    expect(hit(21.5, 2.3, 20, [site])).toBeNull()
  })

  it('dice qué edificios se ven en la pantalla, también los que solo asoman', () => {
    const seen = (left: number, right: number) => buildingsIn([house, field], { floorOf: () => 0, tallOf: () => BUILDINGS.casa.alto }, project, { left: left * TILE, right: right * TILE, top: 0, bottom: 1e4 })
    expect(seen(0, 40)).toEqual([7, 8])
    expect(seen(0, 24)).toEqual([7])
    expect(seen(22, 24), 'le falta media casa').toEqual([7])
    expect(seen(22.8, 24), 'solo se ve una esquina').toEqual([])
    expect(buildingsIn([house], { floorOf: () => 0, tallOf: () => 1 }, () => false, { left: -1e4, right: 1e4, top: -1e4, bottom: 1e4 }), 'detrás de la cámara').toEqual([])
  })

  it('si dos cosas se tapan, gana la de delante', () => {
    const behind = { id: 1, gap: 0, depth: 50 }
    const ahead = { id: 2, gap: 0, depth: 40 }
    expect(nearest(behind, ahead)).toBe(ahead)
    expect(nearest(ahead, behind)).toBe(ahead)
    expect(nearest(null, behind)).toBe(behind)
    expect(nearest({ id: 3, gap: 4, depth: 10 }, behind), 'acertar de lleno cuenta más').toBe(behind)
  })
})

describe('puntería', () => {
  it('acierta en los pies, en el pecho y en la cabeza', () => {
    const { units, shown, ids } = field(['soldado', 10, 10])
    for (const height of [0.05, 0.5, 1]) expect(unitAt(units, shown, project, ...pixel(10, height, 10))).toBe(ids[0])
  })

  it('un clic lejos no elige a nadie', () => {
    const { units, shown } = field(['soldado', 10, 10])
    expect(unitAt(units, shown, project, ...pixel(12, 0, 10))).toBeNull()
    expect(unitAt(units, shown, project, ...pixel(10, 0, 12))).toBeNull()
  })

  it('el jinete es más alto que el soldado', () => {
    const { units, shown, ids } = field(['jinete', 10, 10], ['soldado', 20, 10])
    const above = 1.45
    expect(unitAt(units, shown, project, ...pixel(10, above, 10))).toBe(ids[0])
    expect(unitAt(units, shown, project, ...pixel(20, above + 0.2, 10))).toBeNull()
  })

  it('si dos se tapan, elige a la que está delante', () => {
    const { units, shown, ids } = field(['soldado', 10, 10], ['soldado', 10, 10.5])
    expect(unitAt(units, shown, project, ...pixel(10, 0.5, 10.5))).toBe(ids[1])
  })

  it('se puede pedir que solo cuenten las propias', () => {
    const { units, shown, ids } = field(['soldado', 10, 10, 1], ['soldado', 10.2, 10, 0])
    const mine = (id: number) => units.data.Unit.player[id] === 0
    expect(unitAt(units, shown, project, ...pixel(10, 0.5, 10), mine)).toBe(ids[1])
    expect(unitAt(units, shown, project, ...pixel(9.7, 0.5, 10))).toBe(ids[0])
  })

  it('ignora lo que queda detrás de la cámara', () => {
    const { units, shown } = field(['soldado', 10, 10])
    expect(unitAt(units, shown, () => false, 200, 100)).toBeNull()
    expect(unitsIn(units, shown, () => false, { left: -1e4, right: 1e4, top: -1e4, bottom: 1e4 })).toEqual([])
  })

  it('el recuadro elige a quien toca, aunque asome la cabeza', () => {
    const { units, shown, ids } = field(...Array.from({ length: 5 }, (_, k): [UnitType, number, number] => [UNIT_TYPES[k % 4]!, 5 + k * 2, 10]))
    const [left, top] = pixel(6, 1.2, 10)
    const [right, bottom] = pixel(10, 0, 10.2)
    expect(unitsIn(units, shown, project, { left, right, top, bottom })).toEqual(ids.slice(1, 3))
  })
})
