import { describe, expect, it } from 'vitest'
import { Showcase, townOf } from '../../src/app/showcase.ts'
import type { Side } from '../../src/app/sides.ts'
import { CIV_IDS, traitsOf } from '../../src/sim/civs.ts'
import { generateMap } from '../../src/sim/map/generate.ts'
import { normalizeSettings } from '../../src/sim/map/settings.ts'
import { MAP_TYPES } from '../../src/sim/map/types.ts'
import { Task, UNIT_TYPES } from '../../src/sim/units.ts'

const SIDES = CIV_IDS.map((civ): Side => ({ civ, primary: '#c9302c', secondary: '#edbd2e' }))

describe('pueblo de muestra', () => {
  it.each(MAP_TYPES)('en %s, cada bando enseña sus edificios y toda su tropa, y sus aldeanos trabajan', (tipo) => {
    const map = generateMap(normalizeSettings({ semilla: 'muestra', tipo, tamano: 'pequeno', jugadores: 3 }))
    const showcase = new Showcase(map, SIDES)
    const { units, simulation } = showcase
    const { Unit, Job } = units.data
    const before = units.all.length
    for (let k = 0; k < 8 * 60; k++) showcase.advance(1 / 60)
    // Nadie manda y nadie pelea: están todos los que estaban.
    expect(units.all.length).toBe(before)
    for (const [player, { civ }] of SIDES.entries()) {
      const mine = units.all.filter((id) => Unit.player[id] === player)
      const { trains } = traitsOf(civ)
      const kinds = new Set(mine.map((id) => UNIT_TYPES[Unit.type[id]!]))
      for (const kind of [...trains.centro, ...trains.cuartel, ...trains.galeria, ...trains.establo]) expect([...kinds], civ).toContain(UNIT_TYPES[kind])
      const busy = mine.filter((id) => Job.task[id] === Task.Gather || Job.task[id] === Task.Deliver)
      expect(busy.length, civ).toBeGreaterThanOrEqual(5)
      const town = [...simulation.economy.buildings.all].filter((building) => building.player === player)
      expect(town.every(({ done }) => done)).toBe(true)
      expect(new Set(town.map(({ type }) => type)).size, civ).toBeGreaterThanOrEqual(8)
      const { x, y } = townOf(showcase, player)!
      const base = map.bases[player]!
      expect(Math.hypot(x - base.x, y - base.y)).toBeLessThan(2)
    }
  })
})
