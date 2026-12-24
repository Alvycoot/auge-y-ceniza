import { describe, expect, it } from 'vitest'
import { unitAt, unitsIn, type Shown } from '../../src/app/picking.ts'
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
