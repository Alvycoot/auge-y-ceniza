import { describe, expect, it } from 'vitest'
import tropas from '../../src/data/tropas.json' with { type: 'json' }
import { composeArmy, Match } from '../../src/app/match.ts'
import { PLAYER, resolveSides } from '../../src/app/sides.ts'
import { describeWork } from '../../src/app/work.ts'
import { ADVANCE, BUILDINGS, SCOUT, START, UNIT_COST } from '../../src/sim/economy/rules.ts'
import { generateMap } from '../../src/sim/map/generate.ts'
import { normalizeSettings } from '../../src/sim/map/settings.ts'
import { RESOURCES } from '../../src/sim/map/types.ts'
import { InstantPaths } from '../../src/sim/paths/service.ts'
import { UNIT_STATS, UNIT_TYPES } from '../../src/sim/units.ts'
import { worstOverlap } from '../simulacion/ayudas.ts'

const map = generateMap(normalizeSettings({ semilla: 'pruebas', tipo: 'llanura', tamano: 'pequeno', jugadores: 3 }))
const free = { primary: null, secondary: null }
const sides = resolveSides([{ civ: 'romanos', ...free }, { civ: 'vikingos', ...free }, { civ: 'egipcios', ...free }], 3, 'pruebas')
/** Una partida normal, o con un ejército ya hecho si se dice de cuántos. */
const start = (army?: number) => new Match(map, (grid) => new InstantPaths(grid), { sides, army })
const mine = (match: Match) => match.units.all.filter(match.isMine)
const villagersOf = (match: Match) => mine(match).filter(match.isVillager)
/** Deja pasar unos segundos a un ritmo de fotogramas fijo. */
function play(match: Match, seconds: number, fps = 60): void {
  for (let k = 0; k < Math.round(seconds * fps); k++) match.advance(1 / fps)
}
/** El recurso de un tipo más cercano a la base. */
function closest({ nodes, home }: Match, kind: (typeof RESOURCES)[number]): number {
  const far = (k: number) => (nodes.x[k]! - home!.x) ** 2 + (nodes.y[k]! - home!.y) ** 2
  return Array.from({ length: nodes.count }, (_, k) => k)
    .filter((k) => nodes.kind[k] === RESOURCES.indexOf(kind))
    .reduce((best, k) => (far(k) < far(best) ? k : best))
}
/** Un sitio donde quepa un edificio, no muy lejos de la base. */
function room(match: Match, type: Parameters<Match['build']>[0]): [number, number] {
  const { x, y } = match.base!
  for (let r = 5; r < 20; r++) for (let dx = -r; dx <= r; dx++) for (const dy of [-r, r]) if (match.economy.site(PLAYER, type, x + dx, y + dy).problem === null) return [x + dx, y + dy]
  throw new Error('No cabe en ningún sitio')
}
const texts = (match: Match) => match.messages.map(({ text }) => text)

/** Rutas que no llegan hasta que se abre el paso. */
class HeldPaths extends InstantPaths {
  open = false

  override has(id: number): boolean {
    return this.open && super.has(id)
  }
}

describe('principio de la partida', () => {
  it('todos empiezan igual: un centro urbano, unos aldeanos y un explorador', () => {
    const match = start()
    const { Unit } = match.units.data
    expect([...match.economy.buildings.all].map(({ type, player, done }) => [type, player, done])).toEqual([0, 1, 2].map((player) => ['centro', player, true]))
    for (const player of [0, 1, 2]) expect(match.countTypes(match.units.all.filter((id) => Unit.player[id] === player))).toEqual([{ type: 'aldeano', count: START.aldeanos }, { type: 'explorador', count: 1 }])
    expect(worstOverlap(match.simulation)).toBeLessThan(0.02)
    expect(match.me.stock).toEqual(Object.values(START.reserva))
  })

  it('un ejército se reparte según los pesos y siempre suma lo pedido', () => {
    for (const size of [0, 1, 7, 30, 100, 250, 500]) expect(composeArmy(size, tropas.ejercito)).toHaveLength(size)
    const army = composeArmy(100, tropas.ejercito)
    expect(army.filter((type) => type === 'soldado')).toHaveLength(50)
    expect(army.filter((type) => type === 'jinete')).toHaveLength(15)
  })

  it('para medir, hay sitio para 500', () => {
    const match = start(500)
    expect(mine(match)).toHaveLength(500)
    expect(worstOverlap(match.simulation)).toBeLessThan(0.02)
  })
})

describe('el tiempo', () => {
  it('va igual a 30, 60 o 144 imágenes por segundo', () => {
    const hashes = [30, 60, 144].map((fps) => {
      const match = start(30)
      match.selection.set(mine(match))
      match.move(48, 48)
      play(match, 4, fps)
      // Al contar fracciones de segundo puede quedar un paso a medias: se iguala.
      while (match.simulation.tick < 80) match.simulation.step()
      expect(match.simulation.tick).toBe(80)
      return match.simulation.hash()
    })
    expect(new Set(hashes).size).toBe(1)
  })

  it('se puede acelerar', () => {
    const match = start()
    match.speed = 4
    play(match, 2)
    expect(match.simulation.tick).toBeGreaterThan(157)
    expect(match.simulation.tick).toBeLessThan(162)
  })

  it('tras un parón no intenta recuperar todo el tiempo de golpe', () => {
    const match = start()
    match.advance(30)
    expect(match.simulation.tick).toBeLessThan(6)
  })

  it('si falta una ruta espera, y sigue en cuanto llega', () => {
    let paths!: HeldPaths
    const match = new Match(map, (grid) => (paths = new HeldPaths(grid)), { sides })
    match.selection.set(mine(match))
    match.move(map.bases[1]!.x, map.bases[1]!.y)
    play(match, 1)
    const stopped = match.simulation.tick
    expect(stopped).toBeLessThan(8)
    expect(match.between).toBeLessThanOrEqual(1)
    paths.open = true
    play(match, 1)
    expect(match.simulation.tick).toBeGreaterThan(stopped + 15)
  })
})

describe('órdenes', () => {
  it('enseña el destino y el sitio de cada unidad, y luego los borra', () => {
    const match = start(30)
    match.selection.set(mine(match).slice(0, 10))
    match.move(48, 48)
    expect(match.goals).toHaveLength(1)
    play(match, 0.2)
    expect(match.goals).toHaveLength(11)
    play(match, 1.5)
    expect(match.goals).toHaveLength(0)
  })

  it('las tropas de otro bando se miran, pero no obedecen ni se guardan en grupos', () => {
    const match = start()
    const foe = match.units.all.find((id) => !match.isMine(id))!
    match.selection.set([foe])
    expect(match.watching).toBe(true)
    match.saveGroup(1)
    match.command(null, 48, 48)
    play(match, 0.5)
    expect(match.units.isMoving(foe)).toBe(false)
    expect(match.goals).toHaveLength(0)
    expect(match.selection.group(1)).toEqual([])
  })

  it('el clic derecho hace lo que toca según lo que haya debajo', () => {
    const match = start()
    const ids = villagersOf(match)
    match.selection.set(ids)
    match.command({ kind: 'node', id: closest(match, 'madera') }, 0, 0)
    play(match, 0.2)
    expect(match.workers).toEqual([0, 5, 0, 0])
    expect(describeWork(match, ids)).toBe('5 a por madera')
    match.selection.set(ids.slice(0, 2))
    match.command({ kind: 'node', id: closest(match, 'comida') }, 0, 0)
    play(match, 0.2)
    expect(match.workers).toEqual([2, 3, 0, 0])
    expect(describeWork(match, ids)).toBe('3 a por madera y 2 a por comida')
    match.command(null, 48, 48)
    play(match, 0.2)
    expect(describeWork(match, ids)).toBe('3 a por madera y 2 de camino')
    match.stop()
    play(match, 1)
    expect(match.idle).toEqual(ids.slice(0, 2))
  })

  it('a los soldados se les manda andando aunque se pulse en un árbol', () => {
    const match = start(10)
    const soldier = mine(match)[0]!
    const node = closest(match, 'madera')
    match.selection.set([soldier])
    match.command({ kind: 'node', id: node }, match.nodes.x[node]!, match.nodes.y[node]!)
    play(match, 0.2)
    expect(match.workers).toEqual([0, 0, 0, 0])
    expect(match.units.isMoving(soldier)).toBe(true)
  })

  it('cuenta las tropas elegidas por tipo', () => {
    const match = start(100)
    const counts = Object.fromEntries(match.countTypes(mine(match)).map(({ type, count }) => [type, count]))
    expect(counts).toEqual({ aldeano: 10, soldado: 50, jinete: 15, arquero: 25 })
    expect(match.army).toHaveLength(90)
  })

  it('va pasando por los aldeanos parados, uno detrás de otro', () => {
    const match = start()
    const ids = villagersOf(match)
    expect([...ids, ids[0]].map(() => match.nextIdle())).toEqual([...ids, ids[0]])
    match.selection.set(ids)
    match.command({ kind: 'node', id: closest(match, 'madera') }, 0, 0)
    play(match, 0.2)
    expect(match.nextIdle()).toBe(-1)
  })
})

describe('edificios', () => {
  it('los aldeanos levantan una casa, se avisa y hay sitio para más gente', () => {
    const match = start()
    match.selection.set(mine(match))
    const { room: before } = match.me
    expect(match.build('casa', ...room(match, 'casa'), false)).toBe(true)
    play(match, 0.2)
    expect(match.me.stock[1]).toBe(START.reserva.madera - 40)
    expect(describeWork(match, villagersOf(match))).toBe('5 construyendo')
    play(match, 25)
    expect(match.me.room).toBe(before + 6)
    expect([...match.buildings.all].filter(({ player, done }) => player === PLAYER && done)).toHaveLength(2)
  })

  it('lo que se manda construir en pausa se ve, ocupa su sitio y se descuenta hasta que empieza', () => {
    const match = start()
    match.selection.set(mine(match))
    match.paused = true
    const [x, y] = room(match, 'casa')
    expect(match.build('casa', x, y, false)).toBe(true)
    match.simulation.order({ kind: 'build', player: 1, units: [], type: 'casa', x: 1, y: 1, later: false })
    play(match, 1)
    expect(match.planned, 'solo lo de quien juega').toEqual([{ type: 'casa', player: PLAYER, x, y, allowed: true }])
    expect(match.me.stock[1]).toBe(START.reserva.madera - 40)
    expect(match.economy.players[PLAYER]!.stock[1], 'aún no se ha pagado').toBe(START.reserva.madera)
    const { lado } = BUILDINGS.casa
    expect(match.site('casa', x + 1, y).problem).toBe('ocupado')
    expect(match.site('casa', x + lado, y).problem).toBe('pegado')
    expect(match.site('casa', x + lado + 1, y).problem).not.toBe('pegado')
    match.paused = false
    play(match, 0.2)
    expect(match.planned).toEqual([])
    expect(match.me.stock[1]).toBe(START.reserva.madera - 40)
    expect([...match.economy.buildings.all].some((building) => building.type === 'casa' && building.x === x && building.y === y)).toBe(true)
  })

  it('en pausa no se puede encargar más de lo que se puede pagar, y lo que se quita se devuelve', () => {
    const match = start()
    const seat = [...match.economy.buildings.all].find(({ player }) => player === PLAYER)!
    match.selection.setBuildings([seat.id])
    match.paused = true
    const food = match.me.stock[0]!
    const affordable = Math.floor(food / 50)
    match.train('aldeano', affordable + 3)
    expect(match.queueOf(seat)).toHaveLength(affordable)
    expect(seat.queue).toEqual([])
    expect(match.me.stock[0]).toBe(food - affordable * 50)
    match.train('aldeano')
    expect(texts(match).at(-1)).toMatch(/^Faltan/)
    match.cancel(seat, 0)
    match.cancel(seat, 0)
    expect(match.queueOf(seat)).toHaveLength(affordable - 2)
    match.paused = false
    play(match, 0.1)
    expect(seat.queue, 'al seguir queda como se veía').toHaveLength(affordable - 2)
    expect(match.me.stock[0]).toBe(food - (affordable - 2) * 50)
  })

  it('explica por qué no se puede construir', () => {
    const match = start()
    expect(match.build('casa', ...room(match, 'casa'), false), 'sin nadie elegido').toBe(false)
    match.selection.set(mine(match))
    expect(match.build('establo', 0, 0, false)).toBe(false)
    expect(texts(match).at(-1)).toBe('Llega con la Edad de la Fragua')
    expect(match.build('casa', match.base!.x, match.base!.y, false)).toBe(false)
    expect(texts(match).at(-1)).toBe('Hay algo en medio')
    match.me.stock[1] = 15
    expect(match.canPlace('casa')).toBe(false)
    expect(texts(match).at(-1)).toBe('Faltan 25 de madera')
  })

  it('el centro urbano entrena, y lo que sale va adonde se diga', () => {
    const match = start()
    const { building } = match.home!
    match.selection.set(mine(match))
    match.selection.setBuildings([building!.id])
    expect(match.selected).toEqual([])
    expect(match.chosen).toEqual([building])
    const tree = closest(match, 'madera')
    match.command({ kind: 'node', id: tree }, 0, 0)
    match.trainHere(0, 2)
    play(match, 0.2)
    expect(match.rallies).toEqual([{ x: match.nodes.x[tree]! + 0.5, z: match.nodes.y[tree]! + 0.5, player: PLAYER }])
    expect(building!.queue).toHaveLength(2)
    match.cancel(building!, 1)
    play(match, 22)
    expect(building!.queue).toHaveLength(0)
    expect(villagersOf(match)).toHaveLength(START.aldeanos + 1)
    expect(match.workers[1], 'el nuevo ya va a por madera').toBe(1)
  })

  it('no entrena ni pasa de edad sin recursos, y dice lo que falta', () => {
    const match = start()
    match.selection.setBuildings([match.home!.building!.id])
    match.me.stock.fill(10)
    match.trainHere(0, 1)
    match.advanceAge()
    expect(texts(match)).toHaveLength(2)
    for (const text of texts(match)) expect(text).toMatch(/^Faltan \d+ de /)
    play(match, 6)
    expect(match.messages, 'los avisos se borran solos').toEqual([])
  })

  it('al derribar el edificio elegido se suelta', () => {
    const match = start()
    match.selection.setBuildings([match.home!.building!.id])
    match.demolish()
    play(match, 0.2)
    expect(match.chosen).toEqual([])
    expect(match.selection.buildings).toEqual([])
    expect(match.home!.building).toBeNull()
  })

  it('los edificios de otro bando solo se miran', () => {
    const match = start()
    const other = [...match.economy.buildings.all].find(({ player }) => player !== PLAYER)!
    match.selection.setBuildings([other.id])
    expect(match.watching).toBe(true)
    match.trainHere(0, 1)
    match.demolish()
    match.command(null, 40, 40)
    play(match, 0.2)
    expect(other.queue).toEqual([])
    expect(other.rally).toBeNull()
    expect(match.economy.buildings.get(other.id)).toBe(other)
  })
})

describe('varios edificios iguales a la vez', () => {
  /** Una partida con cuarteles ya levantados y elegidos, y casas y recursos de sobra. */
  function barracks(count: number, stock = 5000) {
    const match = start()
    match.me.stock.fill(stock)
    for (let k = 0; k < 5; k++) match.economy.found('casa', PLAYER, ...room(match, 'casa'))
    const list = Array.from({ length: count }, () => match.economy.found('cuartel', PLAYER, ...room(match, 'cuartel')))
    play(match, 0.1)
    match.selection.setBuildings(list.map(({ id }) => id))
    return { match, list, waiting: () => list.map((one) => match.queueOf(one).length) }
  }

  it('cinco tropas en cinco cuarteles son una en cada uno, y salen a la vez', () => {
    const { match, waiting } = barracks(5)
    match.trainHere(0, 5)
    play(match, 0.1)
    expect(waiting()).toEqual([1, 1, 1, 1, 1])
    match.trainHere(0, 1)
    match.trainHere(0, 1)
    play(match, 0.1)
    expect(waiting(), 'de una en una también se reparten').toEqual([2, 2, 1, 1, 1])
    play(match, UNIT_STATS[UNIT_TYPES.indexOf('soldado')]!.tiempo)
    expect(match.army).toHaveLength(5)
  })

  it('a quien ya tiene trabajo le toca menos', () => {
    const { match, list, waiting } = barracks(3)
    match.selection.setBuildings([list[0]!.id])
    match.train('soldado', 3)
    match.selection.setBuildings(list.map(({ id }) => id))
    match.train('soldado', 4)
    play(match, 0.1)
    expect(waiting()).toEqual([3, 2, 2])
  })

  it('cuenta lo que tarda cada tropa, no cuántas esperan', () => {
    const { match, waiting } = barracks(2)
    match.me.age = 1
    match.train('legionario')
    match.train('soldado', 2)
    expect(waiting(), 'los dos soldados acaban antes que otro detrás del legionario').toEqual([1, 2])
  })

  it('en pausa se reparte igual, y solo lo que se puede pagar', () => {
    const { match, waiting } = barracks(4)
    const [food, wood] = UNIT_COST[UNIT_TYPES.indexOf('soldado')]!
    match.paused = true
    match.me.stock[0] = food! * 6
    match.me.stock[1] = wood! * 50
    match.train('soldado', 5)
    match.train('soldado', 5)
    expect(waiting()).toEqual([2, 2, 1, 1])
    match.train('soldado')
    expect(texts(match).at(-1)).toMatch(/^Faltan/)
    match.paused = false
    play(match, 0.1)
    expect(waiting()).toEqual([2, 2, 1, 1])
  })

  it('una cola llena no estorba a las demás', () => {
    const { match, list, waiting } = barracks(2)
    match.selection.setBuildings([list[0]!.id])
    match.train('soldado', 20)
    expect(waiting()).toEqual([START.cola, 0])
    match.selection.setBuildings(list.map(({ id }) => id))
    match.train('soldado', 20)
    expect(waiting()).toEqual([START.cola, START.cola])
    match.train('soldado')
    expect(texts(match).at(-1)).toBe('La cola está llena')
  })

  it('lo que se quita es lo que más iba a tardar en salir, y se devuelve', () => {
    const { match, list, waiting } = barracks(2)
    match.train('soldado', 3)
    const paid = match.me.stock[0]!
    match.takeBack(UNIT_TYPES.indexOf('soldado'))
    expect(waiting()).toEqual([1, 1])
    expect(match.me.stock[0]).toBeGreaterThan(paid)
    match.takeBack(UNIT_TYPES.indexOf('arquero'))
    expect(waiting(), 'de lo que no hay no se quita nada').toEqual([1, 1])
    match.cancel(list[0]!, 0)
    expect(waiting()).toEqual([0, 1])
  })

  it('la bandera se pone para todos y solo se dibuja una', () => {
    const { match, list } = barracks(3)
    match.command(null, 40, 41)
    play(match, 0.1)
    for (const { rally } of list) expect(rally).toMatchObject({ x: 40, y: 41 })
    expect(match.rallies).toEqual([{ x: 40, z: 41, player: PLAYER }])
    match.selection.setBuildings([list[1]!.id])
    match.command(null, 44, 41)
    play(match, 0.1)
    match.selection.setBuildings(list.map(({ id }) => id))
    expect(match.rallies).toHaveLength(2)
  })

  it('si cae uno se sigue mandando a los demás, y no se derriban varios de golpe', () => {
    const { match, list } = barracks(3)
    match.demolish()
    play(match, 0.1)
    expect(match.chosen).toEqual(list)
    match.economy.raze(list[1]!, -1)
    play(match, 0.1)
    expect(match.chosen).toEqual([list[0], list[2]])
    match.train('soldado', 2)
    play(match, 0.1)
    expect([list[0]!, list[2]!].map(({ queue }) => queue.length)).toEqual([1, 1])
  })

  it('con dos centros urbanos, la edad se pasa en uno solo', () => {
    const match = start()
    match.me.stock.fill(5000)
    const seats = [match.home!.building!, match.economy.found('centro', PLAYER, ...room(match, 'centro'))]
    play(match, 0.1)
    match.selection.setBuildings(seats.map(({ id }) => id))
    match.train('aldeano')
    match.advanceAge()
    match.advanceAge()
    play(match, 0.1)
    expect(seats.map(({ queue }) => [...queue])).toEqual([[UNIT_TYPES.indexOf('aldeano')], [ADVANCE]])
  })

  it('solo van juntos los propios, terminados y del mismo tipo', () => {
    const { match, list } = barracks(1)
    const foe = [...match.economy.buildings.all].find(({ player }) => player !== PLAYER)!
    expect(match.joins(list[0]!.id, 'cuartel')).toBe(true)
    expect(match.joins(list[0]!.id, 'casa')).toBe(false)
    expect(match.joins(foe.id, foe.type)).toBe(false)
    expect(match.joins(9999, 'cuartel')).toBe(false)
    match.selection.set(mine(match))
    match.build('cuartel', ...room(match, 'cuartel'), false)
    play(match, 0.1)
    const site = [...match.economy.buildings.all].find(({ done }) => !done)!
    expect(match.joins(site.id, 'cuartel')).toBe(false)
  })
})

describe('el explorador', () => {
  const { x: bx, y: by } = map.bases[0]!
  const scoutsOf = (match: Match) => mine(match).filter((id) => match.units.data.Unit.type[id] === SCOUT)
  /** Un arquero rival lo remata. */
  function lose(match: Match): void {
    const [scout] = scoutsOf(match)
    const { Position, Health } = match.units.data
    Health.now[scout!] = 1
    const archers = match.simulation.spawn(1, ['arquero'], Position.x[scout!]! + 2, Position.y[scout!]!)
    match.simulation.order({ kind: 'attack', player: 1, units: archers, foe: scout! })
    for (let k = 0; k < 600 && scoutsOf(match).length; k++) match.advance(1 / 60)
  }

  it('solo hay uno, y hasta que no se pierde no se puede entrenar otro, tampoco dos en pausa', () => {
    const match = start()
    match.selection.setBuildings([match.home!.building!.id])
    match.train('explorador')
    expect(texts(match).at(-1)).toBe('Ya tienes un explorador: solo podrás entrenar otro si lo pierdes')
    play(match, 0.2)
    expect(match.home!.building!.queue).toEqual([])
    lose(match)
    expect(texts(match)).toContain('Has perdido a tu explorador. Puedes entrenar otro en el centro urbano')
    match.paused = true
    match.train('explorador', 5)
    expect(match.queueOf(match.home!.building!)).toEqual([SCOUT])
    expect(match.refusesTraining(SCOUT)).toBe('tope')
    match.paused = false
    play(match, 21)
    expect(scoutsOf(match)).toHaveLength(1)
  })

  it('si se le señala a un rival va a verlo de cerca, sin pelear; con tropa al lado, pelea la tropa', () => {
    const match = start()
    const { Position, Fight } = match.units.data
    const [foe] = match.simulation.spawn(1, ['aldeano'], bx, by + 14)
    const [scout] = scoutsOf(match)
    play(match, 0.3)
    match.selection.set([scout!])
    expect([match.commands, match.fights, match.armed]).toEqual([true, false, false])
    match.command({ kind: 'unit', id: foe! }, 0, 0)
    expect(match.goals, 'se señala como una marcha').toMatchObject([{ foe: false }])
    play(match, 5)
    expect(Math.hypot(Position.x[scout!]! - Position.x[foe!]!, Position.y[scout!]! - Position.y[foe!]!)).toBeLessThan(2)
    expect(Fight.foe[scout!]).toBe(0)
    const [soldier] = match.simulation.spawn(PLAYER, ['soldado'], bx, by + 9)
    match.selection.set([scout!, soldier!])
    expect([match.fights, match.armed]).toEqual([true, true])
    match.command({ kind: 'unit', id: foe! }, 0, 0)
    play(match, 0.2)
    expect([Fight.foe[scout!], Fight.foe[soldier!]]).toEqual([0, foe])
  })

  it('un botón lo pone a explorar por su cuenta, y pulsado otra vez lo para', () => {
    const match = start()
    const { Position } = match.units.data
    const [scout] = scoutsOf(match)
    const [hand] = villagersOf(match)
    match.selection.set([hand!])
    match.explore()
    expect([match.scouts, match.exploring, match.queued], 'los demás no saben').toEqual([[], false, 0])
    // Con más gente elegida solo va él.
    match.selection.set([hand!, scout!])
    match.explore()
    play(match, 6)
    expect([match.exploring, match.mood]).toEqual([true, null])
    expect(match.route.ways.map(({ unit }) => unit)).toEqual([scout])
    expect([Math.hypot(Position.x[scout!]! - bx, Position.y[scout!]! - by) > 12, Math.hypot(Position.x[hand!]! - bx, Position.y[hand!]! - by) < 12]).toEqual([true, true])
    match.selection.set([scout!])
    expect(match.mood).toBe('explora')
    match.explore(true)
    expect(match.queued, 'ya estaba en ello').toBe(0)
    match.explore()
    play(match, 1)
    expect([match.exploring, match.mood, match.route.ways]).toEqual([false, null, []])
    const at = Position.x[scout!]
    play(match, 2)
    expect(Position.x[scout!]).toBe(at)
  })

  it('en pausa, el botón ya se ve pulsado, y se puede uno arrepentir', () => {
    const match = start()
    const [scout] = scoutsOf(match)
    match.selection.set([scout!])
    match.paused = true
    match.explore()
    expect([match.exploring, match.mood, match.route.ways]).toEqual([true, 'explora', []])
    match.explore()
    expect([match.exploring, match.mood]).toEqual([false, null])
    match.explore()
    match.paused = false
    play(match, 1)
    expect(match.exploring).toBe(true)
    match.paused = true
    match.move(bx + 6, by + 6)
    expect(match.exploring, 'otra orden lo interrumpe').toBe(false)
  })

  it('después de ir a donde se le diga, o antes de volver', () => {
    const match = start()
    const [scout] = scoutsOf(match)
    match.selection.set([scout!])
    match.paused = true
    match.move(bx + 6, by + 6)
    match.explore(true)
    match.move(bx + 6, by, true)
    expect([match.exploring, match.route.count, match.route.stops.length]).toEqual([false, 3, 2])
    match.paused = false
    play(match, 6)
    expect([match.exploring, match.mood, match.route.count]).toEqual([true, 'explora', 2])
  })
})

describe('combate', () => {
  const { x: bx, y: by } = map.bases[0]!
  /** Pone un grupo rival cerca de la base de quien juega. */
  const visitors = (match: Match, count: number, dx = 0, dy = 9) => match.simulation.spawn(1, Array.from({ length: count }, () => 'soldado'), bx + dx, by + dy)

  it('el clic derecho sobre un rival es atacarlo, y se señala como un ataque', () => {
    const match = start(20)
    const [foe] = visitors(match, 1, 0, 14)
    play(match, 0.3)
    match.selection.set(match.army)
    expect(match.commands).toBe(true)
    expect(match.isFoe({ kind: 'unit', id: foe! })).toBe(true)
    match.command({ kind: 'unit', id: foe! }, 0, 0)
    expect(match.goals).toMatchObject([{ foe: true }])
    play(match, 0.2)
    expect(match.army.every((id) => match.units.data.Fight.foe[id] === foe)).toBe(true)
    play(match, 8)
    expect(match.units.has(foe!)).toBe(false)
  })

  it('a un edificio rival se le ataca, y si ya no estaba se va a mirar', () => {
    const match = start(20)
    const target = [...match.economy.buildings.all].find(({ player }) => player === 1)!
    match.selection.set(match.army)
    match.lookout.open()
    play(match, 0.2)
    expect(match.isFoe({ kind: 'building', id: target.id })).toBe(true)
    match.command({ kind: 'building', id: target.id }, 0, 0)
    play(match, 0.2)
    expect(match.army.every((id) => match.units.data.Fight.foe[id] === -target.id)).toBe(true)
    match.simulation.economy.raze(target, -1)
    match.command({ kind: 'building', id: target.id }, 0, 0)
    play(match, 0.2)
    expect(match.army.some((id) => match.units.data.Fight.foe[id] === -target.id)).toBe(false)
  })

  it('un ataque se avisa una vez y dice dónde; si se ve en pantalla, de las tropas no se dice nada', () => {
    for (const seen of [false, true]) {
      const match = start(12)
      match.onScreen = () => seen
      visitors(match, 12)
      play(match, 3)
      expect(match.alarms).toHaveLength(1)
      expect(match.lastAlarm).toBe(match.alarms[0])
      expect(Math.hypot(match.lastAlarm!.x - bx, match.lastAlarm!.y - by)).toBeLessThan(16)
      const warnings = match.messages.filter(({ place }) => place)
      expect(warnings.map(({ text }) => text)).toEqual(seen ? [] : ['Atacan a tus tropas'])
      play(match, 40)
      expect(match.alarms, 'acabada la pelea, se olvida').toHaveLength(0)
    }
  })

  it('las que caen se sueltan, también de los grupos, aunque otra herede su número', () => {
    const match = start(6)
    const ids = match.army
    match.selection.set(ids)
    match.saveGroup(1)
    visitors(match, 30)
    play(match, 25)
    expect(match.army).toHaveLength(0)
    expect(match.selected).toEqual([])
    expect(match.selection.group(1)).toEqual([])
  })

  it('en pausa no pasa el tiempo, pero las órdenes esperan', () => {
    const match = start(5)
    match.selection.set(match.army)
    match.paused = true
    expect(match.waiting).toBe(0)
    match.move(48, 48)
    match.simulation.order({ kind: 'signal', player: 0, what: 'camara' })
    match.simulation.order({ kind: 'stop', player: 1, units: [] })
    play(match, 1)
    expect(match.tick).toBe(0)
    expect(match.waiting, 'solo cuentan las órdenes de quien juega').toBe(1)
    match.paused = false
    play(match, 0.3)
    expect(match.waiting).toBe(0)
    expect(match.army.every((id) => match.units.isMoving(id))).toBe(true)
  })

  it('gana quien deja a los demás sin centro urbano, y pierde quien se queda sin el suyo', () => {
    const raze = (match: Match, player: number, from: number) => {
      const { buildings } = match.simulation.economy
      match.simulation.economy.raze([...buildings.all].find((building) => building.player === player && building.type === 'centro')!, from)
      play(match, 0.2)
    }
    const winner = start()
    play(winner, 1)
    raze(winner, 1, 0)
    expect(winner.outcome).toBeNull()
    expect(texts(winner)).toContain('Rival 1 (vikingos) se queda sin centro urbano y deja la partida')
    raze(winner, 2, 0)
    expect(winner.outcome).toBe('gana')
    expect(winner.report.map(({ player }) => player)).toEqual([0, 1, 2])
    const { seconds } = winner
    play(winner, 3)
    expect(winner.seconds, 'el reloj se para').toBe(seconds)

    const loser = start()
    raze(loser, 0, 1)
    expect(loser.outcome).toBe('pierde')
    expect(mine(loser)).toEqual([])
    expect(loser.report[0]!.tally, 'retirarse no cuenta como bajas').toMatchObject({ lost: 0, ruined: 1 })
    play(loser, 1)
    expect(loser.tick, 'se puede seguir mirando').toBeGreaterThan(20)
  })

  it('con dificultad, los rivales juegan solos', () => {
    const match = new Match(map, (grid) => new InstantPaths(grid), { sides, difficulty: 'normal' })
    expect(texts(match), 'se empieza diciendo cómo se gana').toEqual(['Derriba los centros urbanos de tus rivales y protege el tuyo'])
    match.speed = 4
    play(match, 20, 30)
    expect(villagersOf(match).every((id) => match.idle.includes(id)), 'los de quien juega esperan').toBe(true)
    for (const player of [1, 2]) expect(match.economy.players[player]!.tally.trained).toBeGreaterThan(1)
  })
})
