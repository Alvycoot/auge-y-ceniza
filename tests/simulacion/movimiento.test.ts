import { describe, expect, it } from 'vitest'
import { generateMap } from '../../src/sim/map/generate.ts'
import { normalizeSettings } from '../../src/sim/map/settings.ts'
import { anyInsideWall, flatMap, position, run, simulate, squad, walking, worstOverlap } from './ayudas.ts'

const EAST = { x: 1, y: 0 }

describe('movimiento', () => {
  it('una unidad va recta a su sitio, sin pasar de su velocidad, y se para', () => {
    const sim = simulate(flatMap(40))
    const [id] = sim.spawn(0, ['soldado'], 5.5, 20.5, EAST)
    sim.order({ kind: 'move', player: 0, units: [id!], x: 27.5, y: 24.5 })
    let before = position(sim, id!)
    run(sim, 14, () => {
      const now = position(sim, id!)
      expect(Math.hypot(now.x - before.x, now.y - before.y)).toBeLessThan(2.2 / 20 + 1e-4)
      before = now
    })
    expect(sim.units.isMoving(id!)).toBe(false)
    expect(Math.hypot(before.x - 27.5, before.y - 24.5)).toBeLessThan(0.15)
  })

  it('una formación llega entera y nadie se pisa', () => {
    const sim = simulate(flatMap(64))
    const units = sim.spawn(0, squad(120, 'soldado', 'arquero', 'jinete', 'aldeano'), 12, 30, EAST)
    sim.order({ kind: 'move', player: 0, units, x: 48, y: 34 })
    run(sim, 26)
    expect(walking(sim)).toBe(0)
    expect(worstOverlap(sim)).toBeLessThan(0.03)
    const xs = units.map((id) => position(sim, id).x)
    expect(xs.reduce((a, b) => a + b) / xs.length).toBeCloseTo(48, 0)
  })

  it('200 unidades cruzan un paso de tres casillas sin atravesar el muro', () => {
    const sim = simulate(flatMap(64, [[30, 0, 32, 29], [30, 33, 32, 63]]))
    const units = sim.spawn(0, squad(200, 'soldado', 'arquero'), 14, 20, EAST)
    sim.order({ kind: 'move', player: 0, units, x: 50, y: 40 })
    let inside = false
    run(sim, 45, () => (inside ||= anyInsideWall(sim)))
    expect(inside).toBe(false)
    expect(walking(sim)).toBe(0)
    expect(units.filter((id) => position(sim, id).x < 33)).toEqual([])
    expect(worstOverlap(sim)).toBeLessThan(0.03)
  })

  it('dos ejércitos que se cruzan de frente se apartan y siguen', () => {
    const sim = simulate(flatMap(64))
    const a = sim.spawn(0, squad(60, 'soldado'), 14, 30, EAST)
    const b = sim.spawn(1, squad(60, 'soldado'), 48, 30, { x: -1, y: 0 })
    sim.order({ kind: 'move', player: 0, units: a, x: 48, y: 30 })
    sim.order({ kind: 'move', player: 1, units: b, x: 14, y: 30 })
    run(sim, 24)
    expect(walking(sim)).toBe(0)
    for (const id of a) expect(position(sim, id).x).toBeGreaterThan(40)
    for (const id of b) expect(position(sim, id).x).toBeLessThan(22)
  })

  it('quien está quieto deja pasar y vuelve a su sitio', () => {
    const sim = simulate(flatMap(40))
    const guards = sim.spawn(0, squad(9, 'soldado'), 20.5, 20.5)
    const places = guards.map((id) => position(sim, id))
    const [rider] = sim.spawn(0, ['jinete'], 8.5, 20.5, EAST)
    sim.order({ kind: 'move', player: 0, units: [rider!], x: 32.5, y: 20.5 })
    run(sim, 16)
    expect(position(sim, rider!).x).toBeGreaterThan(32)
    guards.forEach((id, i) => {
      const { x, y } = position(sim, id)
      expect(Math.hypot(x - places[i]!.x, y - places[i]!.y)).toBeLessThan(0.3)
    })
  })

  it('si el sitio no se puede pisar, va a lo más cercano', () => {
    const sim = simulate(flatMap(40, [[20, 5, 30, 35]]))
    const units = sim.spawn(0, squad(6, 'soldado'), 8, 20, EAST)
    sim.order({ kind: 'move', player: 0, units, x: 24.5, y: 20.5 })
    run(sim, 14)
    expect(walking(sim)).toBe(0)
    for (const id of units) expect(position(sim, id).x).toBeGreaterThan(15)
    expect(anyInsideWall(sim)).toBe(false)
  })

  it('una orden fuera del mapa no rompe nada', () => {
    const sim = simulate(flatMap(40))
    const units = sim.spawn(0, squad(6, 'soldado'), 8, 20, EAST)
    sim.order({ kind: 'move', player: 0, units, x: 500, y: -80 })
    run(sim, 30)
    expect(walking(sim)).toBe(0)
    for (const id of units) {
      const { x, y } = position(sim, id)
      expect(x).toBeGreaterThan(34)
      expect(y).toBeLessThan(6)
    }
  })

  for (const tipo of ['llanura', 'bosque', 'desierto', 'paso'] as const) {
    it(`un ejército cruza el mapa de base a base: ${tipo}`, () => {
      const map = generateMap(normalizeSettings({ semilla: 'marcha', tipo, tamano: 'pequeno', jugadores: 2, agua: 60, bosques: 70 }))
      const sim = simulate(map)
      const [from, to] = map.bases
      const units = sim.spawn(0, squad(80, 'soldado', 'arquero', 'jinete'), from!.x + 0.5, from!.y + 5)
      sim.order({ kind: 'move', player: 0, units, x: to!.x + 0.5, y: to!.y + 5 })
      let inside = false
      run(sim, 100, () => (inside ||= anyInsideWall(sim)))
      expect(inside).toBe(false)
      expect(walking(sim)).toBe(0)
      expect(worstOverlap(sim)).toBeLessThan(0.05)
      const near = units.filter((id) => {
        const { x, y } = position(sim, id)
        return Math.hypot(x - to!.x, y - to!.y - 5) < 14
      })
      expect(near.length).toBe(units.length)
    })
  }
})
