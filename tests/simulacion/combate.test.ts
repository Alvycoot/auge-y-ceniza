import { describe, expect, it } from 'vitest'
import { damageOf } from '../../src/sim/combat/weapons.ts'
import { isDamaged } from '../../src/sim/economy/buildings.ts'
import { BUILDINGS, PATCH_COST, WALLS, type BuildingType } from '../../src/sim/economy/rules.ts'
import type { GameEvent } from '../../src/sim/events.ts'
import { RESOURCES } from '../../src/sim/map/types.ts'
import { Simulation, TICKS, type Command } from '../../src/sim/simulation.ts'
import { Stance, UNIT_STATS, UNIT_TYPES, type UnitType } from '../../src/sim/units.ts'
import { flatMap, position, run, simulate, SlowPaths, squad } from './ayudas.ts'

const SIZE = 64
const BASES = [{ x: 8, y: 8 }, { x: 55, y: 55 }]
const statsOf = (type: UnitType) => UNIT_STATS[UNIT_TYPES.indexOf(type)]!
const field = (...walls: Parameters<typeof flatMap>[1][]) => simulate(flatMap(SIZE, walls.flat() as never, [], BASES))

const health = (sim: Simulation, id: number) => sim.units.data.Health.now[id]!
const alive = (sim: Simulation, player: number) => sim.units.all.filter((id) => sim.units.data.Unit.player[id] === player)
const building = (sim: Simulation, id: number) => sim.economy.buildings.get(id)
const away = (sim: Simulation, id: number, x: number, y: number) => {
  const at = position(sim, id)
  return Math.hypot(at.x - x, at.y - y)
}
/** Junta todo lo que pasa durante unos segundos. */
function watch(sim: Simulation, seconds: number, until: (event: GameEvent) => boolean = () => false): GameEvent[] {
  const seen: GameEvent[] = []
  let done = false
  for (let k = 0; k < seconds * 20 && !done; k++) {
    sim.step()
    seen.push(...sim.events)
    done = sim.events.some(until)
  }
  return seen
}

describe('daño', () => {
  it('cada arma rinde más contra unas clases, y la coraza resta sin llegar nunca a cero', () => {
    const { arma } = statsOf('soldado')
    const horse = statsOf('jinete')
    expect(damageOf(arma, 'caballeria', horse.defensa)).toBe(Math.round(arma.dano * arma.ventaja.caballeria!) - horse.defensa.filo)
    expect(damageOf(statsOf('arquero').arma, 'edificio', WALLS)).toBe(1)
  })

  /** Pone frente a frente a dos grupos que cuestan lo mismo y dice quién queda en pie. */
  function duel(a: UnitType, b: UnitType): number {
    const sim = field()
    const price = (type: UnitType) => Object.values(statsOf(type).coste).reduce((x, y) => x + y, 0)
    const left = sim.spawn(0, squad(Math.round(900 / price(a)), a), 24, 32, { x: 1, y: 0 })
    const right = sim.spawn(1, squad(Math.round(900 / price(b)), b), 40, 32, { x: -1, y: 0 })
    sim.order({ kind: 'assault', player: 0, units: left, x: 40, y: 32 })
    sim.order({ kind: 'assault', player: 1, units: right, x: 24, y: 32 })
    for (let k = 0; k < 120 && alive(sim, 0).length && alive(sim, 1).length; k++) run(sim, 1)
    return alive(sim, 0).length ? 0 : 1
  }

  it.each([
    ['soldado', 'jinete'],
    ['jinete', 'arquero'],
    ['arquero', 'soldado'],
    ['jinete', 'catapulta'],
    ['soldado', 'catapulta'],
    ['catapulta', 'arquero'],
  ] as const)('a igual gasto, %s gana a %s', (winner, loser) => {
    expect(duel(winner, loser)).toBe(0)
    expect(duel(loser, winner)).toBe(1)
  })
})

describe('órdenes de combate', () => {
  it('quien está quieto ataca al que se acerca, y al acabar vuelve a su sitio', () => {
    const sim = field()
    const guards = sim.spawn(0, squad(4, 'soldado'), 30, 30)
    const [foe] = sim.spawn(1, ['arquero'], 30, 36.5)
    const before = guards.map((id) => position(sim, id))
    watch(sim, 25, (event) => event.kind === 'died')
    expect(sim.units.has(foe!)).toBe(false)
    run(sim, 8)
    guards.forEach((id, k) => expect(away(sim, id, before[k]!.x, before[k]!.y)).toBeLessThan(0.6))
    expect(guards.every((id) => sim.units.data.Fight.foe[id] === 0)).toBe(true)
  })

  it('no persigue más allá de lo que da de sí su correa', () => {
    const sim = field()
    const [guard] = sim.spawn(0, ['soldado'], 20, 32)
    const [foe] = sim.spawn(1, ['jinete'], 25, 32)
    sim.order({ kind: 'move', player: 1, units: [foe!], x: 60, y: 32 })
    let farthest = 0
    run(sim, 20, () => (farthest = Math.max(farthest, away(sim, guard!, 20, 32))))
    expect(farthest).toBeGreaterThan(1)
    expect(farthest).toBeLessThan(13)
    expect(away(sim, guard!, 20, 32)).toBeLessThan(0.6)
  })

  it('la orden de ir pasa de largo; la de avanzar atacando se para a pelear y luego sigue', () => {
    for (const kind of ['move', 'assault'] as const) {
      const sim = field()
      const units = sim.spawn(0, squad(8, 'soldado'), 12, 32)
      // Un aldeano junto al camino: no se defiende ni estorba.
      sim.spawn(1, ['aldeano'], 30, 35)
      sim.order({ kind, player: 0, units, x: 50, y: 32 })
      run(sim, 40)
      expect(alive(sim, 1)).toHaveLength(kind === 'move' ? 1 : 0)
      for (const id of units) expect(away(sim, id, 50, 32)).toBeLessThan(4)
    }
  })

  it('un grupo que avanza por un mapa con muros pelea y acaba llegando entero', () => {
    const sim = field([[30, 0, 32, 28]], [[30, 34, 32, 63]])
    const units = sim.spawn(0, squad(40, 'soldado', 'arquero'), 14, 12)
    sim.spawn(1, squad(5, 'soldado'), 31, 31)
    sim.order({ kind: 'assault', player: 0, units, x: 50, y: 12 })
    run(sim, 60)
    expect(alive(sim, 1)).toHaveLength(0)
    expect(alive(sim, 0).length).toBeGreaterThan(34)
    for (const id of alive(sim, 0)) expect(away(sim, id, 50, 12)).toBeLessThan(7)
    // Ya no queda abierta ninguna ruta ni marcha.
    run(sim, 6)
    expect(sim.openRoutes).toBe(0)
  })

  it('un aldeano solo pelea si se lo mandan', () => {
    const sim = field()
    const [worker] = sim.spawn(0, ['aldeano'], 30, 30)
    const [foe] = sim.spawn(1, ['aldeano'], 31, 30)
    run(sim, 5)
    expect(health(sim, foe!)).toBe(statsOf('aldeano').vida)
    sim.order({ kind: 'attack', player: 0, units: [worker!], foe: foe! })
    run(sim, 5)
    expect(health(sim, foe!)).toBeLessThan(statsOf('aldeano').vida)
  })

  it('no se puede atacar a los propios ni a quien ya no está', () => {
    const sim = field()
    const [a, b] = sim.spawn(0, squad(2, 'soldado'), 30, 30)
    for (const foe of [b!, 777, -5, 0]) sim.order({ kind: 'attack', player: 0, units: [a!], foe })
    run(sim, 2)
    expect(sim.units.data.Fight.foe[a!]).toBe(0)
    expect(health(sim, b!)).toBe(statsOf('soldado').vida)
  })

  it('un edificio cae, abre el suelo y, si era la orden, siguen con el de al lado', () => {
    const sim = field()
    sim.found('centro', 1, 55, 55)
    const house = sim.found('casa', 1, 40, 30)
    const next = sim.found('casa', 1, 44, 30)
    const units = sim.spawn(0, squad(12, 'soldado'), 20, 30)
    sim.order({ kind: 'attack', player: 0, units, foe: -house })
    const seen = watch(sim, 60, (event) => event.kind === 'razed')
    expect(seen.at(-1)).toMatchObject({ kind: 'razed', player: 1, from: 0, building: house, type: 'casa' })
    expect(building(sim, house)).toBeUndefined()
    expect(sim.grid.blocked[30 * SIZE + 40]).toBe(0)
    watch(sim, 60, (event) => event.kind === 'razed')
    expect(building(sim, next)).toBeUndefined()
    expect(sim.economy.players[0]!.tally).toMatchObject({ razed: 2, lost: 0 })
    expect(sim.economy.players[1]!.tally.ruined).toBe(2)
  })

  it('a un edificio le pega cualquiera que pelee de cerca, llegue por donde llegue', () => {
    const missed: string[] = []
    for (const type of UNIT_TYPES.filter((one) => statsOf(one).arma.tipo === 'filo' && statsOf(one).arma.dano > 0)) {
      for (const kind of ['torre', 'casa', 'centro'] as const) {
        for (let k = 0; k < 16; k++) {
          const sim = field()
          const { id, x, y, side, strength } = building(sim, sim.found(kind, 1, 32, 32))!
          const angle = (k * Math.PI) / 8
          const [one] = sim.spawn(0, [type], x + side / 2 + Math.cos(angle) * (side / 2 + 4), y + side / 2 + Math.sin(angle) * (side / 2 + 4))
          // La torre y el centro se defienden: que aguante lo suficiente.
          sim.units.data.Health.now[one!] = 9000
          sim.order({ kind: 'attack', player: 0, units: [one!], foe: -id })
          run(sim, 6)
          if (building(sim, id)!.health === strength) missed.push(`${type} contra ${kind} desde ${k * 22.5}°`)
        }
      }
    }
    expect(missed).toEqual([])
  })

  it('alrededor de un edificio pegan todos los que caben, también los de las esquinas', () => {
    const sim = field()
    const { Fight, Health } = sim.units.data
    const tower = sim.found('torre', 1, 32, 32)
    const units = sim.spawn(0, squad(12, 'soldado'), 24, 32)
    for (const id of units) Health.now[id] = 9000
    sim.order({ kind: 'attack', player: 0, units, foe: -tower })
    // Los últimos tardan en hacerse hueco entre los que ya están pegando.
    run(sim, 30)
    expect(units.filter((id) => Fight.swings[id] === 0)).toEqual([])
  })

  it('quien ya ha caído no deja a nadie apuntando a su número', () => {
    const sim = field()
    const [foe] = sim.spawn(1, ['aldeano'], 34, 30)
    const archers = sim.spawn(0, squad(6, 'arquero'), 28, 30)
    sim.order({ kind: 'attack', player: 0, units: archers, foe: foe! })
    watch(sim, 20, (event) => event.kind === 'died')
    // El siguiente hereda el número, y es de los nuestros.
    const [heir] = sim.spawn(0, ['aldeano'], 34, 30)
    expect(heir).toBe(foe)
    run(sim, 5)
    expect(health(sim, heir!)).toBe(statsOf('aldeano').vida)
    expect(archers.every((id) => sim.units.data.Fight.foe[id] === 0)).toBe(true)
  })
})

describe('proyectiles', () => {
  it('la flecha tarda en llegar y da aunque el blanco se mueva', () => {
    const sim = field()
    const [archer] = sim.spawn(0, ['arquero'], 24, 32)
    const [foe] = sim.spawn(1, ['aldeano'], 30, 32)
    sim.order({ kind: 'attack', player: 0, units: [archer!], foe: foe! })
    let shot = 0
    for (let k = 0; k < 100 && !shot; k++) {
      sim.step()
      shot = sim.combat.shots.length
    }
    expect(shot).toBe(1)
    expect(health(sim, foe!)).toBe(statsOf('aldeano').vida)
    sim.order({ kind: 'move', player: 1, units: [foe!], x: 30, y: 40 })
    run(sim, 1)
    expect(health(sim, foe!)).toBeLessThan(statsOf('aldeano').vida)
  })

  it('la piedra cae donde se apuntó, da a todos los rivales que haya cerca y a ninguno propio', () => {
    const sim = field()
    const [machine] = sim.spawn(0, ['catapulta'], 22, 32)
    const crowd = sim.spawn(1, squad(9, 'soldado'), 30, 32)
    sim.order({ kind: 'attack', player: 0, units: [machine!], foe: crowd[4]! })
    // Los de enfrente no hacen caso de la catapulta: así siguen juntos cuando cae la piedra.
    const { Fight } = sim.units.data
    for (const id of crowd) {
      Fight.shun[id] = machine!
      Fight.until[id] = 1000
    }
    watch(sim, 10, ({ kind }) => kind === 'crash')
    expect(crowd.filter((id) => health(sim, id) < statsOf('soldado').vida).length).toBeGreaterThan(3)
    expect(health(sim, machine!)).toBe(statsOf('catapulta').vida)
  })

  it('una catapulta no puede con quien se le echa encima', () => {
    const sim = field()
    const [machine] = sim.spawn(0, ['catapulta'], 30, 30)
    const [foe] = sim.spawn(1, ['soldado'], 31.2, 30)
    run(sim, 40)
    expect(sim.units.has(machine!)).toBe(false)
    expect(health(sim, foe!)).toBe(statsOf('soldado').vida)
  })

  it('el centro urbano y la torre disparan solos, y no a los suyos', () => {
    for (const type of ['centro', 'torre'] as const) {
      const sim = field()
      sim.found(type, 1, 30, 30)
      const [friend] = sim.spawn(1, ['aldeano'], 30, 36)
      const [foe] = sim.spawn(0, ['aldeano'], 36, 30)
      run(sim, 8)
      expect(health(sim, friend!)).toBe(statsOf('aldeano').vida)
      expect(sim.units.has(foe!)).toBe(false)
    }
  })

  it('un edificio dispara cada cuanto dicen sus datos, con todas sus flechas y nada más lejos', () => {
    const { clase, defensa, radio } = statsOf('aldeano')
    for (const type of ['centro', 'torre'] as const) {
      const weapon = BUILDINGS[type].arma!
      /** En qué pasos le dan a un aldeano quieto a esa distancia de las paredes, y lo que le quitan cada vez. */
      const hits = (gap: number) => {
        const sim = field()
        const { x, y, side } = building(sim, sim.found(type, 1, 30, 30))!
        const [foe] = sim.spawn(0, ['aldeano'], x + side + radio + gap, y + side / 2)
        sim.units.data.Health.now[foe!] = 9000
        const seen: { tick: number; hurt: number }[] = []
        for (let left = 9000, tick = 0; tick < 20 * TICKS; tick++) {
          sim.step()
          if (health(sim, foe!) < left) seen.push({ tick, hurt: left - health(sim, foe!) })
          left = health(sim, foe!)
        }
        return seen
      }
      const seen = hits(weapon.alcance - 0.05)
      expect(seen.length, type).toBeGreaterThan(6)
      expect(new Set(seen.map(({ hurt }) => hurt)), type).toEqual(new Set([weapon.salva! * damageOf(weapon, clase, defensa)]))
      expect(new Set(seen.slice(1).map(({ tick }, k) => tick - seen[k]!.tick)), type).toEqual(new Set([weapon.cadencia * TICKS]))
      expect(hits(weapon.alcance + 0.05), type).toEqual([])
    }
  })
})

describe('obras y reparaciones', () => {
  const damaged = (type: BuildingType = 'casa', harm = 200) => {
    const sim = field()
    sim.found('centro', 0, 8, 8)
    const id = sim.found(type, 0, 30, 30)
    building(sim, id)!.health -= harm
    const units = sim.spawn(0, squad(2, 'aldeano'), 30, 34)
    return { sim, house: building(sim, id)!, units }
  }

  it('los aldeanos devuelven la vida a un edificio, pagando parte de lo que costó', () => {
    const { sim, house, units } = damaged()
    const before = [...sim.economy.players[0]!.stock]
    expect(isDamaged(house)).toBe(true)
    sim.order({ kind: 'work', player: 0, units, building: house.id })
    run(sim, 20)
    expect(house.health).toBe(house.strength)
    const wood = RESOURCES.indexOf('madera')
    const patches = Math.ceil(200 / Math.ceil(house.strength / 20))
    expect(before[wood]! - sim.economy.players[0]!.stock[wood]!).toBe(patches * PATCH_COST.casa[wood]!)
    // Y ya no les queda nada que hacer ahí.
    expect(units.every((id) => sim.units.data.Job.task[id] === 0)).toBe(true)
  })

  it('sin recursos no se repara, y se avisa', () => {
    const { sim, house, units } = damaged()
    sim.economy.players[0]!.stock.fill(0)
    sim.order({ kind: 'work', player: 0, units, building: house.id })
    const seen = watch(sim, 6)
    expect(seen.some(({ kind }) => kind === 'broke')).toBe(true)
    expect(house.health).toBe(house.strength - 200)
  })

  it('una obra gana vida según se levanta y conserva los golpes que le den', () => {
    const sim = field()
    sim.found('centro', 0, 8, 8)
    const units = sim.spawn(0, squad(1, 'aldeano'), 30, 34)
    sim.order({ kind: 'build', player: 0, units, type: 'casa', x: 29, y: 29, later: false })
    run(sim, 1)
    const site = [...sim.economy.buildings.all].at(-1)!
    expect(site.health).toBe(Math.floor(BUILDINGS.casa.vida / 10))
    for (let k = 0; k < 600 && site.work < site.effort / 2; k++) sim.step()
    expect(site.health / site.strength).toBeCloseTo(0.55, 1)
    site.health -= 100
    let first = 0
    for (let k = 0; k < 400 && !first; k++) {
      sim.step()
      if (site.done) first = site.health
    }
    expect(first).toBe(site.strength - 100)
    // Sin que nadie se lo diga, lo dejan como nuevo.
    run(sim, 15)
    expect(site.health).toBe(site.strength)
  })

  it('al morir un aldeano se libera su puesto y nadie hereda sus encargos', () => {
    const { sim, units } = damaged()
    sim.order({ kind: 'build', player: 0, units, type: 'casa', x: 36, y: 29, later: false })
    sim.order({ kind: 'build', player: 0, units, type: 'casa', x: 36, y: 36, later: true })
    run(sim, 0.2)
    const site = [...sim.economy.buildings.all].at(-1)!
    const ordered = () => sim.squadsOf(sim.units.all).filter(({ pending }) => pending.some((step) => step.kind === 'work' && step.building === site.id)).flatMap(({ ids }) => ids)
    expect(ordered()).toEqual(units)
    sim.remove(units[0]!)
    expect(ordered()).toEqual([units[1]])
    // El número libre se lo queda la siguiente, y con él ningún encargo.
    expect(sim.spawn(0, ['aldeano'], 20, 40)).toEqual([units[0]])
    expect(ordered()).toEqual([units[1]])
  })
})

describe('final de la partida', () => {
  const duel = () => {
    const sim = field()
    const seats = BASES.map(({ x, y }, player) => sim.found('centro', player, x, y))
    return { sim, seats }
  }

  it('quien se queda sin centros urbanos cae con todo lo suyo, y gana el que queda', () => {
    const { sim, seats } = duel()
    sim.found('casa', 1, 40, 40)
    sim.spawn(1, squad(5, 'soldado'), 44, 44)
    sim.spawn(0, squad(3, 'soldado'), 20, 20)
    run(sim, 1)
    expect(sim.winner).toBe(-1)
    building(sim, seats[1]!)!.health = 1
    const units = sim.spawn(0, ['catapulta'], 46, 55)
    sim.order({ kind: 'attack', player: 0, units, foe: -seats[1]! })
    const seen = watch(sim, 20, (event) => event.kind === 'won')
    expect(seen.filter(({ kind }) => kind === 'fallen' || kind === 'won')).toEqual([{ kind: 'fallen', player: 1 }, { kind: 'won', player: 0 }])
    expect(sim.winner).toBe(0)
    expect(alive(sim, 1)).toHaveLength(0)
    expect([...sim.economy.buildings.all].every(({ player }) => player === 0)).toBe(true)
    // La partida sigue andando para quien quiera quedarse mirando.
    run(sim, 2)
    expect(sim.winner).toBe(0)
  })

  it('con un segundo centro urbano terminado todavía se sigue jugando', () => {
    const { sim, seats } = duel()
    sim.found('centro', 1, 40, 20)
    sim.economy.raze(building(sim, seats[1]!)!, 0)
    run(sim, 1)
    expect(sim.winner).toBe(-1)
    expect(sim.economy.players[1]!.fallen).toBe(false)
  })

  it('sin centros urbanos desde el principio no hay final: sirve para las pruebas', () => {
    const sim = field()
    sim.spawn(0, squad(3, 'soldado'), 20, 20)
    run(sim, 2)
    expect(sim.winner).toBe(-1)
    expect(sim.economy.players.some(({ fallen }) => fallen)).toBe(false)
  })
})

describe('misma partida, mismo resultado', () => {
  it('una batalla con todo da lo mismo aunque las rutas tarden', () => {
    const map = flatMap(SIZE, [[30, 0, 32, 26], [30, 36, 32, 63]], [], BASES)
    const play = (slow: boolean) => {
      const sim = slow ? new Simulation(map, (grid) => new SlowPaths(grid), { fog: true }) : simulate(map, { fog: true })
      BASES.forEach(({ x, y }, player) => sim.found('centro', player, x, y))
      const kinds = ['soldado', 'arquero', 'jinete', 'soldado', 'catapulta'] as const
      const armies = [0, 1].map((player) => sim.spawn(player, squad(40, ...kinds), player ? 48 : 16, 32))
      sim.begin()
      const orders: [number, Command][] = [
        [1, { kind: 'assault', player: 0, units: armies[0]!, x: 52, y: 50 }],
        [40, { kind: 'assault', player: 1, units: armies[1]!, x: 12, y: 14 }],
        [300, { kind: 'move', player: 0, units: armies[0]!.slice(0, 12), x: 20, y: 40 }],
      ]
      const hashes: string[] = []
      while (sim.tick < 900) {
        for (const [at, order] of orders) if (sim.tick === at) sim.order(order)
        while (!sim.ready);
        sim.step()
        if (sim.tick % 100 === 0) hashes.push(sim.hash())
      }
      expect(sim.economy.players.reduce((sum, { tally }) => sum + tally.lost, 0)).toBeGreaterThan(20)
      return hashes
    }
    expect(play(true)).toEqual(play(false))
  })

  it('en guardia por defecto, y nadie se queda peleando con un fantasma', () => {
    const sim = field()
    const [id] = sim.spawn(0, ['soldado'], 30, 30)
    expect(sim.units.data.Fight.stance[id!]).toBe(Stance.Guard)
  })
})
