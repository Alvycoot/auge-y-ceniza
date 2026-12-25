import { describe, expect, it } from 'vitest'
import type { Building } from '../../src/sim/economy/buildings.ts'
import { LOAD } from '../../src/sim/economy/rules.ts'
import { generateMap } from '../../src/sim/map/generate.ts'
import { normalizeSettings } from '../../src/sim/map/settings.ts'
import { RESOURCES, type ResourceId } from '../../src/sim/map/types.ts'
import { Simulation, type Command, type Rules } from '../../src/sim/simulation.ts'
import { Task, type UnitType } from '../../src/sim/units.ts'
import { flatMap, position, run, simulate, SlowPaths, squad } from './ayudas.ts'
import { compare } from './comparar.ts'

const BASE = [{ x: 20, y: 20 }]
const kindOf = (id: ResourceId) => RESOURCES.indexOf(id)
const last = (sim: Simulation): Building => [...sim.economy.buildings.all].at(-1)!
const task = (sim: Simulation, id: number) => sim.units.data.Job.task[id]
const away = (sim: Simulation, id: number, x: number, y: number) => {
  const at = position(sim, id)
  return Math.hypot(at.x - x, at.y - y)
}

/** Un campo de 80 casillas, con los muros que se digan. */
const field = (...walls: [number, number, number, number][]) => simulate(flatMap(80, walls, [], [...BASE, { x: 70, y: 70 }]))

/** Un pueblo con aldeanos junto al centro urbano, un árbol a cada lado y oro al sur. */
function village(villagers = 1) {
  const sim = simulate(flatMap(64, [], [['madera', 10, 30, 100], ['madera', 11, 30, 100], ['oro', 20, 40, 400], ['piedra', 34, 30, 350]], BASE))
  const center = sim.found('centro', 0, 20, 20)
  const units = sim.spawn(0, squad(villagers, 'aldeano'), 20.5, 25)
  sim.economy.players[0]!.stock.fill(5000)
  return { sim, center, units, id: units[0]! }
}

type Loose<C> = C extends { player: number; units: number[] } ? Omit<C, 'player' | 'units' | 'later'> : never
/** Da varias órdenes seguidas: la primera sin mayúsculas y las demás con ellas. */
function chain(sim: Simulation, units: number[], ...orders: Loose<Command>[]): void {
  orders.forEach((order, k) => sim.order({ ...order, player: 0, units, later: k > 0 } as Command))
}

/** El orden en el que alguien pasa por unos sitios, y lo cerca que ha llegado a estar de cada uno. En un grupo cada cual tiene su hueco. */
function follow(sim: Simulation, id: number, places: [number, number][], seconds: number, reach = 1.5) {
  const seen: number[] = []
  const nearest = places.map(() => Infinity)
  run(sim, seconds, () => {
    for (const [k, [x, y]] of places.entries()) {
      const far = away(sim, id, x, y)
      nearest[k] = Math.min(nearest[k]!, far)
      if (far < reach && !seen.includes(k)) seen.push(k)
    }
  })
  return { seen, nearest }
}

describe('ir a varios sitios', () => {
  const PLACES: [number, number][] = [[40, 12], [60, 30], [30, 40]]
  const moves = PLACES.map(([x, y]) => ({ kind: 'move', x, y }) as const)

  it('pasa por los tres puntos en el orden en el que se pulsaron y se para en el último', () => {
    const sim = field()
    const [id] = sim.spawn(0, ['soldado'], 20, 30)
    chain(sim, [id!], ...moves)
    const { seen, nearest } = follow(sim, id!, PLACES, 60)
    expect(seen).toEqual([0, 1, 2])
    for (const far of nearest) expect(far).toBeLessThan(0.9)
    expect(away(sim, id!, 30, 40)).toBeLessThan(0.2)
    expect(sim.units.isMoving(id!)).toBe(false)
    expect(sim.squadsOf([id!])).toEqual([])
  })

  it('quien no tiene nada que hacer empieza con la primera, aunque se diera ya con mayúsculas', () => {
    const sim = field()
    const [id] = sim.spawn(0, ['soldado'], 20, 30)
    for (const move of moves) sim.order({ ...move, player: 0, units: [id!], later: true })
    run(sim, 0.5)
    expect(sim.units.isMoving(id!)).toBe(true)
    expect(follow(sim, id!, PLACES, 60).seen).toEqual([0, 1, 2])
  })

  it('dobla las esquinas sin pararse', () => {
    const sim = field()
    const units = sim.spawn(0, squad(12, 'soldado'), 20, 30)
    chain(sim, units, ...moves)
    run(sim, 3)
    let slowest = Infinity
    // Hasta poco antes de llegar al último punto.
    while (units.some((id) => away(sim, id, 30, 40) > 14)) {
      sim.step()
      slowest = Math.min(slowest, units.reduce((sum, id) => sum + sim.units.data.Speed.now[id]!, 0) / units.length)
      if (sim.tick > 2000) throw new Error('No llegan nunca')
    }
    expect(slowest).toBeGreaterThan(1)
  })

  it('una orden normal borra las que quedaban, y parar también', () => {
    for (const plain of [{ kind: 'move', x: 20, y: 60 }, { kind: 'stop' }] as const) {
      const sim = field()
      const [id] = sim.spawn(0, ['soldado'], 20, 30)
      chain(sim, [id!], ...moves)
      run(sim, 4)
      sim.order({ ...plain, player: 0, units: [id!] })
      const { seen } = follow(sim, id!, PLACES, 40)
      expect(seen).toEqual([])
      if (plain.kind === 'move') expect(away(sim, id!, 20, 60)).toBeLessThan(0.2)
      else expect(away(sim, id!, 20, 30)).toBeLessThan(13)
    }
  })

  it('el grupo va junto: pasan todos por todos los puntos, y llegan a la vez', () => {
    const sim = field([38, 18, 48, 20])
    const units = sim.spawn(0, squad(30, 'soldado', 'arquero', 'jinete'), 20, 30)
    chain(sim, units, ...moves)
    const passed = new Map(units.map((id) => [id, new Set<number>()]))
    let first = 0
    let all = 0
    run(sim, 90, () => {
      for (const id of units) for (const [k, [x, y]] of PLACES.entries()) if (away(sim, id, x, y) < 7) passed.get(id)!.add(k)
      const there = units.filter((id) => away(sim, id, 30, 40) < 6 && passed.get(id)!.size === 3).length
      if (there > 0) first ||= sim.tick
      if (there === units.length) all ||= sim.tick
    })
    for (const id of units) expect([...passed.get(id)!].sort(), `la unidad ${id}`).toEqual([0, 1, 2])
    expect(all).toBeGreaterThan(0)
    expect((all - first) / 20).toBeLessThan(8)
    expect(sim.squadsOf(units)).toEqual([])
  })

  it('a quien está muy lejos no se le espera, pero también pasa por los puntos', () => {
    const sim = field()
    const near = sim.spawn(0, squad(6, 'soldado'), 34, 12)
    const [far] = sim.spawn(0, ['soldado'], 8, 70)
    sim.order({ kind: 'move', player: 0, units: [...near, far!], x: 40, y: 12 })
    sim.order({ kind: 'move', player: 0, units: [...near, far!], x: 60, y: 30, later: true })
    run(sim, 18)
    // Los de cerca ya están llegando al segundo punto cuando el otro ni ha pasado por el primero.
    expect(near.every((id) => away(sim, id, 60, 30) < 6)).toBe(true)
    const { seen } = follow(sim, far!, [[40, 12], [60, 30]], 60, 3)
    expect(seen).toEqual([0, 1])
  })

  it('se le puede sumar una orden a solo una parte del grupo', () => {
    const sim = field()
    const units = sim.spawn(0, squad(6, 'soldado'), 20, 30)
    sim.order({ kind: 'move', player: 0, units, x: 40, y: 30 })
    run(sim, 1)
    const some = units.slice(0, 2)
    sim.order({ kind: 'move', player: 0, units: some, x: 60, y: 30, later: true })
    run(sim, 40)
    for (const id of units) expect(away(sim, id, some.includes(id) ? 60 : 40, 30)).toBeLessThan(2)
  })

  it('si se corta un camino a mitad, llega igual por otro sitio', () => {
    const sim = field([40, 0, 40, 60])
    const [id] = sim.spawn(0, ['soldado'], 30, 50)
    chain(sim, [id!], { kind: 'move', x: 50, y: 50 }, { kind: 'move', x: 30, y: 40 })
    expect(follow(sim, id!, [[50, 50], [30, 40]], 60).seen).toEqual([0, 1])
  })
})

describe('órdenes en fila de los aldeanos', () => {
  it('va a dos puntos y después se queda recogiendo, que es lo último', () => {
    const { sim, id } = village()
    chain(sim, [id], { kind: 'move', x: 34, y: 14 }, { kind: 'move', x: 44, y: 24 }, { kind: 'gather', node: 3 })
    const { seen } = follow(sim, id, [[34, 14], [44, 24], [34.5, 30.5]], 90)
    expect(seen).toEqual([0, 1, 2])
    expect(task(sim, id)).toBe(Task.Gather)
    expect(sim.units.data.Job.target[id]).toBe(3)
    // No es un solo viaje: sigue.
    const before = sim.economy.players[0]!.stock[kindOf('piedra')]!
    run(sim, 90)
    expect(sim.economy.players[0]!.stock[kindOf('piedra')]).toBeGreaterThanOrEqual(before + LOAD * 2)
  })

  it('con algo detrás, recoger dura un viaje: llena la carga, la deja y pasa a lo siguiente', () => {
    const { sim, id } = village()
    chain(sim, [id], { kind: 'gather', node: 0 }, { kind: 'gather', node: 2 }, { kind: 'move', x: 50, y: 50 })
    run(sim, 150)
    expect(sim.economy.players[0]!.stock).toEqual(RESOURCES.map((kind) => 5000 + (kind === 'madera' || kind === 'oro' ? LOAD : 0)))
    expect(away(sim, id, 50, 50)).toBeLessThan(0.3)
    expect(task(sim, id)).toBe(Task.None)
  })

  it('si ya iba cargado de lo mismo, deja lo que lleva y aun así hace su viaje', () => {
    const { sim, id } = village()
    const { load, kind } = sim.units.data.Job
    load[id] = LOAD
    kind[id] = kindOf('madera')
    chain(sim, [id], { kind: 'gather', node: 0 }, { kind: 'move', x: 50, y: 50 })
    run(sim, 100)
    expect(sim.economy.players[0]!.stock[kindOf('madera')]).toBe(5000 + LOAD * 2)
    expect(away(sim, id, 50, 50)).toBeLessThan(0.3)
  })

  it('deja la carga donde se le diga antes de seguir', () => {
    const { sim, center, id } = village()
    const { load, kind } = sim.units.data.Job
    load[id] = 7
    kind[id] = kindOf('oro')
    chain(sim, [id], { kind: 'move', x: 40, y: 20 }, { kind: 'work', building: center }, { kind: 'move', x: 20, y: 50 })
    const { seen } = follow(sim, id, [[40, 20], [20, 50]], 60)
    expect(seen).toEqual([0, 1])
    expect(sim.economy.players[0]!.stock[kindOf('oro')]).toBe(5007)
    expect(load[id]).toBe(0)
  })

  it('un recurso agotado cuando le llega el turno se cambia por otro igual que haya cerca', () => {
    const { sim, id } = village()
    chain(sim, [id], { kind: 'move', x: 40, y: 20 }, { kind: 'gather', node: 0 })
    run(sim, 1)
    sim.economy.nodes.left[0] = 1
    sim.economy.nodes.take(0)
    run(sim, 40)
    expect(task(sim, id)).toBe(Task.Gather)
    expect(sim.units.data.Job.target[id]).toBe(1)
  })

  it('quien ya está trabajando deja el trabajo y va, sin esperar a nada', () => {
    const { sim, id } = village()
    sim.order({ kind: 'gather', player: 0, units: [id], node: 0 })
    run(sim, 14)
    expect(sim.units.data.Job.busy[id]).toBe(1)
    sim.order({ kind: 'move', player: 0, units: [id], x: 40, y: 40, later: true })
    run(sim, 1)
    expect(task(sim, id)).toBe(Task.None)
    expect(sim.units.isMoving(id)).toBe(true)
  })

  it('mezcla puntos y obras, y la obra ya pagada espera su turno', () => {
    const { sim, id } = village()
    sim.order({ kind: 'move', player: 0, units: [id], x: 44, y: 20 })
    sim.order({ kind: 'build', player: 0, units: [id], type: 'casa', x: 30, y: 44, later: true })
    sim.order({ kind: 'move', player: 0, units: [id], x: 50, y: 50, later: true })
    run(sim, 1)
    expect(last(sim)).toMatchObject({ type: 'casa', solid: false })
    expect(sim.economy.players[0]!.stock[kindOf('madera')]).toBeLessThan(5000)
    const { seen } = follow(sim, id, [[44, 20], [50, 50]], 80)
    expect(seen).toEqual([0, 1])
    expect(last(sim).done).toBe(true)
  })

  it('tras varias obras seguidas vuelve a lo que hacía; con un paseo en medio, ya no', () => {
    const { sim, units } = village(2)
    const [walker, builder] = units as [number, number]
    sim.order({ kind: 'gather', player: 0, units, node: 0 })
    run(sim, 14)
    sim.order({ kind: 'build', player: 0, units: [builder], type: 'casa', x: 26, y: 26, later: true })
    sim.order({ kind: 'build', player: 0, units: [builder], type: 'casa', x: 52, y: 52, later: true })
    sim.order({ kind: 'build', player: 0, units: [walker], type: 'casa', x: 30, y: 8, later: true })
    sim.order({ kind: 'move', player: 0, units: [walker], x: 50, y: 10, later: true })
    run(sim, 120)
    expect([...sim.economy.buildings.all].every(({ done }) => done)).toBe(true)
    expect(task(sim, builder)).toBe(Task.Gather)
    expect(sim.units.data.Job.target[builder]).toBeLessThan(2)
    expect(task(sim, walker)).toBe(Task.None)
    expect(away(sim, walker, 50, 10)).toBeLessThan(0.3)
  })

  it('se salta una obra que ya le han terminado otros, y no se queda parado', () => {
    const { sim, units } = village(4)
    const [id, ...others] = units as [number, ...number[]]
    sim.order({ kind: 'gather', player: 0, units: [id], node: 0 })
    run(sim, 14)
    sim.order({ kind: 'build', player: 0, units: [id], type: 'cuartel', x: 4, y: 40, later: true })
    sim.order({ kind: 'build', player: 0, units: [id], type: 'casa', x: 28, y: 26, later: true })
    run(sim, 0.1)
    sim.order({ kind: 'work', player: 0, units: others, building: last(sim).id })
    run(sim, 100)
    expect([...sim.economy.buildings.all].every(({ done }) => done)).toBe(true)
    expect(task(sim, id)).toBe(Task.Gather)
    // Al volver a la madera no ha pasado por la casa.
    expect(sim.squadsOf(units)).toEqual([])
  })
})

describe('atacar en fila', () => {
  /** Unos soldados y tres rivales que no se defienden, separados. */
  function targets() {
    const sim = field()
    const army = sim.spawn(0, squad(8, 'soldado'), 20, 40)
    const foes = [[34, 40], [46, 40], [46, 54]].map(([x, y]) => sim.spawn(1, ['carreta'], x!, y!)[0]!)
    return { sim, army, foes }
  }

  it('derriban a sus rivales en el orden en el que se señalaron', () => {
    const { sim, army, foes } = targets()
    const order = [foes[1]!, foes[2]!, foes[0]!]
    chain(sim, army, ...order.map((foe) => ({ kind: 'attack', foe }) as const))
    const fallen: number[] = []
    run(sim, 90, () => fallen.push(...sim.events.flatMap((event) => (event.kind === 'died' ? [event.unit] : []))))
    expect(fallen).toEqual(order)
    expect(sim.squadsOf(army)).toEqual([])
  })

  it('si uno cae antes de tiempo se lo saltan, y nadie va a por quien herede su número', () => {
    const { sim, army, foes } = targets()
    chain(sim, army, { kind: 'move', x: 24, y: 60 }, { kind: 'attack', foe: foes[0]! }, { kind: 'move', x: 60, y: 60 })
    run(sim, 1)
    sim.remove(foes[0]!)
    expect(sim.spawn(1, ['carreta'], 8, 60)).toEqual([foes[0]])
    run(sim, 60)
    expect(sim.units.has(foes[0]!)).toBe(true)
    expect(army.every((id) => away(sim, id, 60, 60) < 4)).toBe(true)
  })

  it('un edificio y después otro', () => {
    const sim = field()
    const army = sim.spawn(0, squad(12, 'soldado'), 20, 40)
    const [far, near] = [sim.found('casa', 1, 60, 40), sim.found('casa', 1, 40, 40)]
    for (const id of [far, near]) sim.economy.buildings.get(id)!.health = 40
    chain(sim, army, { kind: 'attack', foe: -far }, { kind: 'attack', foe: -near })
    const razed: number[] = []
    run(sim, 90, () => razed.push(...sim.events.flatMap((event) => (event.kind === 'razed' ? [event.building] : []))))
    expect(razed).toEqual([far, near])
  })

  it('al avanzar atacando nadie sigue mientras queda pelea en el punto', () => {
    const sim = field()
    const army = sim.spawn(0, squad(14, 'soldado'), 20, 40)
    const foes = sim.spawn(1, squad(6, 'soldado'), 42, 40, { x: -1, y: 0 })
    chain(sim, army, { kind: 'assault', x: 40, y: 40 }, { kind: 'move', x: 64, y: 40 })
    let ahead = false
    for (let k = 0; k < 1200 && foes.some((id) => sim.units.has(id)); k++) {
      sim.step()
      ahead ||= army.some((id) => sim.units.has(id) && position(sim, id).x > 52)
    }
    expect(foes.some((id) => sim.units.has(id))).toBe(false)
    expect(ahead).toBe(false)
    run(sim, 40)
    const left = army.filter((id) => sim.units.has(id))
    expect(left.length).toBeGreaterThan(5)
    expect(left.every((id) => away(sim, id, 64, 40) < 4)).toBe(true)
  })

  it('quien solo anda no se entretiene en los puntos con los rivales que haya cerca', () => {
    const sim = field()
    const army = sim.spawn(0, squad(6, 'jinete'), 20, 40)
    sim.spawn(1, squad(2, 'carreta'), 40, 44)
    chain(sim, army, { kind: 'move', x: 40, y: 40 }, { kind: 'move', x: 60, y: 40 })
    run(sim, 16)
    expect(army.every((id) => away(sim, id, 60, 40) < 3)).toBe(true)
    expect(sim.units.all).toHaveLength(8)
  })
})

describe('lo que se enseña de las órdenes en fila', () => {
  it('cuenta también las que esperan, con el tiempo parado', () => {
    const { sim, units, center } = village(3)
    const [a, b, c] = units as [number, number, number]
    sim.order({ kind: 'move', player: 0, units: [a, b], x: 40, y: 20 })
    const kinds = (id: number) => sim.squadsOf([id]).map(({ doing, pending, chained }) => [chained, doing.kind, ...pending.map(({ kind }) => kind)])
    expect(kinds(a)).toEqual([[false, 'move']])
    run(sim, 1)
    expect(kinds(a)).toEqual([[false, 'move']])
    sim.order({ kind: 'gather', player: 0, units: [a, c], node: 0, later: true })
    sim.order({ kind: 'work', player: 0, units: [a, c], building: center, later: true })
    sim.order({ kind: 'build', player: 0, units: [c], type: 'casa', x: 40, y: 40, later: true })
    sim.order({ kind: 'stop', player: 0, units: [b] })
    expect(kinds(a)).toEqual([[true, 'move', 'gather', 'work']])
    expect(kinds(b)).toEqual([])
    expect(kinds(c)).toEqual([[true, 'gather', 'work', 'work']])
    expect(sim.squadsOf([c])[0]!.pending.at(-1)).toMatchObject({ x: 41.5, y: 41.5, side: 3 })
    // Mirar no cambia nada: al dar el paso queda lo mismo que se había enseñado.
    sim.step()
    expect(kinds(a)).toEqual([[true, 'move', 'gather', 'work']])
    expect(kinds(b)).toEqual([])
    expect(kinds(c)).toEqual([[true, 'gather', 'work', 'work']])
  })

  it('cada parada conserva su número aunque se cumplan o se salten las de antes', () => {
    const sim = field()
    const [id] = sim.spawn(0, ['soldado'], 20, 30)
    const [foe] = sim.spawn(1, ['carreta'], 34, 40)
    const turns = () => sim.squadsOf([id!]).flatMap(({ doing, pending }) => [doing, ...pending].map(({ kind, turn }) => `${turn} ${kind}`))
    chain(sim, [id!], { kind: 'move', x: 24, y: 30 }, { kind: 'attack', foe: foe! }, { kind: 'move', x: 40, y: 30 }, { kind: 'move', x: 50, y: 30 })
    run(sim, 0.1)
    expect(turns()).toEqual(['1 move', '2 attack', '3 move', '4 move'])
    sim.remove(foe!)
    expect(turns()).toEqual(['1 move', '3 move', '4 move'])
    run(sim, 3)
    expect(turns()).toEqual(['3 move', '4 move'])
    sim.order({ kind: 'move', player: 0, units: [id!], x: 60, y: 30, later: true })
    expect(turns()).toEqual(['3 move', '4 move', '5 move'])
    sim.order({ kind: 'move', player: 0, units: [id!], x: 20, y: 30 })
    expect(turns(), 'una orden normal empieza otra lista').toEqual(['1 move'])
  })

  it('una obra que ya ha acabado otro deja de contar', () => {
    const { sim, units } = village(4)
    const [id, ...others] = units as [number, ...number[]]
    const kinds = () => sim.squadsOf([id]).flatMap(({ doing, pending }) => [doing, ...pending].map(({ turn, kind }) => `${turn} ${kind}`))
    sim.order({ kind: 'build', player: 0, units: [id], type: 'cuartel', x: 4, y: 40 })
    sim.order({ kind: 'build', player: 0, units: [id], type: 'casa', x: 28, y: 26, later: true })
    sim.order({ kind: 'move', player: 0, units: [id], x: 40, y: 40, later: true })
    expect(kinds(), 'aún sin poner').toEqual(['1 work', '2 work', '3 move'])
    run(sim, 0.1)
    expect(kinds()).toEqual(['1 work', '2 work', '3 move'])
    sim.order({ kind: 'work', player: 0, units: others, building: last(sim).id })
    while (!last(sim).done && sim.tick < 2000) sim.step()
    expect(kinds()).toEqual(['1 work', '3 move'])
  })

  it('no crece sin fin', () => {
    const sim = field()
    const [id] = sim.spawn(0, ['soldado'], 20, 30)
    for (let k = 0; k < 200; k++) sim.order({ kind: 'move', player: 0, units: [id!], x: 40, y: 30, later: true })
    run(sim, 0.1)
    expect(sim.squadsOf([id!])[0]!.pending.length).toBeLessThan(50)
  })
})

describe('órdenes en fila y partidas guardadas', () => {
  const map = generateMap(normalizeSettings({ semilla: 'eco', tipo: 'bosque', tamano: 'pequeno', jugadores: 2 }))
  const base = map.bases[0]!
  const rules: Rules = { fog: true }

  /** Un pueblo y un ejército con de todo en fila. */
  function busy(slow = false): Simulation {
    const sim = slow ? new Simulation(map, (grid) => new SlowPaths(grid), rules) : simulate(map, rules)
    for (const { jugador, x, y } of map.bases) sim.found('centro', jugador, x, y)
    const villagers = sim.spawn(0, squad(8, 'aldeano'), base.x + 0.5, base.y + 4.5)
    const kinds: UnitType[] = ['soldado', 'arquero', 'jinete', 'catapulta']
    const army = sim.spawn(0, squad(40, ...kinds), base.x + 0.5, base.y + 8)
    const foes = sim.spawn(1, squad(10, 'soldado'), 48, 48)
    const scouts = sim.spawn(0, ['explorador'], base.x + 6, base.y)
    sim.begin()
    sim.economy.players[0]!.stock.fill(5000)
    const near = (kind: ResourceId) => {
      const { x, y } = map.nodes
      const far = (k: number) => Math.hypot(x[k]! - base.x, y[k]! - base.y)
      return [...x.keys()].filter((k) => map.nodes.kind[k] === kindOf(kind)).sort((a, b) => far(a) - far(b))[0]!
    }
    chain(sim, villagers.slice(0, 5), { kind: 'gather', node: near('madera') }, { kind: 'gather', node: near('comida') }, { kind: 'move', x: base.x + 6, y: base.y + 6 }, { kind: 'gather', node: near('oro') })
    for (let r = 5; r < 9; r++) for (let dx = -r; dx <= r; dx++) sim.order({ kind: 'build', player: 0, units: villagers.slice(5), type: r % 2 ? 'casa' : 'almacen', x: base.x + dx, y: base.y + r, later: true })
    chain(sim, army, { kind: 'move', x: 40, y: 40 }, { kind: 'assault', x: 48, y: 48 }, { kind: 'attack', foe: foes[0]! }, { kind: 'move', x: 40, y: 56 }, { kind: 'move', x: base.x + 8, y: base.y + 8 })
    chain(sim, scouts, { kind: 'move', x: base.x + 12, y: base.y }, { kind: 'explore' }, { kind: 'move', x: base.x + 6, y: base.y })
    return sim
  }
  /** Un paso, cuando estén las rutas que hacen falta. */
  const step = (sim: Simulation) => {
    for (let tries = 0; !sim.ready; tries++) if (tries > 50) throw new Error('Una ruta no llega nunca')
    sim.step()
  }

  it('dan lo mismo aunque las rutas tarden más o menos', { timeout: 60_000 }, () => {
    const play = (slow: boolean) => {
      const sim = busy(slow)
      const hashes: string[] = []
      while (sim.tick < 2400) {
        step(sim)
        if (sim.tick % 100 === 0) hashes.push(sim.hash())
      }
      return hashes
    }
    const instant = play(false)
    expect(new Set(instant).size).toBe(instant.length)
    expect(play(true)).toEqual(instant)
  })

  it('una partida recuperada a mitad de la lista la sigue igual', { timeout: 60_000 }, () => {
    const original = busy()
    let waiting = 0
    for (const second of [0, 5, 20, 45, 80]) {
      while (original.tick < second * 20) original.step()
      const saved = original.save()
      waiting += saved.chains!.reduce((sum, { pending }) => sum + pending.length, 0)
      const copy = simulate(map, rules)
      copy.load(saved)
      expect(copy.hash()).toBe(original.hash())
      expect(compare(original, copy)).toEqual([])
      for (let k = 0; k < 15 * 20; k++) {
        original.step()
        copy.step()
      }
      expect(copy.hash(), `a los ${second} segundos`).toBe(original.hash())
      expect(compare(original, copy)).toEqual([])
    }
    expect(waiting).toBeGreaterThan(20)
  })

  it('las obras encargadas en una partida de antes no se pierden', () => {
    const { sim, units } = village(2)
    for (const x of [28, 48]) sim.order({ kind: 'build', player: 0, units, type: 'casa', x, y: 26 + x / 2, later: true })
    run(sim, 1)
    const { chains: _chains, ...saved } = sim.save()
    const list = saved.economy.buildings.list as (Building & { crew?: number[] })[]
    for (const building of list) building.crew = building === list.at(-1) ? [...units] : []
    const copy = simulate(sim.map)
    copy.load(saved)
    expect(copy.squadsOf(units).map(({ pending }) => pending.length)).toEqual([1, 1])
    run(copy, 60)
    expect([...copy.economy.buildings.all].map(({ done }) => done)).toEqual([true, true, true])
  })
})
