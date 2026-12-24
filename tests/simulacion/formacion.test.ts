import { describe, expect, it } from 'vitest'
import { arrange, fits, type Member, type Spot } from '../../src/sim/formation.ts'
import { UNIT_STATS, UNIT_TYPES, type UnitType } from '../../src/sim/units.ts'
import { draw } from './ayudas.ts'

const EAST = { x: 1, y: 0 }
const OPEN = draw(...Array.from({ length: 40 }, () => '.'.repeat(40)))

/** Un grupo en columna al oeste del mapa. */
const group = (...types: UnitType[]): Member[] => types.map((type, i) => ({ id: i + 1, type: UNIT_TYPES.indexOf(type), x: 2, y: 4 + i * 0.7 }))

const nearest = (spots: Spot[], members: Member[]) => {
  let gap = Infinity
  const radius = new Map(members.map((m) => [m.id, UNIT_STATS[m.type]!.radio]))
  for (const a of spots) for (const b of spots) if (a.id < b.id) gap = Math.min(gap, Math.hypot(a.x - b.x, a.y - b.y) - radius.get(a.id)! - radius.get(b.id)!)
  return gap
}

describe('formaciones', () => {
  it('pone delante a la infantería y detrás a los aldeanos, sin que nadie se toque', () => {
    const members = group(...Array.from({ length: 40 }, (_, i) => UNIT_TYPES[i % 4]!))
    const spots = arrange(OPEN, 20 * 40 + 20, { x: 20.5, y: 20.5 }, EAST, members)
    expect(new Set(spots.map((s) => s.id)).size).toBe(40)
    expect(nearest(spots, members)).toBeGreaterThan(0.1)
    const front = (type: UnitType) => {
      const xs = spots.filter((s) => UNIT_TYPES[members[s.id - 1]!.type] === type).map((s) => s.x)
      return { min: Math.min(...xs), max: Math.max(...xs) }
    }
    expect(front('soldado').min).toBeGreaterThan(front('jinete').max)
    expect(front('jinete').min).toBeGreaterThan(front('arquero').max)
    expect(front('arquero').min).toBeGreaterThan(front('aldeano').max)
  })

  it('coloca a una sola unidad justo donde se ha pedido', () => {
    expect(arrange(OPEN, 20 * 40 + 20, { x: 20.3, y: 20.8 }, EAST, group('soldado'))).toEqual([{ id: 1, x: 20.3, y: 20.8 }])
  })

  it('reparte los sitios sin cruzar a las unidades', () => {
    const members = group(...Array.from({ length: 12 }, () => 'soldado' as const))
    const spots = arrange(OPEN, 20 * 40 + 20, { x: 20.5, y: 20.5 }, EAST, members)
    for (const x of new Set(spots.map((s) => s.x))) {
      const order = spots.filter((s) => s.x === x).sort((a, b) => a.y - b.y).map((s) => s.id)
      expect(order).toEqual(order.toSorted((a, b) => a - b))
    }
  })

  it('evita árboles, muros y sitios al otro lado de un muro', () => {
    const rows = Array.from({ length: 40 }, (_, y) => Array.from({ length: 40 }, (_, x) => ((x === 23 && y > 2) || (x % 3 === 0 && y % 4 === 0) ? '#' : '.')).join(''))
    const grid = draw(...rows)
    const members = group(...Array.from({ length: 60 }, (_, i) => UNIT_TYPES[i % 4]!))
    const spots = arrange(grid, 21 * 40 + 20, { x: 20.5, y: 21.5 }, EAST, members)
    expect(spots).toHaveLength(60)
    for (const { id, x, y } of spots) {
      expect(fits(grid, x, y, UNIT_STATS[members[id - 1]!.type]!.radio)).toBe(true)
      expect(x).toBeLessThan(23)
    }
    expect(nearest(spots, members)).toBeGreaterThan(0)
  })

  it('si falta sitio detrás, los aldeanos se quedan a los lados y no delante de los soldados', () => {
    // Un bosque ocupa justo la parte de atrás.
    const rows = Array.from({ length: 40 }, (_, y) => Array.from({ length: 40 }, (_, x) => (x >= 12 && x <= 19 && y >= 16 && y <= 25 ? '#' : '.')).join(''))
    const members = group(...Array.from({ length: 40 }, (_, i) => UNIT_TYPES[i % 4]!))
    const spots = arrange(draw(...rows), 20 * 40 + 21, { x: 21.5, y: 20.5 }, EAST, members)
    const depths = (type: UnitType) => spots.filter((s) => UNIT_TYPES[members[s.id - 1]!.type] === type).map((s) => s.x)
    const soldiers = depths('soldado')
    const middle = soldiers.reduce((a, b) => a + b, 0) / soldiers.length
    expect(Math.max(...depths('aldeano'))).toBeLessThan(middle)
  })

  it('un grupo grande no se planta en un pasillo; uno pequeño, o al que mandan justo ahí, sí', () => {
    // Pared en x = 24 con un pasillo de dos casillas que da al otro lado.
    const corridor = (x: number, y: number) => x >= 24 && x <= 34 && (y === 20 || y === 21)
    const grid = draw(...Array.from({ length: 40 }, (_, y) => Array.from({ length: 40 }, (_, x) => (x >= 24 && x <= 34 && !corridor(x, y) ? '#' : '.')).join('')))
    const inside = (amount: number, x: number) =>
      arrange(grid, 20 * 40 + x, { x: x + 0.5, y: 20.5 }, EAST, group(...Array.from({ length: amount }, () => 'soldado' as const))).filter((s) => corridor(Math.floor(s.x), Math.floor(s.y))).length
    expect(inside(80, 22)).toBe(0)
    expect(inside(8, 23)).toBeGreaterThan(0)
    expect(inside(80, 28)).toBeGreaterThan(0)
  })

  it('no da un sitio que ya ocupa otra unidad', () => {
    const taken = (x: number, y: number) => Math.hypot(x - 20.5, y - 20.5) < 3
    for (const { x, y } of arrange(OPEN, 20 * 40 + 20, { x: 20.5, y: 20.5 }, EAST, group('soldado', 'soldado', 'arquero'), taken)) expect(taken(x, y)).toBe(false)
  })
})
