import { describe, expect, it } from 'vitest'
import { UNIT_STATS, UNIT_TYPES } from '../../src/sim/units.ts'
import { flatMap, position, run, simulate, squad } from './ayudas.ts'

const SIZE = 64
const BASES = [{ x: 8, y: 8 }, { x: 55, y: 55 }]
const foggy = () => simulate(flatMap(SIZE, [], [], BASES), { fog: true })
const view = (type: (typeof UNIT_TYPES)[number]) => UNIT_STATS[UNIT_TYPES.indexOf(type)]!.vista

describe('niebla de guerra', () => {
  it('se ve en redondo alrededor de cada unidad, y lo visto se recuerda', () => {
    const sim = foggy()
    const units = sim.spawn(0, ['jinete'], 20.5, 20.5)
    sim.begin()
    const reach = view('jinete')
    expect(sim.sight.seesAt(0, 20.5 + reach - 0.5, 20.5)).toBe(true)
    expect(sim.sight.seesAt(0, 20.5 + reach + 1.5, 20.5)).toBe(false)
    // En las esquinas del cuadrado no llega: es un círculo.
    expect(sim.sight.seesAt(0, 20.5 + reach - 1, 20.5 + reach - 1)).toBe(false)
    expect(sim.sight.seesAt(1, 20.5, 20.5)).toBe(false)
    sim.order({ kind: 'move', player: 0, units, x: 50, y: 20 })
    run(sim, 12)
    expect(sim.sight.seesAt(0, 20.5, 20.5)).toBe(false)
    expect(sim.sight.hasExplored(0, 18, 18, 5)).toBe(true)
    expect(sim.sight.hasExplored(1, 18, 18, 5)).toBe(false)
  })

  it('sin niebla todos lo ven todo', () => {
    const sim = simulate(flatMap(SIZE, [], [], BASES))
    sim.begin()
    run(sim, 1)
    expect(sim.sight.now.every((map) => map.every((seen) => seen === 1))).toBe(true)
  })

  it('no se ataca a quien no se ve, y se deja de perseguir a quien se esconde', () => {
    const sim = foggy()
    const [hunter] = sim.spawn(0, ['soldado'], 20, 32)
    const [prey] = sim.spawn(1, ['jinete'], 40, 8)
    sim.begin()
    sim.order({ kind: 'attack', player: 0, units: [hunter!], foe: prey! })
    run(sim, 1)
    expect(sim.units.data.Fight.foe[hunter!]).toBe(0)
    const [near] = sim.spawn(1, ['jinete'], 26, 32)
    run(sim, 0.5)
    sim.order({ kind: 'attack', player: 0, units: [hunter!], foe: near! })
    sim.order({ kind: 'move', player: 1, units: [near!], x: 60, y: 32 })
    run(sim, 0.2)
    expect(sim.units.data.Fight.foe[hunter!]).toBe(near)
    run(sim, 8)
    expect(sim.units.data.Fight.foe[hunter!]).toBe(0)
  })

  it('recuerda los edificios rivales como los vio, hasta que vuelve y no los encuentra', () => {
    const sim = foggy()
    sim.found('centro', 1, 55, 55)
    const house = sim.found('casa', 1, 40, 20)
    const scouts = sim.spawn(0, ['jinete'], 20, 20)
    sim.begin()
    expect(sim.sight.known[0]!.size).toBe(0)
    sim.order({ kind: 'move', player: 0, units: scouts, x: 34, y: 20 })
    run(sim, 6)
    expect([...sim.sight.known[0]!.keys()]).toEqual([house])
    sim.order({ kind: 'move', player: 0, units: scouts, x: 12, y: 20 })
    run(sim, 8)
    // Mientras no mira, el edificio cambia y luego desaparece: él sigue creyendo lo mismo.
    sim.economy.buildings.get(house)!.health = 10
    run(sim, 0.5)
    expect(sim.sight.known[0]!.get(house)!.health).toBeGreaterThan(300)
    sim.economy.raze(sim.economy.buildings.get(house)!, -1)
    run(sim, 0.5)
    expect(sim.sight.known[0]!.has(house)).toBe(true)
    sim.order({ kind: 'move', player: 0, units: scouts, x: 34, y: 20 })
    run(sim, 8)
    expect(sim.sight.known[0]!.has(house)).toBe(false)
  })

  it('no se construye en terreno sin explorar', () => {
    const sim = foggy()
    sim.found('centro', 0, 8, 8)
    const units = sim.spawn(0, ['aldeano'], 12, 12)
    sim.begin()
    expect(sim.economy.site(0, 'casa', 14, 14).problem).toBeNull()
    expect(sim.economy.site(0, 'casa', 40, 40).problem).toBe('oculto')
    sim.order({ kind: 'build', player: 0, units, type: 'casa', x: 40, y: 40, later: false })
    run(sim, 1)
    expect([...sim.economy.buildings.all]).toHaveLength(1)
  })

  it('un edificio lejano se puede atacar aunque solo se recuerde', () => {
    const sim = foggy()
    sim.found('centro', 1, 55, 55)
    const house = sim.found('casa', 1, 40, 20)
    const units = sim.spawn(0, squad(12, 'soldado'), 12, 20)
    sim.begin()
    sim.order({ kind: 'attack', player: 0, units, foe: -house })
    run(sim, 60)
    expect(sim.economy.buildings.get(house)).toBeUndefined()
    expect(units.every((id) => Math.hypot(position(sim, id).x - 41, position(sim, id).y - 21) < 6)).toBe(true)
  })
})
