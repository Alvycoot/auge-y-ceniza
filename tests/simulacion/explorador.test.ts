import { describe, expect, it } from 'vitest'
import { DIFFICULTIES } from '../../src/sim/ai/levels.ts'
import { CIV_IDS, traitsOf } from '../../src/sim/civs.ts'
import type { Building } from '../../src/sim/economy/buildings.ts'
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
const explore = (sim: Simulation, units: number[], later = false) => sim.order({ kind: 'explore', player: 0, units, later })

/** Lo cerca que está alguien del centro de un edificio. */
const gapTo = (sim: Simulation, id: number, { x, y, side }: Building) => Math.hypot(position(sim, id).x - x - side / 2, position(sim, id).y - y - side / 2)
/** La distancia a la que un edificio ya le puede disparar. */
const rangeOf = ({ type, side }: Building) => BUILDINGS[type].arma!.alcance + side / 2
/** Qué parte de donde se puede pisar ha visto un bando. */
function shareSeen({ sight, map }: Simulation, player = 0): number {
  const free = [...map.blocked.keys()].filter((cell) => !map.blocked[cell])
  return free.filter((cell) => sight.ever[player]![cell]).length / free.length
}

/** Un campo de 96 casillas con niebla y un explorador, con los muros y las torres rivales que se digan. */
function field({ walls = [], towers = [], at = [12, 48] }: { walls?: [number, number, number, number][]; towers?: [number, number][]; at?: [number, number] } = {}) {
  const sim = simulate(flatMap(96, walls, [], [{ x: 8, y: 48 }, { x: 88, y: 48 }]), { fog: true })
  const [scout] = sim.spawn(0, ['explorador'], ...at)
  const forts = towers.map(([x, y]) => sim.economy.buildings.get(sim.found('torre', 1, x, y))!)
  sim.begin()
  return { sim, scout: scout!, forts }
}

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

describe('explorar por su cuenta', () => {
  it('ve el mapa entero sin que le mande nadie, y sin ponerse a tiro de nada', { timeout: 60_000 }, () => {
    const sim = start('explorar', ['nadie', 'nadie'])
    const [scout] = scoutsOf(sim, 0)
    const { size } = sim.map
    for (const [x, y] of [[0.5, 0.5], [0.3, 0.6], [0.6, 0.3]]) sim.found('torre', 1, Math.round(size * x!), Math.round(size * y!))
    const forts = [...sim.economy.buildings.all].filter(({ player }) => player === 1)
    const life = sim.units.data.Health.now[scout!]
    explore(sim, [scout!])
    run(sim, 4 * 60, () => {
      for (const fort of forts) expect(gapTo(sim, scout!, fort)).toBeGreaterThan(rangeOf(fort))
    })
    expect(sim.units.data.Health.now[scout!]).toBe(life)
    expect(shareSeen(sim)).toBeGreaterThan(0.93)
    // Lo que no se atreve a ver es lo que hay justo detrás de lo que dispara.
    for (const fort of forts) expect(sim.sight.known[0]!.has(fort.id)).toBe(true)
  })

  it('si le atacan se va por otro lado, sale con vida y sigue explorando', () => {
    const { sim, scout } = field({ at: [40, 48] })
    const gang = sim.spawn(1, ['arquero', 'arquero', 'soldado', 'soldado', 'jinete'], 45, 48)
    const { Health } = sim.units.data
    const whole = Health.now[scout]!
    const moods = new Set<string | null>()
    explore(sim, [scout])
    run(sim, 6, () => moods.add(sim.moodOf(scout)))
    const left = Health.now[scout]!
    expect(left, 'le han dado').toBeLessThan(whole)
    expect(moods).toContain('huye')
    const nearest = () => Math.min(...gang.map((id) => Math.hypot(position(sim, id).x - position(sim, scout).x, position(sim, id).y - position(sim, scout).y)))
    const before = shareSeen(sim)
    run(sim, 40, () => expect(nearest()).toBeGreaterThan(8))
    expect(Health.now[scout], 'no le vuelven a dar').toBe(left)
    expect(sim.moodOf(scout)).toBe('explora')
    expect(shareSeen(sim)).toBeGreaterThan(before + 0.3)
  })

  it('si iba hacia el peligro cuando lo descubre, cambia de camino', () => {
    // Un pasillo recto hacia el este, con una torre al fondo, y otro que da un rodeo por el norte.
    const { sim, scout, forts: [tower] } = field({ walls: [[24, 20, 70, 40], [24, 56, 70, 95]], towers: [[60, 47]] })
    explore(sim, [scout])
    let ways = 0
    run(sim, 75, () => {
      expect(gapTo(sim, scout, tower!)).toBeGreaterThan(rangeOf(tower!))
      if (position(sim, scout).y < 20 && position(sim, scout).x > 70) ways++
    })
    expect(sim.sight.known[0]!.has(tower!.id)).toBe(true)
    expect(ways, 'llega al otro lado por el norte').toBeGreaterThan(0)
  })

  it('no sabe lo que esconde la niebla: hasta que ve una torre hace lo mismo que si no estuviera', () => {
    const [clear, guarded] = [field(), field({ towers: [[60, 47]] })]
    for (const { sim, scout } of [clear, guarded]) explore(sim, [scout])
    const spot = ({ sim, scout }: ReturnType<typeof field>) => position(sim, scout)
    let blind = 0
    for (; guarded.sim.sight.known[0]!.size === 0; blind++) {
      expect(spot(guarded)).toEqual(spot(clear))
      for (const { sim } of [clear, guarded]) sim.step()
    }
    expect(blind).toBeGreaterThan(2 * TICKS)
    for (const { sim } of [clear, guarded]) run(sim, 20)
    expect(spot(guarded)).not.toEqual(spot(clear))
  })

  it('cuando no puede ver nada más sin arriesgarse lo dice una vez y repasa; si el peligro desaparece, sigue', { timeout: 60_000 }, () => {
    // Un muro de lado a lado con un solo paso, y una torre al lado.
    const { sim, scout, forts: [tower] } = field({ walls: [[48, 0, 49, 45], [48, 50, 49, 95]], towers: [[52, 47]] })
    let told = 0
    explore(sim, [scout])
    const watch = () => void (told += sim.events.filter(({ kind }) => kind === 'explored').length)
    run(sim, 2 * 60, watch)
    expect(told).toBe(1)
    expect(sim.moodOf(scout)).toBe('repasa')
    expect(position(sim, scout).x).toBeLessThan(48)
    const before = shareSeen(sim)
    expect(before).toBeLessThan(0.75)
    sim.economy.raze(tower!, -1)
    run(sim, 3 * 60, watch)
    expect(shareSeen(sim)).toBeGreaterThan(0.97)
    expect(told, 'no lo repite').toBe(1)
  })

  it('cualquier orden lo interrumpe, y al pararlo se queda donde está', () => {
    const { sim, scout } = field()
    explore(sim, [scout])
    run(sim, 6)
    expect(sim.moodOf(scout)).toBe('explora')
    expect(sim.wayOf(scout).length).toBeGreaterThan(0)
    sim.order({ kind: 'move', player: 0, units: [scout], x: 30.5, y: 30.5 })
    run(sim, 20)
    expect(sim.moodOf(scout)).toBeNull()
    expect(sim.wayOf(scout)).toEqual([])
    expect(position(sim, scout).x).toBeCloseTo(30.5, 0)
    explore(sim, [scout])
    run(sim, 4)
    sim.order({ kind: 'stop', player: 0, units: [scout] })
    run(sim, 1)
    const at = position(sim, scout)
    run(sim, 5)
    expect(position(sim, scout)).toEqual(at)
    expect(sim.moodOf(scout)).toBeNull()
  })

  it('solo lo hacen los exploradores: los demás siguen a lo suyo', () => {
    const { sim, scout } = field()
    const [soldier, villager] = sim.spawn(0, ['soldado', 'aldeano'], 14, 60)
    sim.order({ kind: 'move', player: 0, units: [soldier!], x: 30.5, y: 60.5 })
    run(sim, 1)
    explore(sim, [scout, soldier!, villager!])
    sim.order({ kind: 'explore', player: 1, units: [scout] })
    run(sim, 10)
    expect([scout, soldier!, villager!].map((id) => sim.moodOf(id))).toEqual(['explora', null, null])
    expect(position(sim, soldier!).x).toBeCloseTo(30.5, 0)
    expect(position(sim, villager!).y).toBeCloseTo(60, 0)
  })

  it('se puede poner en fila: después de ir a un sitio, o antes de volver a casa', { timeout: 60_000 }, () => {
    const { sim, scout } = field()
    sim.order({ kind: 'move', player: 0, units: [scout], x: 12.5, y: 80.5 })
    explore(sim, [scout], true)
    sim.order({ kind: 'move', player: 0, units: [scout], x: 9.5, y: 40.5, later: true })
    let south = 0
    run(sim, 5 * 60, () => {
      if (Math.hypot(position(sim, scout).x - 12.5, position(sim, scout).y - 80.5) < 1.5) south ||= sim.tick
      if (!south) expect(sim.moodOf(scout)).toBeNull()
    })
    expect(south).toBeGreaterThan(0)
    expect(shareSeen(sim)).toBeGreaterThan(0.97)
    expect(position(sim, scout).x).toBeCloseTo(9.5, 0)
    expect(position(sim, scout).y).toBeCloseTo(40.5, 0)
    expect(sim.squadsOf([scout])).toEqual([])
  })
})

describe('el explorador del rival', () => {
  it('recorre el mapa entero en unos minutos, sin que se le mande', { timeout: 60_000 }, () => {
    for (const level of DIFFICULTIES) {
      const sim = start('explorar', [level, 'nadie'])
      run(sim, 3 * 60)
      expect(shareSeen(sim), level).toBeGreaterThan(0.9)
      expect(scoutsOf(sim, 0), level).toHaveLength(1)
    }
  })

  it('no se pone a tiro, y si aun así cae, lo repone', { timeout: 60_000 }, () => {
    const sim = start('relevo', ['normal', 'nadie'])
    const [scout] = scoutsOf(sim, 0)
    const center = [...sim.economy.buildings.all].find(({ player }) => player === 1)!
    run(sim, 2 * 60, () => expect(gapTo(sim, scout!, center)).toBeGreaterThan(rangeOf(center)))
    expect(sim.sight.known[0]!.has(center.id), 'pero la base sí la ha visto').toBe(true)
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
