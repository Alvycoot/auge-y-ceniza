import { describe, expect, it } from 'vitest'
import { DIFFICULTIES } from '../../src/sim/ai/levels.ts'
import { plotsAround } from '../../src/sim/ai/plots.ts'
import { BUILDINGS, START, VILLAGER } from '../../src/sim/economy/rules.ts'
import type { WalkGrid } from '../../src/sim/paths/walk-grid.ts'
import { TICKS, type Simulation } from '../../src/sim/simulation.ts'
import { CIVIL, Task } from '../../src/sim/units.ts'
import { position, run, SlowPaths } from './ayudas.ts'
import { start } from './partida-real.ts'

const peopleOf = (sim: Simulation, player: number) => sim.units.all.filter((id) => sim.units.data.Unit.player[id] === player)
const villagersOf = (sim: Simulation, player: number) => peopleOf(sim, player).filter((id) => sim.units.data.Unit.type[id] === VILLAGER)
const troopsOf = (sim: Simulation, player: number) => peopleOf(sim, player).filter((id) => !CIVIL[sim.units.data.Unit.type[id]!])
const gap = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y)

describe('rival automático', () => {
  it('con la misma semilla juega siempre igual, aunque las rutas tarden', { timeout: 60_000 }, () => {
    const hashes = [undefined, (grid: WalkGrid) => new SlowPaths(grid)].map((paths) => {
      const sim = start('iguales', ['dificil', 'normal'], paths)
      while (sim.tick < 10 * 60 * TICKS) if (sim.ready) sim.step()
      return sim.hash()
    })
    expect(hashes[1]).toBe(hashes[0])
  })

  it('cuanto más difícil, más crece, y nadie se queda de brazos cruzados', { timeout: 60_000 }, () => {
    const gathered = DIFFICULTIES.map((level) => {
      const sim = start('crecer', [level, 'nadie'])
      run(sim, 12 * 60)
      const { tally, age } = sim.economy.players[0]!
      expect(age, level).toBeGreaterThanOrEqual(1)
      expect(tally.trained, level).toBeGreaterThan(12)
      const lazy = villagersOf(sim, 0).filter((id) => !sim.units.data.Job.task[id] && !sim.units.isMoving(id))
      expect(lazy.length, level).toBeLessThan(3)
      return tally.gathered
    })
    expect(gathered[1]!).toBeGreaterThan(gathered[0]! * 1.4)
    expect(gathered[2]!).toBeGreaterThan(gathered[1]!)
  })

  it('no recibe nada de regalo', () => {
    for (const level of DIFFICULTIES) {
      const sim = start('trampas', [level, 'nadie'])
      expect(sim.economy.players[0]!.stock).toEqual(Object.values(START.reserva))
      run(sim, 10)
      expect(villagersOf(sim, 0)).toHaveLength(START.aldeanos)
    }
  })

  it('rodea su centro urbano de cultivos, dos por lado, y no mete nada más en medio', { timeout: 60_000 }, () => {
    for (const tipo of ['llanura', 'desierto'] as const) {
      const sim = start('corro', ['dificil', 'nadie'], undefined, tipo)
      run(sim, 12 * 60)
      const mine = [...sim.economy.buildings.all].filter(({ player }) => player === 0)
      const home = mine.find(({ type }) => type === 'centro')!
      const field = BUILDINGS.cultivo.lado
      const beside = mine.filter(({ x, y, side }) => x + side > home.x - field && y + side > home.y - field && x < home.x + home.side + field && y < home.y + home.side + field)
      const plots = plotsAround(home).map(({ x, y }) => `${x},${y}`)
      const around = beside.filter(({ id }) => id !== home.id)
      expect(around.length, tipo).toBeGreaterThan(7)
      for (const { type, x, y } of around) expect([type, plots.includes(`${x},${y}`)], tipo).toEqual(['cultivo', true])
    }
  })

  it('no manda a sus aldeanos a la base de otro, aunque la haya visto', { timeout: 60_000 }, () => {
    const sim = start('ceniza', ['nadie', 'normal'], undefined, 'desierto')
    const base = sim.map.bases[0]!
    const { Job } = sim.units.data
    while (sim.winner < 0 && sim.tick < 25 * 60 * TICKS) {
      run(sim, 5)
      const minute = `minuto ${(sim.tick / TICKS / 60).toFixed(1)}`
      const near = [...sim.economy.buildings.all].filter((building) => building.player === 1 && gap(building, base) < 18).map(({ type }) => type)
      expect(near, minute).toEqual([])
      const workers = villagersOf(sim, 1).filter((id) => Job.task[id] && gap(position(sim, id), base) < 18)
      expect(workers, minute).toEqual([])
    }
    expect(sim.winner).toBe(1)
  })

  it('manda a sus tropas contra quien se mete en su base', () => {
    const sim = start('defensa', ['normal', 'nadie'])
    const base = sim.map.bases[0]!
    // Unos en el centro, y el intruso por detrás, donde los soldados no lo ven solos.
    const guards = sim.spawn(0, ['soldado', 'soldado', 'soldado', 'soldado', 'soldado'], base.x + 8, base.y)
    const [thief] = sim.spawn(1, ['soldado'], base.x - 7, base.y + 3)
    const before = guards.map((id) => gap(position(sim, id), position(sim, thief!)))
    run(sim, 6)
    const alive = sim.units.has(thief!) && sim.units.data.Unit.player[thief!] === 1
    if (alive) for (const [k, id] of guards.entries()) expect(gap(position(sim, id), position(sim, thief!))).toBeLessThan(before[k]!)
    run(sim, 20)
    expect(troopsOf(sim, 1)).toHaveLength(0)
  })

  it('los aldeanos corren al centro cuando ven venir al enemigo', () => {
    const sim = start('huida', ['dificil', 'nadie'])
    run(sim, 45)
    const { base } = { base: sim.map.bases[0]! }
    const { Job } = sim.units.data
    const working = villagersOf(sim, 0).filter((id) => Job.task[id] === Task.Gather)
    const farthest = working.reduce((a, b) => (gap(position(sim, a), base) > gap(position(sim, b), base) ? a : b))
    const away = gap(position(sim, farthest), base)
    expect(away).toBeGreaterThan(7)
    const { x, y } = position(sim, farthest)
    sim.spawn(1, ['arquero', 'arquero'], x + (x - base.x) * 0.4, y + (y - base.y) * 0.4)
    run(sim, 3.5)
    if (sim.units.has(farthest)) expect(gap(position(sim, farthest), base)).toBeLessThan(away)
    expect(Job.task[farthest]).not.toBe(Task.Gather)
  })
})
