import { describe, expect, it } from 'vitest'
import { DIFFICULTIES } from '../../src/sim/ai/levels.ts'
import { CIV_IDS, traitsOf } from '../../src/sim/civs.ts'
import { BUILDINGS, SCOUT, START, UNIT_COST } from '../../src/sim/economy/rules.ts'
import { TICKS, type Simulation } from '../../src/sim/simulation.ts'
import { Task, UNIT_TYPES, type UnitType } from '../../src/sim/units.ts'
import { flatMap, position, run, simulate, squad } from './ayudas.ts'
import { start } from './partida-real.ts'

const scoutsOf = ({ units }: Simulation, player: number) => units.all.filter((id) => units.data.Unit.player[id] === player && units.data.Unit.type[id] === SCOUT)
/** Lo deja a punto de caer y le pone al lado a un arquero que lo remata y se va a su casa. */
function slay(sim: Simulation, id: number): void {
  const { Unit, Health } = sim.units.data
  const player = 1 - Unit.player[id]!
  const { x, y } = position(sim, id)
  Health.now[id] = 1
  const archers = sim.spawn(player, ['arquero'], x + 2, y)
  sim.order({ kind: 'attack', player, units: archers, foe: id })
  for (let k = 0; k < 10 * TICKS && scoutsOf(sim, 1 - player).includes(id); k++) sim.step()
  sim.order({ kind: 'move', player, units: archers, ...sim.map.bases[player]! })
}

/** Un bando con su centro urbano y todo lo que se tiene al empezar, y otro que solo mira. */
function settle() {
  const sim = simulate(flatMap(64, [], [], [{ x: 20, y: 20 }, { x: 56, y: 56 }]))
  sim.settle({ jugador: 0, x: 20, y: 20 })
  const [center] = [...sim.economy.buildings.all]
  return { sim, center: center!, me: sim.economy.players[0]! }
}
const train = (sim: Simulation, building: number) => sim.order({ kind: 'train', player: 0, building, unit: 'explorador' })

describe('explorador', () => {
  it('con cualquier civilización, nadie corre más ni ve más lejos', () => {
    for (const civ of [null, ...CIV_IDS]) {
      const { units } = traitsOf(civ)
      for (const [k, { velocidad, vista }] of units.entries()) {
        if (k === SCOUT) continue
        expect(units[SCOUT]!.velocidad, `${civ}: ${UNIT_TYPES[k]}`).toBeGreaterThan(velocidad * 1.2)
        expect(units[SCOUT]!.vista, `${civ}: ${UNIT_TYPES[k]}`).toBeGreaterThan(vista * 1.5)
      }
    }
  })

  it('todos empiezan con uno, y no pueden tener otro', () => {
    const { sim, center, me } = settle()
    expect(START.exploradores).toBe(1)
    expect(scoutsOf(sim, 0)).toHaveLength(1)
    sim.step()
    expect(sim.economy.refusesTraining(0, center, SCOUT)).toBe('tope')
    const before = [...me.stock]
    train(sim, center.id)
    run(sim, 1)
    expect(center.queue).toEqual([])
    expect(me.stock).toEqual(before)
  })

  it('si cae se puede entrenar otro, y de uno en uno aunque haya varios centros', () => {
    const { sim, center, me } = settle()
    me.stock.fill(1000)
    const second = sim.found('centro', 0, 40, 20)
    slay(sim, scoutsOf(sim, 0)[0]!)
    expect(scoutsOf(sim, 0)).toEqual([])
    expect(sim.economy.refusesTraining(0, center, SCOUT)).toBeNull()
    // Los dos a la vez, en el mismo paso: solo entra el primero.
    train(sim, center.id)
    train(sim, second)
    run(sim, 1)
    const queues = () => [...sim.economy.buildings.all].map(({ queue }) => [...queue])
    expect(queues()).toEqual([[SCOUT], []])
    expect(me.stock[0]).toBe(1000 - UNIT_COST[SCOUT]![0]!)
    // Si se quita de la cola se devuelve, y ya se puede pedir en el otro.
    sim.order({ kind: 'cancel', player: 0, building: center.id, slot: 0 })
    train(sim, second)
    run(sim, 1)
    expect(queues()).toEqual([[], [SCOUT]])
    expect(me.stock[0]).toBe(1000 - UNIT_COST[SCOUT]![0]!)
    run(sim, 21)
    expect(scoutsOf(sim, 0)).toHaveLength(1)
    expect(sim.economy.refusesTraining(0, center, SCOUT)).toBe('tope')
  })

  it('si derriban el centro que lo estaba entrenando, se puede pedir en otro', () => {
    const { sim, center, me } = settle()
    me.stock.fill(1000)
    const second = sim.economy.buildings.get(sim.found('centro', 0, 40, 20))!
    slay(sim, scoutsOf(sim, 0)[0]!)
    train(sim, center.id)
    run(sim, 1)
    expect(sim.economy.refusesTraining(0, second, SCOUT)).toBe('tope')
    sim.economy.raze(center, 1)
    run(sim, 0.1)
    expect(sim.economy.refusesTraining(0, second, SCOUT)).toBeNull()
  })

  it('no ocupa sitio: se repone aunque no quepa nadie más', () => {
    const { sim, center, me } = settle()
    me.stock.fill(1000)
    sim.spawn(0, squad(me.room - START.aldeanos, 'soldado'), 20, 34)
    slay(sim, scoutsOf(sim, 0)[0]!)
    expect(me.population).toBe(me.room)
    train(sim, center.id)
    run(sim, 21)
    expect(scoutsOf(sim, 0)).toHaveLength(1)
    expect(me.population).toBe(me.room)
  })

  it('una partida guardada sin la cuenta de cada tropa, o de cuando había menos, la rehace al abrirla', () => {
    const { sim, center, me } = settle()
    me.stock.fill(1000)
    sim.order({ kind: 'train', player: 0, building: center.id, unit: 'aldeano' })
    run(sim, 1)
    expect(me.count.slice(0, 2)).toEqual([START.aldeanos + 1, 0])
    for (const kept of [0, 3]) {
      const saved = sim.save()
      for (const player of saved.economy.players) {
        if (kept) player.count.length = kept
        else delete (player as Partial<typeof player>).count
      }
      const copy = simulate(sim.map)
      copy.load(saved)
      expect(copy.economy.players.map(({ count }) => count)).toEqual(sim.economy.players.map(({ count }) => count))
      train(copy, center.id)
      run(copy, 45)
      expect(scoutsOf(copy, 0)).toHaveLength(1)
    }
  })

  it('no ataca a nadie, ni aunque se lo manden o le peguen', () => {
    const sim = simulate(flatMap(48, [], [], [{ x: 4, y: 4 }, { x: 44, y: 44 }]))
    const [scout] = sim.spawn(0, ['explorador'], 20, 20)
    const [foe] = sim.spawn(1, ['soldado'], 22, 20)
    const { Health, Fight } = sim.units.data
    const [life, whole] = [Health.now[scout!]!, Health.now[foe!]!]
    sim.order({ kind: 'attack', player: 0, units: [scout!], foe: foe! })
    run(sim, 3)
    expect(Health.now[scout!]).toBeLessThan(life)
    sim.order({ kind: 'assault', player: 0, units: [scout!], x: 24, y: 20 })
    run(sim, 3)
    expect(Health.now[foe!]).toBe(whole)
    expect(Fight.foe[scout!]).toBe(0)
  })
})

describe('el explorador del rival', () => {
  it('recorre el mapa entero en unos minutos, sin que se le mande', { timeout: 60_000 }, () => {
    for (const level of DIFFICULTIES) {
      const sim = start('explorar', [level, 'nadie'])
      run(sim, 3 * 60)
      const ever = sim.sight.ever[0]!
      const free = [...sim.map.blocked.keys()].filter((cell) => !sim.map.blocked[cell])
      expect(free.filter((cell) => ever[cell]).length / free.length, level).toBeGreaterThan(0.85)
      expect(scoutsOf(sim, 0), level).toHaveLength(1)
    }
  })

  it('no va a donde le puedan disparar, y si aun así cae, lo repone', { timeout: 60_000 }, () => {
    const sim = start('relevo', ['normal', 'nadie'])
    const [scout] = scoutsOf(sim, 0)
    const other = sim.map.bases[1]!
    const { order } = sim
    const goals: number[] = []
    sim.order = (command) => {
      if (command.kind === 'move' && command.units[0] === scout) goals.push(Math.hypot(command.x - other.x, command.y - other.y))
      order.call(sim, command)
    }
    run(sim, 2 * 60)
    expect(goals.length).toBeGreaterThan(20)
    expect(Math.min(...goals)).toBeGreaterThan(BUILDINGS.centro.arma!.alcance + BUILDINGS.centro.lado / 2)
    slay(sim, scout!)
    run(sim, 60)
    expect(scoutsOf(sim, 0), 'no corre prisa').toEqual([])
    run(sim, 150)
    expect(scoutsOf(sim, 0)).toHaveLength(1)
  })

  it('de un explorador que se acerca a su base no huyen sus aldeanos', () => {
    const working = (visitor: UnitType) => {
      const sim = start('visita', ['dificil', 'nadie'])
      run(sim, 40)
      const { Job } = sim.units.data
      const hands = sim.units.all.filter((id) => sim.units.data.Unit.player[id] === 0 && Job.task[id] === Task.Gather)
      const far = hands.map((id) => ({ ...position(sim, id), gap: Math.hypot(position(sim, id).x - sim.map.bases[0]!.x, position(sim, id).y - sim.map.bases[0]!.y) })).reduce((a, b) => (b.gap > a.gap ? b : a))
      sim.spawn(1, [visitor], far.x + 3, far.y)
      run(sim, 1.5)
      return hands.filter((id) => Job.task[id] === Task.Gather || Job.task[id] === Task.Deliver).length / hands.length
    }
    expect(working('explorador')).toBe(1)
    expect(working('soldado')).toBeLessThan(1)
  })
})
