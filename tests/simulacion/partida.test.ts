import { describe, expect, it } from 'vitest'
import { generateMap } from '../../src/sim/map/generate.ts'
import { normalizeSettings } from '../../src/sim/map/settings.ts'
import { InstantPaths, type PathSource } from '../../src/sim/paths/service.ts'
import type { WalkGrid } from '../../src/sim/paths/walk-grid.ts'
import { Simulation } from '../../src/sim/simulation.ts'
import { Units } from '../../src/sim/units.ts'
import { flatMap, position, run, simulate, SlowPaths, squad } from './ayudas.ts'

describe('partida', () => {
  it('con las mismas órdenes acaba igual, aunque las rutas tarden más o menos', () => {
    const map = generateMap(normalizeSettings({ semilla: 'eco', tipo: 'bosque', tamano: 'pequeno', jugadores: 2 }))
    const play = (paths: (grid: WalkGrid) => PathSource) => {
      const sim = new Simulation(map, paths)
      const [a, b] = map.bases
      const mine = sim.spawn(0, squad(40, 'soldado', 'arquero', 'jinete'), a!.x + 0.5, a!.y + 5)
      const theirs = sim.spawn(1, squad(30, 'soldado', 'aldeano'), b!.x + 0.5, b!.y + 5)
      const hashes: string[] = []
      for (let tick = 0; tick < 900; tick++) {
        if (tick === 3) sim.order({ kind: 'move', player: 0, units: mine, x: b!.x, y: b!.y + 6 })
        if (tick === 40) sim.order({ kind: 'move', player: 1, units: theirs, x: a!.x, y: a!.y + 6 })
        if (tick === 300) sim.order({ kind: 'move', player: 0, units: mine.slice(0, 3), x: a!.x, y: a!.y + 8 })
        if (tick === 500) sim.order({ kind: 'stop', player: 1, units: theirs.slice(0, 10) })
        for (let tries = 0; !sim.ready; tries++) if (tries > 50) throw new Error('Una ruta no llega nunca')
        sim.step()
        if (tick % 100 === 99) hashes.push(sim.hash())
      }
      return hashes
    }
    const instant = play((grid) => new InstantPaths(grid))
    expect(new Set(instant).size).toBe(instant.length)
    expect(play((grid) => new InstantPaths(grid))).toEqual(instant)
    expect(play((grid) => new SlowPaths(grid))).toEqual(instant)
  })

  it('solo obedecen las unidades de quien da la orden', () => {
    const sim = simulate(flatMap(40))
    const [mine] = sim.spawn(0, ['soldado'], 10.5, 10.5)
    const [other] = sim.spawn(1, ['soldado'], 10.5, 20.5)
    sim.order({ kind: 'move', player: 0, units: [mine!, other!, 999], x: 30.5, y: 15.5 })
    run(sim, 2)
    expect(position(sim, mine!).x).toBeGreaterThan(12)
    expect(position(sim, other!)).toEqual({ x: 10.5, y: 20.5 })
  })

  it('la orden de parar las deja donde están', () => {
    const sim = simulate(flatMap(40))
    const units = sim.spawn(0, squad(5, 'soldado'), 10, 20)
    sim.order({ kind: 'move', player: 0, units, x: 30, y: 20 })
    run(sim, 3)
    sim.order({ kind: 'stop', player: 0, units })
    run(sim, 1)
    const places = units.map((id) => position(sim, id))
    run(sim, 3)
    expect(units.map((id) => position(sim, id))).toEqual(places)
    expect(places[0]!.x).toBeLessThan(18)
  })

  it('retirar unidades en marcha no deja rutas olvidadas', () => {
    const sim = simulate(flatMap(40, [[20, 0, 20, 30]]))
    const units = sim.spawn(0, squad(30, 'soldado'), 8, 12)
    sim.order({ kind: 'move', player: 0, units, x: 32, y: 12 })
    run(sim, 2)
    expect(sim.openRoutes).toBeGreaterThan(0)
    for (const id of units) sim.remove(id)
    run(sim, 1)
    expect(sim.openRoutes).toBe(0)
    expect(sim.units.all).toEqual([])
  })
})

describe('unidades', () => {
  it('salen siempre en orden, también después de altas y bajas', () => {
    const units = new Units()
    const ids = Array.from({ length: 6 }, (_, i) => units.add('soldado', 0, i, 0))
    units.remove(ids[1]!)
    units.remove(ids[4]!)
    units.add('arquero', 1, 9, 9)
    expect(units.all).toHaveLength(5)
    expect(units.all).toEqual(units.all.toSorted((a, b) => a - b))
  })

  it('dos partidas a la vez no se mezclan', () => {
    const a = new Units()
    const b = new Units()
    const id = a.add('soldado', 0, 3, 4)
    expect(b.add('jinete', 1, 7, 8)).toBe(id)
    expect(a.data.Position.x[id]).toBe(3)
    expect(b.data.Position.x[id]).toBe(7)
  })
})
