import { describe, expect, it } from 'vitest'
import { plotsAround } from '../../src/sim/ai/plots.ts'
import { seatOf, type Building } from '../../src/sim/economy/buildings.ts'
import { AGES, BUILDINGS, BUILDING_COST, bagOf, LOAD, START, UNIT_COST } from '../../src/sim/economy/rules.ts'
import { generateMap } from '../../src/sim/map/generate.ts'
import { normalizeSettings } from '../../src/sim/map/settings.ts'
import { MAP_TYPES, RESOURCES, type ResourceId } from '../../src/sim/map/types.ts'
import { InstantPaths, type PathSource } from '../../src/sim/paths/service.ts'
import type { WalkGrid } from '../../src/sim/paths/walk-grid.ts'
import { Simulation } from '../../src/sim/simulation.ts'
import { Task, UNIT_TYPES } from '../../src/sim/units.ts'
import { anyInsideWall, flatMap, position, run, simulate, SlowPaths, squad } from './ayudas.ts'

const BASE = [{ x: 20, y: 20 }]
const kindOf = (id: ResourceId) => RESOURCES.indexOf(id)
const stock = (sim: Simulation, id: ResourceId, player = 0) => sim.economy.players[player]!.stock[kindOf(id)]!
const rich = (sim: Simulation, player = 0) => sim.economy.players[player]!.stock.fill(5000)
const started = (id: ResourceId) => bagOf(START.reserva)[kindOf(id)]!
const buildings = (sim: Simulation) => [...sim.economy.buildings.all]
const last = (sim: Simulation): Building => buildings(sim).at(-1)!
const task = (sim: Simulation, id: number) => sim.units.data.Job.task[id]

/** Partida con un centro urbano ya hecho en (20, 20) y unos aldeanos al lado. */
function settle(villagers = 1, map = flatMap(48, [], [], BASE)) {
  const sim = simulate(map)
  const center = sim.found('centro', 0, 20, 20)
  const units = sim.spawn(0, squad(villagers, 'aldeano'), 20.5, 25)
  return { sim, center, units }
}

describe('recolectar', () => {
  it('un aldeano lleva la madera al centro y sigue con el árbol siguiente', () => {
    const { sim, units } = settle(1, flatMap(48, [], [['madera', 20, 29, 12], ['madera', 21, 29, 100]], BASE))
    sim.order({ kind: 'gather', player: 0, units, node: 0 })
    run(sim, 24)
    expect(stock(sim, 'madera')).toBe(started('madera') + LOAD)
    expect(sim.economy.nodes.left[0]).toBeLessThanOrEqual(2)
    run(sim, 30)
    expect(sim.economy.nodes.gone).toEqual([0])
    expect(sim.economy.nodes.left[1]).toBeLessThan(100)
    // Donde estaba el árbol ya se puede pisar.
    expect(sim.grid.blocked[29 * 48 + 20]).toBe(0)
    expect(sim.grid.blocked[29 * 48 + 21]).toBe(1)
  })

  it('un almacén cercano ahorra camino', () => {
    const earned = (near: boolean) => {
      const { sim, units } = settle(4, flatMap(48, [], [['oro', 40, 40, 400], ['oro', 41, 40, 400]], BASE))
      if (near) sim.found('almacen', 0, 37, 40)
      sim.order({ kind: 'gather', player: 0, units, node: 0 })
      run(sim, 120)
      return stock(sim, 'oro') - started('oro')
    }
    expect(earned(true)).toBeGreaterThan(earned(false) * 1.4)
  })

  it('al agotarse todo dejan la carga y se paran', () => {
    const { sim, units } = settle(3, flatMap(48, [], [['comida', 20, 28, 25]], BASE))
    sim.order({ kind: 'gather', player: 0, units, node: 0 })
    run(sim, 60)
    expect(stock(sim, 'comida')).toBe(started('comida') + 25)
    expect(units.map((id) => task(sim, id))).toEqual([0, 0, 0])
  })

  it('cada uno tiene su hueco: los que no caben en una mina van a la de al lado', () => {
    const { sim, units } = settle(14, flatMap(48, [], [['piedra', 20, 30, 350], ['piedra', 25, 30, 350]], BASE))
    sim.order({ kind: 'gather', player: 0, units, node: 0 })
    run(sim, 12)
    const { Job } = sim.units.data
    expect(units.every((id) => Job.task[id] === Task.Gather)).toBe(true)
    expect(new Set(units.map((id) => Job.cell[id])).size).toBe(14)
    expect(new Set(units.map((id) => Job.target[id]))).toEqual(new Set([0, 1]))
  })

  it('nadie cruza medio mapa para talar por detrás un árbol que hace de muro', () => {
    // Un muro con tres árboles en medio, y un hueco muy lejos por el que se pasa al otro lado.
    const walls = [[40, 0, 40, 19], [40, 23, 40, 74]] as [number, number, number, number][]
    const map = () => flatMap(80, walls, [20, 21, 22].map((y) => ['madera', 40, y, 40]), BASE)
    // Vienen de al lado, de lejos por este lado y de lejos por el otro.
    for (const [x, y, side] of [[33, 21, -1], [8, 60, -1], [60, 70, 1]] as const) {
      const { sim } = settle(0, map())
      sim.found('almacen', 0, 40 + side * 6, 28)
      const units = sim.spawn(0, squad(9, 'aldeano'), x, y)
      sim.order({ kind: 'gather', player: 0, units, node: 1 })
      run(sim, 1)
      const { Job } = sim.units.data
      const working = units.filter((id) => Job.task[id] === Task.Gather)
      expect(working.length).toBeGreaterThan(2)
      for (const id of working) expect(Math.sign(Job.x[id]! - 40.5), `desde ${x}, ${y}`).toBe(side)
      // Los que no caben esperan al lado, en vez de dar toda la vuelta.
      run(sim, 45)
      for (const id of units) expect(Math.sign(position(sim, id).x - 40.5)).toBe(side)
      // Al talar el muro queda un solo lado.
      run(sim, 120)
      expect(sim.economy.nodes.gone.length).toBeGreaterThan(0)
    }
  })

  it('parar o mover a un aldeano lo saca del trabajo, y la carga no se pierde', () => {
    const { sim, units, center } = settle(1, flatMap(48, [], [['madera', 20, 30, 100]], BASE))
    sim.order({ kind: 'gather', player: 0, units, node: 0 })
    run(sim, 14)
    sim.order({ kind: 'move', player: 0, units, x: 30, y: 30 })
    run(sim, 8)
    const load = sim.units.data.Job.load[units[0]!]!
    expect(load).toBeGreaterThan(2)
    expect(task(sim, units[0]!)).toBe(Task.None)
    sim.order({ kind: 'work', player: 0, units, building: center })
    run(sim, 12)
    expect(stock(sim, 'madera')).toBe(started('madera') + load)
  })
})

describe('construir', () => {
  it('se paga al empezar, cierra el suelo al llegar el primero y al acabar da sitio', () => {
    const { sim, units } = settle(2)
    const room = sim.economy.players[0]!.room
    sim.order({ kind: 'build', player: 0, units, type: 'casa', x: 30, y: 20, later: false })
    run(sim, 0.1)
    expect(stock(sim, 'madera')).toBe(started('madera') - BUILDING_COST.casa[kindOf('madera')]!)
    expect(sim.grid.blocked[21 * 48 + 31]).toBe(0)
    run(sim, 6)
    expect(last(sim).solid).toBe(true)
    expect(sim.grid.blocked[21 * 48 + 31]).toBeTruthy()
    run(sim, 12)
    expect(last(sim).done).toBe(true)
    expect(sim.economy.players[0]!.room).toBe(room + BUILDINGS.casa.plazas!)
  })

  it('entre varios se acaba antes', () => {
    const time = (villagers: number) => {
      const { sim, units } = settle(villagers)
      rich(sim)
      sim.order({ kind: 'build', player: 0, units, type: 'cuartel', x: 27, y: 24, later: false })
      let seconds = 0
      while (!last(sim)?.done || seconds === 0) {
        run(sim, 1)
        if (++seconds > 100) throw new Error('No acaba nunca')
      }
      return seconds
    }
    const alone = time(1)
    const four = time(4)
    expect(four).toBeLessThan(alone * 0.5)
    expect(four).toBeGreaterThan(alone * 0.2)
  })

  it('al acabar, cada uno vuelve a lo que hacía', () => {
    const { sim, units } = settle(2, flatMap(48, [], [['oro', 12, 28, 400]], BASE))
    sim.order({ kind: 'gather', player: 0, units, node: 0 })
    run(sim, 6)
    sim.order({ kind: 'build', player: 0, units, type: 'casa', x: 30, y: 26, later: false })
    run(sim, 35)
    expect(last(sim).done).toBe(true)
    expect(units.map((id) => sim.units.data.Job.target[id])).toEqual([0, 0])
    expect(units.map((id) => task(sim, id))).toEqual([Task.Gather, Task.Gather])
  })

  it('quien levanta un almacén junto al bosque empieza a talar', () => {
    const { sim, units } = settle(1, flatMap(48, [], [['madera', 36, 36, 100], ['madera', 37, 36, 100]], BASE))
    sim.order({ kind: 'build', player: 0, units, type: 'almacen', x: 32, y: 34, later: false })
    run(sim, 55)
    expect(task(sim, units[0]!)).toBe(Task.Gather)
    expect(stock(sim, 'madera')).toBeGreaterThan(started('madera') - BUILDING_COST.almacen[kindOf('madera')]!)
  })

  it('las obras puestas en fila se levantan una tras otra', () => {
    const { sim, units } = settle(2)
    rich(sim)
    for (const x of [26, 30, 34]) sim.order({ kind: 'build', player: 0, units, type: 'casa', x, y: 26, later: true })
    run(sim, 60)
    expect(buildings(sim).map(({ done }) => done)).toEqual([true, true, true, true])
    expect(units.map((id) => task(sim, id))).toEqual([Task.None, Task.None])
  })

  it('quien tiene encargada otra obra va a ella aunque esté lejos; si no, vuelve a lo suyo', () => {
    const later = (ordered: boolean) => {
      const { sim, units } = settle(2, flatMap(64, [], [['oro', 26, 14, 400]], BASE))
      rich(sim)
      const [builder, miner] = units as [number, number]
      sim.order({ kind: 'gather', player: 0, units, node: 0 })
      run(sim, 5)
      sim.order({ kind: 'build', player: 0, units: [builder], type: 'casa', x: 26, y: 26, later: true })
      run(sim, 1)
      sim.order({ kind: 'build', player: 0, units: ordered ? [builder] : [miner], type: 'casa', x: 54, y: 54, later: ordered })
      if (!ordered) sim.order({ kind: 'gather', player: 0, units: [miner], node: 0 })
      run(sim, 70)
      return { sim, builder, far: last(sim) }
    }
    const promised = later(true)
    expect(promised.far.done).toBe(true)
    expect(task(promised.sim, promised.builder)).toBe(Task.Gather)
    const free = later(false)
    expect(free.far.done).toBe(false)
    expect(task(free.sim, free.builder)).toBe(Task.Gather)
  })

  it('quien está dentro de una obra sale al empezar, aunque estuviera quieto', () => {
    const { sim, units } = settle(1)
    const soldiers = sim.spawn(0, squad(12, 'soldado', 'jinete'), 31.5, 27.5)
    sim.order({ kind: 'build', player: 0, units, type: 'cuartel', x: 29, y: 25, later: false })
    run(sim, 20)
    expect(last(sim).solid).toBe(true)
    expect(anyInsideWall(sim)).toBe(false)
    expect(soldiers.every((id) => !sim.grid.blocked[Math.floor(position(sim, id).y) * 48 + Math.floor(position(sim, id).x)])).toBe(true)
    expect(soldiers.some((id) => sim.units.isMoving(id))).toBe(false)
  })

  it('un grupo que cruza rodea lo que se levanta en su camino', () => {
    const { sim, units } = settle(1, flatMap(60, [[0, 40, 20, 40], [30, 40, 59, 40]], [], BASE))
    rich(sim)
    const army = sim.spawn(0, squad(30, 'soldado'), 25, 34)
    sim.order({ kind: 'move', player: 0, units: army, x: 25, y: 52 })
    sim.order({ kind: 'build', player: 0, units, type: 'casa', x: 24, y: 38, later: false })
    run(sim, 60)
    expect(last(sim).done).toBe(true)
    expect(army.every((id) => position(sim, id).y > 42)).toBe(true)
  })

  it('una obra cancelada devuelve lo pagado y deja pasar otra vez', () => {
    const { sim, units } = settle(1)
    sim.order({ kind: 'build', player: 0, units, type: 'casa', x: 30, y: 20, later: false })
    run(sim, 1)
    sim.order({ kind: 'demolish', player: 0, building: last(sim).id })
    run(sim, 1)
    expect(stock(sim, 'madera')).toBe(started('madera'))
    expect(buildings(sim)).toHaveLength(1)
    expect(task(sim, units[0]!)).toBe(Task.None)
  })

  it('no se puede construir encima de nada, pegado a otro edificio ni cerrando un paso', () => {
    const { sim } = settle(1, flatMap(48, [[0, 32, 20, 32], [24, 32, 47, 32]], [['madera', 40, 10, 100]], BASE))
    const problem = (x: number, y: number, type: keyof typeof BUILDINGS = 'casa') => sim.economy.site(0, type, x, y).problem
    expect(problem(30, 20)).toBeNull()
    expect(problem(0, 20)).toBe('fuera')
    expect(problem(39, 9)).toBe('ocupado')
    expect(problem(21, 21)).toBe('ocupado')
    expect(problem(23, 20)).toBe('pegado')
    expect(problem(24, 20)).toBeNull()
    // Los cultivos se pisan: pueden ir pegados.
    expect(problem(23, 20, 'cultivo')).toBeNull()
    // El hueco del muro tiene tres casillas, justo las de una casa.
    expect(problem(21, 31)).toBe('paso')
  })

  it('los huecos pequeños que quedarían encerrados se cierran con el edificio', () => {
    // Un rincón de tres casillas entre rocas, con la boca hacia el norte.
    const { sim, units } = settle(1, flatMap(48, [[29, 30, 29, 34], [31, 30, 31, 34], [29, 34, 31, 34]], [], BASE))
    const site = sim.economy.site(0, 'casa', 29, 27)
    expect(site).toEqual({ problem: null, pockets: [30, 31, 32, 33].map((y) => y * 48 + 30) })
    const [inside] = sim.spawn(0, ['soldado'], 30.5, 32.5)
    sim.order({ kind: 'build', player: 0, units, type: 'casa', x: 29, y: 27, later: false })
    run(sim, 30)
    expect(last(sim).done).toBe(true)
    // El soldado que estaba en el rincón sale cruzando la obra y rodea las rocas hasta el otro lado.
    const { x, y } = position(sim, inside!)
    expect(x).toBeCloseTo(28.5, 0)
    expect(y).toBeCloseTo(32.5, 0)
    expect(anyInsideWall(sim)).toBe(false)
  })
})

describe('cultivos', () => {
  it('los trabaja un aldeano cada uno y no se agotan', () => {
    const { sim, units } = settle(3)
    rich(sim)
    sim.order({ kind: 'build', player: 0, units, type: 'cultivo', x: 24, y: 20, later: false })
    sim.order({ kind: 'build', player: 0, units, type: 'cultivo', x: 24, y: 23, later: true })
    run(sim, 20)
    const farmers = buildings(sim).filter(({ type }) => type === 'cultivo').map(({ farmer }) => farmer)
    expect(farmers.every((id) => units.includes(id))).toBe(true)
    expect(new Set(farmers).size).toBe(2)
    const before = stock(sim, 'comida')
    run(sim, 120)
    const each = (stock(sim, 'comida') - before) / 2
    expect(each).toBeGreaterThan(BUILDINGS.cultivo.cosecha! * 120 * 0.6)
    expect(each).toBeLessThanOrEqual(BUILDINGS.cultivo.cosecha! * 120 + LOAD)
    // Si el agricultor se va, otro puede ocupar su sitio.
    sim.order({ kind: 'stop', player: 0, units: [farmers[0]!] })
    run(sim, 0.1)
    expect(buildings(sim)[1]!.farmer).toBe(-1)
  })

  it('casan justo alrededor de un centro urbano, dos por lado, y de un molino, uno', () => {
    const around = (side: number) => plotsAround({ x: 10, y: 10, side }).map(({ x, y }) => [x, y])
    expect(around(BUILDINGS.centro.lado).slice(0, 8)).toEqual([[10, 7], [13, 7], [7, 10], [16, 10], [7, 13], [16, 13], [10, 16], [13, 16]])
    expect(around(BUILDINGS.centro.lado).slice(8)).toEqual([[7, 7], [16, 7], [7, 16], [16, 16]])
    expect(around(BUILDINGS.molino.lado)).toHaveLength(8)
    // Con cinco casillas, las de los centros de antes, no hay manera.
    expect(around(5)).toEqual([])
  })

  it.each(MAP_TYPES)('en %s, los doce del centro urbano caben desde el principio en cualquier base', (tipo) => {
    for (const semilla of ['corro', 'huerta', 'siega']) {
      const map = generateMap(normalizeSettings({ semilla, tipo, tamano: 'pequeno', jugadores: 4 }))
      const sim = simulate(map)
      for (const base of map.bases) {
        const center = sim.economy.buildings.get(sim.found('centro', base.jugador, base.x, base.y))!
        expect(center).toMatchObject(seatOf(base))
        for (const { x, y } of plotsAround(center)) {
          expect(sim.economy.site(base.jugador, 'cultivo', x, y).problem, `${semilla}, base ${base.jugador}, en ${x - base.x},${y - base.y}`).toBeNull()
          sim.economy.found('cultivo', base.jugador, x, y)
        }
      }
    }
  })

  it('con el centro urbano rodeado del todo, nadie se estorba y los aldeanos nuevos salen igual', () => {
    const { sim, center, units } = settle(12)
    rich(sim)
    sim.economy.found('casa', 0, 34, 20)
    const fields = plotsAround(sim.economy.buildings.get(center)!).map(({ x, y }) => sim.economy.found('cultivo', 0, x, y).id)
    fields.forEach((building, k) => sim.order({ kind: 'work', player: 0, units: [units[k]!], building }))
    run(sim, 20)
    const before = stock(sim, 'comida')
    run(sim, 180)
    expect(stock(sim, 'comida') - before).toBeGreaterThan(BUILDINGS.cultivo.cosecha! * 180 * 12 * 0.75)
    sim.order({ kind: 'rally', player: 0, building: center, x: 20, y: 38 })
    sim.order({ kind: 'train', player: 0, building: center, unit: 'aldeano' })
    run(sim, 40)
    const newest = sim.units.all.find((id) => !units.includes(id))!
    expect(position(sim, newest).y).toBeGreaterThan(35)
  })
})

describe('entrenar y pasar de edad', () => {
  it('cobra al pedirla, tarda lo suyo y sale al lado del edificio', () => {
    const { sim, center } = settle(1)
    sim.order({ kind: 'train', player: 0, building: center, unit: 'aldeano' })
    run(sim, 1)
    expect(stock(sim, 'comida')).toBe(started('comida') - UNIT_COST[0]![0]!)
    expect(sim.economy.players[0]!.population).toBe(2)
    expect(sim.units.all).toHaveLength(1)
    run(sim, 15)
    expect(sim.units.all).toHaveLength(2)
    expect(sim.economy.players[0]!.population).toBe(2)
    expect(anyInsideWall(sim)).toBe(false)
  })

  it('sin sitio en las casas espera, y al cancelar devuelve lo pagado', () => {
    const { sim, center } = settle(BUILDINGS.centro.plazas!)
    rich(sim)
    sim.order({ kind: 'train', player: 0, building: center, unit: 'aldeano' })
    run(sim, 30)
    expect(sim.units.all).toHaveLength(10)
    sim.found('casa', 0, 30, 30)
    run(sim, 15)
    expect(sim.units.all).toHaveLength(11)
    const before = stock(sim, 'comida')
    for (let k = 0; k < 3; k++) sim.order({ kind: 'train', player: 0, building: center, unit: 'aldeano' })
    run(sim, 3)
    for (let k = 0; k < 3; k++) sim.order({ kind: 'cancel', player: 0, building: center, slot: 0 })
    run(sim, 1)
    expect(stock(sim, 'comida')).toBe(before)
    expect(sim.economy.players[0]!.population).toBe(11)
  })

  it('el punto de reunión manda a los aldeanos nuevos a trabajar', () => {
    const { sim, center } = settle(1, flatMap(48, [], [['madera', 30, 28, 100]], BASE))
    sim.order({ kind: 'rally', player: 0, building: center, x: 30.5, y: 28.5 })
    sim.order({ kind: 'train', player: 0, building: center, unit: 'aldeano' })
    run(sim, 22)
    expect(task(sim, sim.units.all.at(-1)!)).toBe(Task.Gather)
    sim.order({ kind: 'rally', player: 0, building: center, x: 10, y: 35 })
    sim.order({ kind: 'train', player: 0, building: center, unit: 'aldeano' })
    run(sim, 30)
    const { x, y } = position(sim, sim.units.all.at(-1)!)
    expect(Math.hypot(x - 10, y - 35)).toBeLessThan(1.5)
  })

  it('cada edad desbloquea edificios y unidades', () => {
    const { sim, center, units } = settle(2)
    rich(sim)
    sim.order({ kind: 'build', player: 0, units, type: 'galeria', x: 30, y: 20, later: false })
    run(sim, 1)
    expect(buildings(sim)).toHaveLength(1)
    sim.order({ kind: 'advance', player: 0, building: center })
    // Pedirlo dos veces no cobra dos veces.
    sim.order({ kind: 'advance', player: 0, building: center })
    run(sim, 1)
    expect(stock(sim, 'comida')).toBe(5000 - AGES[1]!.coste.comida!)
    run(sim, AGES[1]!.tiempo)
    expect(sim.economy.players[0]!.age).toBe(1)
    sim.order({ kind: 'build', player: 0, units, type: 'galeria', x: 30, y: 20, later: false })
    run(sim, 40)
    expect(last(sim)).toMatchObject({ type: 'galeria', done: true })
    sim.order({ kind: 'train', player: 0, building: last(sim).id, unit: 'arquero' })
    run(sim, 16)
    expect(sim.units.data.Unit.type[sim.units.all.at(-1)!]).toBe(UNIT_TYPES.indexOf('arquero'))
  })

  it('nadie manda en los edificios ni en los aldeanos de otro', () => {
    const { sim, center, units } = settle(1, flatMap(48, [], [['madera', 30, 28, 100]], [...BASE, { x: 40, y: 40 }]))
    sim.order({ kind: 'train', player: 1, building: center, unit: 'aldeano' })
    sim.order({ kind: 'demolish', player: 1, building: center })
    sim.order({ kind: 'gather', player: 1, units, node: 0 })
    sim.order({ kind: 'build', player: 1, units, type: 'casa', x: 30, y: 20, later: false })
    run(sim, 1)
    expect(buildings(sim)).toHaveLength(1)
    expect(buildings(sim)[0]!.queue).toEqual([])
    expect(task(sim, units[0]!)).toBe(Task.None)
    expect(sim.economy.players[1]!.stock).toEqual([...bagOf(START.reserva)])
  })
})

it('una partida entera se repite igual, aunque las rutas tarden más o menos', () => {
  const map = generateMap(normalizeSettings({ semilla: 'eco', tipo: 'bosque', tamano: 'pequeno', jugadores: 2 }))
  const base = map.bases[0]!
  const play = (paths: (grid: WalkGrid) => PathSource) => {
    const sim = new Simulation(map, paths)
    const center = sim.found('centro', 0, base.x, base.y)
    const villagers = sim.spawn(0, squad(12, 'aldeano'), base.x + 0.5, base.y + 4.5)
    const army = sim.spawn(0, squad(20, 'soldado'), base.x + 0.5, base.y + 8)
    rich(sim)
    const near = (kind: ResourceId) => {
      const { x, y } = map.nodes
      const far = (k: number) => Math.hypot(x[k]! - base.x, y[k]! - base.y)
      return [...x.keys()].filter((k) => map.nodes.kind[k] === kindOf(kind)).sort((a, b) => far(a) - far(b))[0]!
    }
    const hashes: string[] = []
    for (let tick = 0; tick < 1600; tick++) {
      if (tick === 2) sim.order({ kind: 'gather', player: 0, units: villagers.slice(0, 6), node: near('madera') })
      if (tick === 2) sim.order({ kind: 'gather', player: 0, units: villagers.slice(6), node: near('comida') })
      if (tick === 30) sim.order({ kind: 'train', player: 0, building: center, unit: 'aldeano' })
      if (tick === 200) {
        for (let r = 5; r < 9; r++) for (let dx = -r; dx <= r; dx++) sim.order({ kind: 'build', player: 0, units: villagers.slice(0, 5), type: r % 2 ? 'casa' : 'cuartel', x: base.x + dx, y: base.y + r, later: true })
      }
      if (tick === 260) sim.order({ kind: 'move', player: 0, units: army, x: map.bases[1]!.x, y: map.bases[1]!.y })
      for (let tries = 0; !sim.ready; tries++) if (tries > 50) throw new Error('Una ruta no llega nunca')
      sim.step()
      if (tick % 200 === 199) hashes.push(sim.hash())
    }
    expect(buildings(sim).length).toBeGreaterThan(2)
    return hashes
  }
  const instant = play((grid) => new InstantPaths(grid))
  expect(new Set(instant).size).toBe(instant.length)
  expect(play((grid) => new SlowPaths(grid))).toEqual(instant)
}, 60_000)
