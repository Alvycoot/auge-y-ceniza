import { describe, expect, it } from 'vitest'
import { MISSION_IDS, MISSIONS } from '../../src/sim/missions/mission.ts'
import type { Simulation } from '../../src/sim/simulation.ts'
import { CIVIL } from '../../src/sim/units.ts'
import { walkDistance } from '../../src/sim/grid.ts'
import { run } from '../simulacion/ayudas.ts'
import { compare } from '../simulacion/comparar.ts'
import { begin, create } from './ayudas.ts'

const troops = (sim: Simulation) => sim.units.all.filter((id) => sim.units.data.Unit.player[id] === 0 && !CIVIL[sim.units.data.Unit.type[id]!])

/** Manda a toda la tropa hacia lo primero que pide la misión. */
function charge(sim: Simulation): void {
  const { objetivos } = sim.script!.mission
  const mark = objetivos.map(({ marca }) => marca && sim.script!.placeOf(marca)).findLast((place) => place)
  if (mark) sim.order({ kind: 'assault', player: 0, units: troops(sim), x: mark.x, y: mark.y })
}

describe('misiones a medias', () => {
  it.each(MISSION_IDS)('%s se guarda y sigue igual que si no se hubiera parado', { timeout: 60_000 }, (id) => {
    const original = begin(id, 'normal')
    charge(original)
    let seen = 0
    for (const seconds of [35, 170, 100]) {
      run(original, seconds)
      const saved = original.save()
      const before = structuredClone(saved)
      const copy = create(id, 'normal')
      copy.load(saved)
      expect(compare(original, copy), 'recién cargada').toEqual([])
      for (let second = 0; second < 25; second++) {
        run(original, 1)
        run(copy, 1)
        expect(copy.hash()).toBe(original.hash())
      }
      expect(compare(original, copy), 'poco después').toEqual([])
      expect(saved).toEqual(before)
      seen = Math.max(seen, saved.script!.past.length)
      charge(original)
    }
    // Solo vale si para entonces había pasado algo.
    if (id !== 'lumbre') expect(seen).toBeGreaterThan(0)
  })

  it('las mismas órdenes dan siempre la misma misión', () => {
    const [one, other] = [begin('vado', 'dificil'), begin('vado', 'dificil')]
    for (const sim of [one, other]) {
      charge(sim)
      run(sim, 200)
    }
    expect(other.hash()).toBe(one.hash())
    expect(other.script!.log).toEqual(one.script!.log)
  })

  it('en la última misión, talar la hilera de árboles abre el paso del norte', { timeout: 60_000 }, () => {
    const sim = begin('ceniza', 'normal')
    const { size } = sim.map
    const cell = ([x, y]: readonly number[]) => y! * size + x!
    const start = cell([24, 68])
    const goal = cell([54, 37])
    const far = () => walkDistance(sim.grid.blocked, size, [start])[goal]! / 5
    expect(far()).toBeGreaterThan(105)
    const { nodes } = sim.economy
    const [hx, hy] = MISSIONS.ceniza.sitios['hilera']!
    const tree = Array.from({ length: nodes.count }, (_, k) => k).filter((k) => Math.hypot(nodes.x[k]! - hx!, nodes.y[k]! - hy!) < 3)
    expect(tree.length).toBeGreaterThan(0)
    const villagers = sim.units.all.filter((id) => sim.units.data.Unit.player[id] === 0 && sim.units.data.Unit.type[id] === 0)
    sim.found('almacen', 0, 44, 39)
    sim.order({ kind: 'gather', player: 0, units: villagers, node: tree[0]! })
    run(sim, 230)
    expect(far()).toBeLessThan(75)
  })
})
