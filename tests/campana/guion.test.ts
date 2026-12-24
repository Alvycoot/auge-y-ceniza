import { describe, expect, it } from 'vitest'
import type { Difficulty } from '../../src/sim/ai/levels.ts'
import type { GameEvent } from '../../src/sim/events.ts'
import type { GameMap } from '../../src/sim/map/types.ts'
import type { Mission } from '../../src/sim/missions/mission.ts'
import type { Simulation } from '../../src/sim/simulation.ts'
import { UNIT_TYPES } from '../../src/sim/units.ts'
import { flatMap, run, simulate } from '../simulacion/ayudas.ts'
import { invent } from './ayudas.ts'

const SIZE = 64
const BASES = [{ x: 12, y: 12 }, { x: 52, y: 52 }]

/** Una misión inventada, en un mapa llano. */
function play(parts: Partial<Mission>, difficulty: Difficulty = 'normal', rivals: Record<number, Difficulty> = {}, nodes: Parameters<typeof flatMap>[2] = []): Simulation {
  const id = invent({ inicio: [{ pon: 'centro', en: 'base0' }], ...parts })
  const map = { ...flatMap(SIZE, [], nodes, BASES), settings: { semilla: 'prueba' } } as GameMap
  const sim = simulate(map, { fog: true, rivals, civs: ['romanos', 'vikingos'], mission: { id, difficulty } })
  sim.begin()
  return sim
}

const stateOf = (sim: Simulation, id: string) => sim.script!.goals.get(id)!.state
const mine = (sim: Simulation, player = 0) => sim.units.all.filter((id) => sim.units.data.Unit.player[id] === player)
const never = { edad: 2 }

/** Todo lo que ocurre durante unos segundos. */
function listen(sim: Simulation, seconds: number): GameEvent[] {
  const all: GameEvent[] = []
  run(sim, seconds, () => all.push(...sim.events))
  return all
}

describe('objetivos', () => {
  it('salen uno detrás de otro y, al cumplir el último, se gana', () => {
    const sim = play({
      objetivos: [
        { id: 'uno', texto: 'Uno', hecho: { senal: 'camara' } },
        { id: 'dos', texto: 'Dos', tras: 'uno', hecho: { segundos: 3 } },
      ],
    })
    run(sim, 1)
    expect([stateOf(sim, 'uno'), stateOf(sim, 'dos')]).toEqual(['abierto', 'oculto'])
    expect(sim.script!.awaits('camara')).toBe(true)
    expect(sim.script!.awaits('zoom')).toBe(false)
    sim.order({ kind: 'signal', player: 0, what: 'camara' })
    const events = listen(sim, 1)
    expect(sim.script!.awaits('camara')).toBe(false)
    expect([stateOf(sim, 'uno'), stateOf(sim, 'dos')]).toEqual(['hecho', 'abierto'])
    expect(events.filter(({ kind }) => kind === 'goal')).toEqual([{ kind: 'goal', goal: 'uno', state: 'hecho' }, { kind: 'goal', goal: 'dos', state: 'abierto' }])
    expect(sim.winner).toBe(-1)
    expect(listen(sim, 2)).toContainEqual({ kind: 'won', player: 0 })
    expect(sim.winner).toBe(0)
    expect(sim.script!.outcome).toEqual({ won: true, reason: '' })
  })

  it('perder uno principal acaba la misión y dice por qué', () => {
    const sim = play({ objetivos: [{ id: 'plazo', texto: 'Deprisa', antes: 2, hecho: never, derrota: 'Era tarde.' }] })
    run(sim, 1)
    expect(sim.script!.timeLeft(sim.script!.mission.objetivos[0]!)).toBe(1)
    expect(listen(sim, 2)).toContainEqual({ kind: 'won', player: 1 })
    expect(sim.script!.outcome).toEqual({ won: false, reason: 'Era tarde.' })
  })

  it('los secundarios no hacen falta, y los de no fallar se apuntan al ganar', () => {
    const sim = play({
      inicio: [{ pon: 'centro', en: 'base0' }, { salen: { aldeano: 1 }, en: [20, 20] }, { salen: { soldado: 2 }, en: [22, 20], bando: 1, grupo: 'malos', orden: { ataca: [20, 20] } }],
      objetivos: [
        { id: 'aguanta', texto: 'Aguanta', aguanta: 40 },
        { id: 'oro', texto: 'Oro', secundario: true, hecho: { edad: 2 } },
        { id: 'nadie', texto: 'Nadie', secundario: true, falla: { pierde: { aldeano: 1 } }, alFinal: true },
        { id: 'todos', texto: 'Todos', secundario: true, falla: { pierde: { soldado: 1 } }, alFinal: true },
      ],
    })
    run(sim, 41)
    expect(sim.winner).toBe(0)
    expect(['aguanta', 'oro', 'nadie', 'todos'].map((id) => stateOf(sim, id))).toEqual(['hecho', 'abierto', 'fallado', 'hecho'])
  })

  it('quedarse sin centro urbano es perder, aunque el otro bando no tenga ninguno', () => {
    const sim = play({ objetivos: [{ id: 'algo', texto: 'Algo', hecho: never }] })
    run(sim, 1)
    const [center] = sim.economy.buildings.all
    sim.order({ kind: 'demolish', player: 0, building: center!.id })
    run(sim, 1)
    expect(sim.winner).toBe(1)
    expect(sim.script!.outcome!.won).toBe(false)
    expect(sim.script!.outcome!.reason).toMatch(/centro urbano/)
  })

  it('sin centro urbano desde el principio no se pierde, y derribar el del rival no gana si no lo pide el guion', () => {
    const sim = play({
      inicio: [{ salen: { soldado: 1 }, en: 'base0' }, { pon: 'centro', bando: 1, en: 'base1' }],
      objetivos: [{ id: 'cae', texto: 'Cae', hecho: { caido: 1, segundos: 5 } }],
    })
    run(sim, 1)
    expect(sim.winner).toBe(-1)
    sim.order({ kind: 'demolish', player: 1, building: [...sim.economy.buildings.all][0]!.id })
    run(sim, 1)
    expect(sim.economy.players[1]!.fallen).toBe(true)
    expect(sim.winner).toBe(-1)
    run(sim, 4)
    expect(sim.winner).toBe(0)
  })

  it('cuenta lo que se lleva hecho', () => {
    const sim = play(
      {
        inicio: [{ pon: 'centro', en: 'base0' }, { pon: 'casa', en: [20, 12] }, { salen: { aldeano: 4, soldado: 2 }, en: [12, 18] }],
        objetivos: [
          { id: 'gente', texto: 'Gente', hecho: { tiene: { aldeano: 6, casa: 1, tropa: 1 } } },
          { id: 'fruta', texto: 'Fruta', hecho: { trabajan: { comida: 3 } } },
          { id: 'va', texto: 'Va', hecho: { llega: { a: [40, 40], radio: 4, cuantos: 2 } } },
        ],
      },
      'normal',
      {},
      [['comida', 24, 20, 500]],
    )
    const progress = (k: number) => sim.script!.progressOf(sim.script!.mission.objetivos[k]!)
    expect(progress(0)).toEqual({ now: 6, goal: 8 })
    const villagers = mine(sim).filter((id) => UNIT_TYPES[sim.units.data.Unit.type[id]!] === 'aldeano')
    sim.order({ kind: 'gather', player: 0, units: villagers.slice(0, 2), node: 0 })
    sim.order({ kind: 'move', player: 0, units: mine(sim).filter((id) => !villagers.includes(id)), x: 40, y: 40 })
    run(sim, 1)
    expect(progress(1)).toEqual({ now: 2, goal: 3 })
    expect(progress(2)).toEqual({ now: 0, goal: 2 })
    run(sim, 30)
    expect(stateOf(sim, 'va')).toBe('hecho')
  })

  it('distingue lo que se construye de lo que ya había', () => {
    const sim = play({
      inicio: [{ pon: 'centro', en: 'base0' }, { pon: 'torre', en: [20, 12] }, { salen: { aldeano: 4 }, en: [12, 18] }],
      bandos: [{ civ: 'romanos', edad: 1, reserva: { comida: 500, madera: 500, oro: 500, piedra: 500 } }, { civ: 'vikingos' }],
      objetivos: [
        { id: 'tiene', texto: 'Tiene', hecho: { tiene: { torre: 1 } } },
        { id: 'hace', texto: 'Hace', hecho: { hace: { torre: 1 } } },
      ],
    })
    expect(sim.economy.players[0]!.stock).toEqual([500, 500, 500, 500])
    expect(sim.economy.players[0]!.age).toBe(1)
    run(sim, 1)
    expect([stateOf(sim, 'tiene'), stateOf(sim, 'hace')]).toEqual(['hecho', 'abierto'])
    sim.order({ kind: 'build', player: 0, units: mine(sim), type: 'torre', x: 20, y: 20, later: false })
    run(sim, 60)
    expect(stateOf(sim, 'hace')).toBe('hecho')
  })
})

describe('sucesos', () => {
  it('ocurren una vez, a su hora y según la dificultad', () => {
    const parts: Partial<Mission> = {
      objetivos: [{ id: 'fin', texto: 'Fin', hecho: never }],
      sucesos: [
        { id: 'pronto', cuando: { segundos: [6, 4, 2] }, hacer: [{ dice: 'marcia', texto: 'Ya.', mira: [30, 30] }, { da: { oro: 50 } }] },
        { id: 'luego', cuando: { tras: ['pronto', 3] }, hacer: [{ dice: 'haldor', texto: 'Ahora.' }] },
      ],
    }
    for (const [difficulty, second] of [['facil', 6], ['normal', 4], ['dificil', 2]] as const) {
      const sim = play(parts, difficulty)
      run(sim, second - 0.5)
      expect(sim.script!.log).toHaveLength(0)
      run(sim, 1)
      expect(sim.script!.log).toEqual([{ who: 'marcia', text: 'Ya.', place: { x: 30.5, y: 30.5 }, tick: second * 20 }])
      run(sim, 3)
      expect(sim.script!.log.map(({ text }) => text)).toEqual(['Ya.', 'Ahora.'])
      run(sim, 5)
      expect(sim.script!.log).toHaveLength(2)
      expect(sim.economy.players[0]!.stock[2]).toBe(150)
    }
  })

  it('puede dejar parado a un grupo un rato, aunque le manden otra cosa', () => {
    const sim = play({
      inicio: [{ pon: 'centro', en: 'base0' }, { salen: { carreta: 2 }, en: [20, 20], grupo: 'carretas' }, { salen: { soldado: 1 }, en: [20, 24] }],
      objetivos: [{ id: 'fin', texto: 'Fin', hecho: never }],
      sucesos: [{ id: 'crac', cuando: { segundos: 3 }, hacer: [{ para: 'carretas', segundos: [2, 4, 8] }] }],
    })
    const { Position } = sim.units.data
    const everyone = mine(sim)
    const go = () => sim.order({ kind: 'move', player: 0, units: everyone, x: 40, y: 22 })
    const spots = () => everyone.map((id) => Math.round(Position.x[id]! * 10) / 10)
    go()
    run(sim, 4)
    expect(everyone.map((id) => sim.script!.holdsBack(id))).toEqual([true, true, false])
    const before = spots()
    go()
    run(sim, 2.5)
    const after = spots()
    expect(after.slice(0, 2)).toEqual(before.slice(0, 2))
    expect(after[2]).toBeGreaterThan(before[2]! + 2)
    // Cuando pasa el tiempo vuelven a hacer caso; solas no siguen.
    run(sim, 2)
    expect(spots()[0]).toBe(before[0])
    go()
    run(sim, 3)
    expect(spots()[0]).toBeGreaterThan(before[0]! + 1.5)
  })

  it('las reservas, la edad y los edificios también cambian con la dificultad', () => {
    const parts: Partial<Mission> = {
      bandos: [{ civ: 'romanos', edad: 1, reserva: { comida: [300, 200, 100] } }, { civ: 'vikingos', edad: [0, 1, 2] }],
      inicio: [{ pon: 'centro', en: 'base0' }, { pon: 'torre', en: 'base1', bando: 1, cuantos: [0, 1, 3] }],
    }
    const seen = (['facil', 'normal', 'dificil'] as const).map((difficulty) => {
      const { players, buildings } = play(parts, difficulty).economy
      return [players[0]!.stock, players[1]!.age, [...buildings.all].filter(({ type }) => type === 'torre').length]
    })
    expect(seen).toEqual([[[300, 0, 0, 0], 0, 0], [[200, 0, 0, 0], 1, 1], [[100, 0, 0, 0], 2, 3]])
  })

  it('el rival automático no cuenta con los puestos del guion ni corre a defenderlos', () => {
    const attack = (grupo?: string) => {
      const sim = play({
        inicio: [
          { pon: 'centro', en: 'base0' },
          { pon: 'centro', en: 'base1', bando: 1 },
          { salen: { aldeano: 4, soldado: 8 }, en: ['base1', 0, 5], bando: 1 },
          { pon: 'almacen', en: [26, 26], bando: 1, ...(grupo && { grupo }) },
          { salen: { soldado: 4 }, en: [22, 22] },
        ],
        objetivos: [{ id: 'fin', texto: 'Fin', hecho: never }],
      }, 'normal', { 1: 'normal' })
      sim.order({ kind: 'assault', player: 0, units: mine(sim), x: 26, y: 26 })
      run(sim, 25)
      const { Unit, Position } = sim.units.data
      return sim.units.all.filter((id) => Unit.player[id] === 1 && UNIT_TYPES[Unit.type[id]!] === 'soldado' && Position.x[id]! < 40).length
    }
    expect(attack()).toBeGreaterThan(4)
    // Alguno puede andar por ahí explorando.
    expect(attack('puesto')).toBeLessThan(2)
  })

  it('los que se repiten paran cuando ya no toca', () => {
    const sim = play({
      objetivos: [{ id: 'fin', texto: 'Fin', hecho: never }, { id: 'alto', texto: 'Alto', secundario: true, hecho: { senal: 'alto' } }],
      sucesos: [{ id: 'gota', cuando: { segundos: 2, no: { hecho: 'alto' } }, repite: 3, hacer: [{ dice: 'nebet', texto: 'Gota.' }] }],
    })
    run(sim, 9)
    expect(sim.script!.log).toHaveLength(3)
    sim.order({ kind: 'signal', player: 0, what: 'alto' })
    run(sim, 10)
    expect(sim.script!.log).toHaveLength(3)
  })

  it('con «alguna» basta una, y lo demás tiene que darse a la vez', () => {
    const sim = play({
      objetivos: [{ id: 'fin', texto: 'Fin', hecho: never }],
      sucesos: [{ id: 'x', cuando: { segundos: 2, alguna: [{ senal: 'a' }, { senal: 'b' }] }, hacer: [{ dice: 'nebet', texto: 'X.' }] }],
    })
    run(sim, 3)
    expect(sim.script!.log).toHaveLength(0)
    sim.order({ kind: 'signal', player: 0, what: 'b' })
    run(sim, 1)
    expect(sim.script!.log).toHaveLength(1)
  })

  it('un objetivo oculto aparece cuando lo dice un suceso', () => {
    const sim = play({
      objetivos: [{ id: 'fin', texto: 'Fin', hecho: never }, { id: 'extra', texto: 'Extra', secundario: true, oculto: true, hecho: { segundos: 4 } }],
      sucesos: [{ id: 'x', cuando: { segundos: 2 }, hacer: [{ objetivo: 'extra' }] }],
    })
    run(sim, 1)
    expect(stateOf(sim, 'extra')).toBe('oculto')
    run(sim, 2)
    expect(stateOf(sim, 'extra')).toBe('abierto')
    run(sim, 2)
    expect(stateOf(sim, 'extra')).toBe('hecho')
  })
})

describe('grupos', () => {
  const center = (sim: Simulation, ids: readonly number[]) => {
    const { x, y } = sim.units.data.Position
    return { x: ids.reduce((sum, id) => sum + x[id]!, 0) / ids.length, y: ids.reduce((sum, id) => sum + y[id]!, 0) / ids.length }
  }

  it('quien ataca pasa por donde se le dice y acaba con lo que encuentra', () => {
    const sim = play({
      inicio: [
        { pon: 'centro', en: 'base0' },
        { pon: 'casa', en: [20, 22] },
        { salen: { soldado: 6 }, bando: 1, grupo: 'ola', en: 'base1', orden: { ataca: [20, 24], por: [[52, 14]] } },
      ],
      objetivos: [{ id: 'fin', texto: 'Fin', hecho: { acabado: 'ola' } }],
    })
    let corner = Infinity
    run(sim, 60, () => {
      const { x, y } = center(sim, mine(sim, 1))
      corner = Math.min(corner, Math.hypot(x - 52.5, y - 14.5))
    })
    expect(corner).toBeLessThan(8)
    // Después derriban lo que tengan más cerca y siguen, hasta que las flechas del centro urbano acaban con ellos.
    run(sim, 150)
    expect([...sim.economy.buildings.all].map(({ type }) => type)).toEqual(['centro'])
    expect(sim.winner).toBe(0)
  })

  it('quien patrulla no para, y quien solo guarda no se mueve', () => {
    const sim = play({
      inicio: [
        { pon: 'centro', en: 'base0' },
        { salen: { soldado: 2 }, bando: 1, grupo: 'ronda', en: [30, 50], orden: { ronda: [[30, 40], [50, 40]] } },
        { salen: { soldado: 2 }, bando: 1, grupo: 'guardia', en: [50, 20] },
      ],
      objetivos: [{ id: 'fin', texto: 'Fin', hecho: never }],
    })
    const [a, b, c, d] = mine(sim, 1)
    const guard = center(sim, [c!, d!])
    let near = Infinity
    let far = 0
    run(sim, 20)
    run(sim, 60, () => {
      const { x } = center(sim, [a!, b!])
      near = Math.min(near, x)
      far = Math.max(far, x)
    })
    expect(near).toBeLessThan(38)
    expect(far).toBeGreaterThan(42)
    expect(center(sim, [c!, d!])).toEqual(guard)
  })

  it('a los de quien juega se les manda una sola vez', () => {
    const sim = play({
      inicio: [{ pon: 'centro', en: 'base0' }, { salen: { soldado: 3 }, grupo: 'ayuda', en: [50, 12], orden: { va: [30, 12] } }],
      objetivos: [{ id: 'fin', texto: 'Fin', hecho: never }],
    })
    run(sim, 20)
    expect(center(sim, mine(sim)).x).toBeCloseTo(30.5, 0)
    sim.order({ kind: 'move', player: 0, units: mine(sim), x: 40, y: 40 })
    run(sim, 40)
    expect(center(sim, mine(sim)).y).toBeCloseTo(40, 0)
  })

  it('un grupo que aún no ha salido no está acabado', () => {
    const sim = play({
      objetivos: [{ id: 'fin', texto: 'Fin', hecho: { acabado: 'tarde' } }],
      sucesos: [{ id: 'x', cuando: { segundos: 3 }, hacer: [{ salen: { soldado: 1 }, bando: 1, grupo: 'tarde', en: 'base1' }] }],
    })
    run(sim, 2)
    expect(sim.winner).toBe(-1)
    run(sim, 2)
    expect(mine(sim, 1)).toHaveLength(1)
    expect(sim.winner).toBe(-1)
  })

  it('de un grupo repartido señala a quien está más al centro; si ya no queda nadie, el sitio que se llama igual', () => {
    const sim = play({
      sitios: { puente: [40, 20] },
      inicio: [
        { pon: 'centro', en: 'base0' },
        ...[20, 32, 50].map((x) => ({ salen: { soldado: 1 }, bando: 1, grupo: 'puente', en: [x, 30] as [number, number] })),
        { salen: { soldado: 1 }, bando: 1, grupo: 'sueltos', en: [30, 40] },
      ],
      objetivos: [{ id: 'nunca', texto: 'Nunca', hecho: never }],
    })
    const script = sim.script!
    // El punto medio, en el 34, no es de nadie.
    expect(script.placeOf('puente')!.x).toBeCloseTo(32.5, 0)
    expect(script.placeOf('sueltos')).not.toBeNull()
    script.step(1, mine(sim, 1).map((unit): GameEvent => ({ kind: 'died', player: 1, from: 0, unit, type: 0, x: 0, y: 0, faceX: 0, faceY: 1 })))
    expect(script.placeOf('puente')).toEqual({ x: 40.5, y: 20.5 })
    expect(script.placeOf('sueltos')).toBeNull()
  })

  it('un pueblo entregado cambia de bando con todo lo que tiene', () => {
    const sim = play(
      {
        inicio: [
          { pon: 'centro', en: 'base0' },
          { pon: 'almacen', bando: 1, grupo: 'pueblo', en: [40, 40] },
          { pon: 'cuartel', bando: 1, grupo: 'pueblo', en: [48, 40] },
          { salen: { aldeano: 3 }, bando: 1, grupo: 'pueblo', en: [40, 44], orden: { recoge: 'oro' } },
          { salen: { soldado: 1 }, bando: 1, grupo: 'guardia', en: [44, 48] },
        ],
        objetivos: [{ id: 'fin', texto: 'Fin', hecho: never }],
        sucesos: [{ id: 'x', cuando: { segundos: 20 }, hacer: [{ entrega: 'pueblo', a: 0 }] }],
      },
      'normal',
      {},
      [['oro', 42, 46, 800]],
    )
    run(sim, 19)
    const { Job, Unit } = sim.units.data
    const villagers = sim.units.all.filter((id) => UNIT_TYPES[Unit.type[id]!] === 'aldeano')
    expect(villagers.every((id) => Unit.player[id] === 1 && Job.task[id] !== 0)).toBe(true)
    const before = sim.economy.players[1]!.tally.gathered
    run(sim, 2)
    expect(villagers.every((id) => Unit.player[id] === 0)).toBe(true)
    expect([...sim.economy.buildings.all].every(({ player }) => player === 0)).toBe(true)
    // Ya son de quien juega: le obedecen, trabajan para él y su cuartel entrena.
    const stock = sim.economy.players[0]!.stock[2]!
    sim.order({ kind: 'gather', player: 0, units: villagers, node: 0 })
    sim.order({ kind: 'train', player: 0, building: [...sim.economy.buildings.all].find(({ type }) => type === 'cuartel')!.id, unit: 'soldado' })
    run(sim, 60)
    expect(sim.economy.players[0]!.stock[2]!).toBeGreaterThan(stock)
    expect(sim.economy.players[1]!.tally.gathered - before).toBeLessThan(30)
    expect(mine(sim).some((id) => UNIT_TYPES[Unit.type[id]!] === 'soldado')).toBe(true)
  })

  it('el rival automático no usa a los que lleva el guion', () => {
    const sim = play(
      {
        inicio: [
          { pon: 'centro', en: 'base0' },
          { pon: 'centro', bando: 1, en: 'base1' },
          { salen: { soldado: 8 }, bando: 1, grupo: 'guardia', en: [30, 50] },
          { salen: { soldado: 12 }, bando: 1, en: [52, 58] },
        ],
        objetivos: [{ id: 'fin', texto: 'Fin', hecho: never }],
      },
      'normal',
      { 1: 'dificil' },
    )
    const guards = mine(sim, 1).slice(0, 8)
    const free = mine(sim, 1).slice(8)
    const [at, from] = [center(sim, guards), center(sim, free)]
    let strayed = 0
    run(sim, 240, () => {
      const alive = free.filter((id) => sim.units.has(id))
      if (alive.length) strayed = Math.max(strayed, Math.hypot(center(sim, alive).x - from.x, center(sim, alive).y - from.y))
    })
    expect(guards.every((id) => sim.units.has(id))).toBe(true)
    expect(Math.hypot(center(sim, guards).x - at.x, center(sim, guards).y - at.y)).toBeLessThan(3)
    expect(strayed).toBeGreaterThan(15)
  })
})
