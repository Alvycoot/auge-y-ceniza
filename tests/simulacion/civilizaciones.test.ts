import { describe, expect, it } from 'vitest'
import { CIV_IDS, CIVS, PLAIN, traitsOf, UNIQUE, type CivId, type Effects } from '../../src/sim/civs.ts'
import type { Building } from '../../src/sim/economy/buildings.ts'
import { BUILDING_COST, BUILDING_TYPES, BUILDINGS, type BuildingType } from '../../src/sim/economy/rules.ts'
import type { GameEvent } from '../../src/sim/events.ts'
import { generateMap } from '../../src/sim/map/generate.ts'
import { normalizeSettings } from '../../src/sim/map/settings.ts'
import { RESOURCES, type ResourceId } from '../../src/sim/map/types.ts'
import { InstantPaths } from '../../src/sim/paths/service.ts'
import { Simulation, TICKS } from '../../src/sim/simulation.ts'
import { UNIT_STATS, UNIT_TYPES, type UnitType } from '../../src/sim/units.ts'
import { flatMap, position, run, simulate, squad } from './ayudas.ts'

const BASES = [{ x: 12, y: 12 }, { x: 50, y: 50 }]
const statsOf = (type: UnitType, civ: CivId | null = null) => traitsOf(civ).units[UNIT_TYPES.indexOf(type)]!
const stock = (sim: Simulation, id: ResourceId, player = 0) => sim.economy.players[player]!.stock[RESOURCES.indexOf(id)]!
const last = (sim: Simulation): Building => [...sim.economy.buildings.all].at(-1)!

/** Partida con un centro urbano y unos aldeanos de una civilización. */
function settle(civ: CivId | null, villagers: number, nodes: Parameters<typeof flatMap>[2] = []) {
  const sim = simulate(flatMap(64, [], nodes, BASES), { civs: [civ!] })
  sim.found('centro', 0, 12, 12)
  return { sim, units: sim.spawn(0, squad(villagers, 'aldeano'), 12.5, 18) }
}

/** Todos los números de un texto. */
const numbersIn = (text: string) => [...text.matchAll(/\d+(?:,\d+)?/g)].map(([number]) => Number(number.replace(',', '.')))
/** Lo que tiene que decir el texto de una ventaja: los multiplicadores, en tanto por ciento. */
function figures(effects: Effects): number[] {
  const { tropa, ...rest } = effects
  const leaves = (value: unknown): number[] => (typeof value === 'number' ? [value] : typeof value === 'object' && value ? Object.values(value).flatMap(leaves) : [])
  return [...leaves(rest).map((times) => Math.round((times > 1 ? times - 1 : times) * 100)), ...leaves(tropa)]
}

describe('civilizaciones', () => {
  it('cada una tiene dos ventajas, y sus textos dicen los números de verdad', () => {
    for (const civ of CIV_IDS) {
      expect(CIVS[civ].ventajas, civ).toHaveLength(2)
      for (const { nombre, descripcion, efectos } of CIVS[civ].ventajas) {
        expect(figures(efectos).length, nombre).toBeGreaterThan(0)
        expect(numbersIn(descripcion), nombre).toEqual(figures(efectos))
      }
    }
  })

  it('cada una tiene una unidad propia, y las demás tropas son de todos', () => {
    expect(new Set(Object.values(UNIQUE)).size).toBe(CIV_IDS.length)
    // Las carretas no las entrena nadie: solo salen en la campaña.
    const common = UNIT_TYPES.filter((type, k) => type !== 'carreta' && !UNIT_STATS[k]!.civilizacion)
    for (const civ of CIV_IDS) {
      const all = Object.values(traitsOf(civ).trains).flat().map((k) => UNIT_TYPES[k]!)
      expect(all.toSorted(), civ).toEqual([...common, UNIQUE[civ]].toSorted())
    }
    expect(Object.values(PLAIN.trains).flat().map((k) => UNIT_TYPES[k]!).toSorted()).toEqual(common.toSorted())
  })

  it('nadie puede entrenar la unidad de otro', () => {
    for (const civ of CIV_IDS) {
      const { sim } = settle(civ, 0)
      sim.economy.players[0]!.stock.fill(5000)
      sim.economy.players[0]!.age = 2
      sim.found('casa', 0, 30, 12)
      for (const [k, unit] of CIV_IDS.map((id) => UNIQUE[id]).entries()) {
        const type = BUILDING_TYPES.find((place) => BUILDINGS[place].entrena?.includes(unit))!
        const building = sim.found(type, 0, 12 + k * 7, 30)
        sim.order({ kind: 'train', player: 0, building, unit })
        sim.step()
        expect(sim.economy.buildings.get(building)!.queue, `${unit} con ${civ}`).toHaveLength(unit === UNIQUE[civ] ? 1 : 0)
      }
    }
  })

  it('sin civilización no hay ninguna ventaja', () => {
    expect(PLAIN.units).toEqual(UNIT_STATS)
    expect(PLAIN.loot).toBe(0)
    expect(traitsOf(null)).toBe(PLAIN)
  })

  it('con las mismas civilizaciones la partida sale igual, y con otras, distinta', () => {
    const map = generateMap(normalizeSettings({ semilla: 'civ', tipo: 'llanura', tamano: 'pequeno', jugadores: 2 }))
    const play = (civs: CivId[]) => {
      const sim = new Simulation(map, (grid) => new InstantPaths(grid), { fog: true, rivals: { 0: 'dificil', 1: 'dificil' }, civs })
      for (const { jugador, x, y } of map.bases) {
        sim.found('centro', jugador, x, y)
        sim.spawn(jugador, squad(5, 'aldeano'), x + 0.5, y + 4.6)
      }
      sim.begin()
      run(sim, 150)
      return sim.hash()
    }
    const first = play(['romanos', 'egipcios'])
    expect(play(['romanos', 'egipcios'])).toBe(first)
    expect(play(['vikingos', 'egipcios'])).not.toBe(first)
  })
})

describe('ventajas de los romanos', () => {
  it('levantan los edificios un 25 % más deprisa', () => {
    const time = (civ: CivId | null) => {
      const { sim, units } = settle(civ, 1)
      sim.order({ kind: 'build', player: 0, units, type: 'almacen', x: 12, y: 20, later: false })
      let [from, to] = [0, 0]
      for (let k = 0; k < 60 * TICKS && !to; k++) {
        sim.step()
        const site = last(sim)
        if (!from && site.type === 'almacen' && site.work > 0) from = k
        if (site.type === 'almacen' && site.done) to = k
      }
      return to - from
    }
    expect(time(null) / time('romanos')).toBeCloseTo(1.25, 1)
  })

  it('a su infantería las flechas le quitan un punto menos, y a los demás igual', () => {
    const lost = (type: UnitType, civ: CivId | null) => {
      const sim = simulate(flatMap(64, [], [], BASES), { civs: [civ!] })
      const [target] = sim.spawn(0, [type], 20.5, 20.5)
      sim.spawn(1, ['arquero'], 25.5, 20.5)
      const before = sim.units.data.Health.now[target!]!
      for (let k = 0; k < 10 * TICKS && sim.units.data.Health.now[target!] === before; k++) sim.step()
      return before - sim.units.data.Health.now[target!]!
    }
    expect(lost('soldado', null) - lost('soldado', 'romanos')).toBe(1)
    expect(lost('jinete', null)).toBe(lost('jinete', 'romanos'))
    expect(statsOf('legionario', 'romanos').defensa.flecha).toBe(statsOf('legionario').defensa.flecha + 1)
  })
})

describe('ventajas de los vikingos', () => {
  it('sacan más madera, y de lo demás lo mismo', () => {
    const rate = (civ: CivId, id: ResourceId) => traitsOf(civ).gather[RESOURCES.indexOf(id)]! / PLAIN.gather[RESOURCES.indexOf(id)]!
    for (const id of RESOURCES) expect(rate('vikingos', id), id).toBeCloseTo(id === 'madera' ? 1.15 : 1, 2)
    const wood = (civ: CivId | null) => {
      const { sim, units } = settle(civ, 4, [['madera', 12, 21, 2000], ['madera', 13, 21, 2000], ['madera', 14, 21, 2000], ['madera', 11, 21, 2000]])
      const before = stock(sim, 'madera')
      sim.order({ kind: 'gather', player: 0, units, node: 0 })
      run(sim, 240)
      return stock(sim, 'madera') - before
    }
    expect(wood('vikingos')).toBeGreaterThan(wood(null) * 1.05)
  })

  it('al derribar un edificio se llevan la mitad de lo que costó; las obras no cuentan', () => {
    const raid = (civ: CivId | null, type: BuildingType) => {
      const sim = simulate(flatMap(64, [], [], BASES), { civs: [civ!] })
      for (const [player, { x, y }] of BASES.entries()) sim.found('centro', player, x, y)
      const target = sim.found(type, 1, 36, 36)
      const before = [...sim.economy.players[0]!.stock]
      const units = sim.spawn(0, squad(12, 'soldado'), 30, 36)
      sim.order({ kind: 'attack', player: 0, units, foe: -target })
      const events: GameEvent[] = []
      for (let k = 0; k < 90 * TICKS && sim.economy.buildings.get(target); k++) {
        sim.step()
        events.push(...sim.events)
      }
      return { gained: sim.economy.players[0]!.stock.map((amount, k) => amount - before[k]!), event: events.find((event) => event.kind === 'razed') }
    }
    const half = BUILDING_COST.cuartel.map((amount) => Math.floor(amount / 2))
    const { gained, event } = raid('vikingos', 'cuartel')
    expect(gained).toEqual(half)
    expect(event).toMatchObject({ kind: 'razed', player: 1, from: 0, loot: half })
    const plain = raid(null, 'cuartel')
    expect(plain.gained).toEqual([0, 0, 0, 0])
    expect(plain.event).toMatchObject({ loot: null })
  })
})

describe('ventajas de los egipcios', () => {
  it('de sus cultivos sale un 10 % más de comida', () => {
    expect(traitsOf('egipcios').farm / PLAIN.farm).toBeCloseTo(1.1, 2)
    const food = (civ: CivId | null) => {
      const { sim, units } = settle(civ, 1)
      const farm = sim.found('cultivo', 0, 12, 17)
      const before = stock(sim, 'comida')
      sim.order({ kind: 'work', player: 0, units, building: farm })
      run(sim, 300)
      return stock(sim, 'comida') - before
    }
    expect(food('egipcios')).toBeGreaterThan(food(null) * 1.08)
  })

  it('sus arqueros disparan una casilla más lejos', () => {
    const gap = (civ: CivId | null) => {
      const sim = simulate(flatMap(64, [], [], BASES), { civs: [civ!] })
      const [archer] = sim.spawn(0, ['arquero'], 10.5, 24.5)
      const [target] = sim.spawn(1, ['aldeano'], 19.5, 24.5)
      sim.order({ kind: 'attack', player: 0, units: [archer!], foe: target! })
      for (let k = 0; k < 40 * TICKS && sim.combat.shots.length === 0; k++) sim.step()
      const [a, b] = [position(sim, archer!), position(sim, target!)]
      return Math.hypot(a.x - b.x, a.y - b.y)
    }
    const [longer, plain] = [gap('egipcios'), gap(null)]
    expect(longer - plain).toBeGreaterThan(0.7)
    expect(longer - plain).toBeLessThan(1.3)
    expect(statsOf('jinete', 'egipcios')).toEqual(statsOf('jinete'))
  })
})

describe('unidades únicas', () => {
  it('el berserker da a varios a la vez, y el soldado solo a uno', () => {
    const hurt = (type: UnitType) => {
      const sim = simulate(flatMap(64, [], [], BASES))
      const foes = [29.8, 30.5, 31.2].map((y) => sim.spawn(1, ['aldeano'], 31.4, y)[0]!)
      const [mine] = sim.spawn(0, [type], 30.5, 30.5, { x: 1, y: 0 })
      sim.order({ kind: 'attack', player: 0, units: [mine!], foe: foes[1]! })
      const full = foes.map((id) => sim.units.data.Health.now[id]!)
      let most = 0
      for (let k = 0; k < 4 * TICKS; k++) {
        const before = foes.map((id) => sim.units.data.Health.now[id]!)
        sim.step()
        most = Math.max(most, foes.filter((id, n) => sim.units.data.Health.now[id]! < before[n]!).length)
      }
      expect(foes.some((id, n) => sim.units.data.Health.now[id]! < full[n]!), type).toBe(true)
      return most
    }
    expect(hurt('soldado')).toBe(1)
    expect(hurt('berserker')).toBeGreaterThan(1)
  })

  it('el legionario aguanta las flechas mucho mejor que el soldado', () => {
    const shots = (type: UnitType) => {
      const { arma } = statsOf('arquero')
      const { vida, defensa, clase } = statsOf(type)
      return Math.ceil(vida / Math.max(1, Math.round(arma.dano * (arma.ventaja[clase] ?? 1)) - defensa.flecha))
    }
    expect(shots('legionario')).toBeGreaterThan(shots('soldado') * 1.4)
  })

  it('el carro alcanza a la infantería y corre más que ella', () => {
    const carro = statsOf('carro')
    expect(carro.arma.vuelo).toBeGreaterThan(0)
    for (const type of ['soldado', 'legionario', 'berserker'] as const) {
      expect(carro.velocidad, type).toBeGreaterThan(statsOf(type).velocidad)
      expect(carro.arma.alcance, type).toBeGreaterThan(statsOf(type).arma.alcance * 5)
    }
  })
})
