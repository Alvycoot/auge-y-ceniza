import { describe, expect, it, vi } from 'vitest'
import { Match, RECORD } from '../../src/app/match.ts'
import { canOpen, EVERY, FORMAT, Keeper, KEPT, Saves, troubleText, type Card, type SavedGame, type Shelf } from '../../src/app/saves.ts'
import { lifeOf } from '../../src/app/sheet.ts'
import { PLAYER, resolveSides } from '../../src/app/sides.ts'
import { prepareTrial } from '../../src/app/trials.ts'
import { plotsAround } from '../../src/sim/ai/plots.ts'
import { describeWork, loadsOf } from '../../src/app/work.ts'
import { generateMap } from '../../src/sim/map/generate.ts'
import { normalizeSettings } from '../../src/sim/map/settings.ts'
import { SCOUT } from '../../src/sim/economy/rules.ts'
import { InstantPaths } from '../../src/sim/paths/service.ts'
import type { WalkGrid } from '../../src/sim/paths/walk-grid.ts'
import { TICKS } from '../../src/sim/ticks.ts'

const map = generateMap(normalizeSettings({ semilla: 'guardar', tipo: 'llanura', tamano: 'pequeno', jugadores: 2 }))
const free = { primary: null, secondary: null }
const sides = resolveSides([{ civ: 'romanos', ...free }, { civ: 'vikingos', ...free }], 2, 'guardar')
const paths = (grid: WalkGrid) => new InstantPaths(grid)
const start = () => new Match(map, paths, { sides, difficulty: 'normal' })
function play(match: Match, seconds: number): void {
  for (let k = 0; k < seconds * 60; k++) match.advance(1 / 60)
}

/** Un almacén en la memoria. Copia lo que le dan, como el del navegador. */
class Memory implements Shelf {
  readonly cards = new Map<string, Card>()
  readonly games = new Map<string, SavedGame>()
  broken: Error | null = null

  private check(): void {
    if (this.broken) throw this.broken
  }

  async list() {
    this.check()
    return [...this.cards.values()]
  }

  async read(id: string) {
    this.check()
    return structuredClone(this.games.get(id))
  }

  async write(card: Card, game: SavedGame) {
    this.check()
    const copy = structuredClone([card, game] as const)
    this.cards.set(card.id, copy[0])
    this.games.set(card.id, copy[1])
  }

  async remove(ids: readonly string[]) {
    this.check()
    for (const id of ids) {
      this.cards.delete(id)
      this.games.delete(id)
    }
  }
}

/** Como la de verdad, lleva más cosas que no se pueden copiar. */
const camera = { x: 30, z: 40, distance: 25, terrain: { heightAt: () => 0 } }
function setUp(shelf = new Memory(), photo: () => Promise<Blob | null> = async () => null) {
  const saves = new Saves(shelf)
  const keeper = new Keeper(saves, { camera: () => camera, photo })
  /** Pide que se guarde y deja pasar un fotograma. */
  const save = async (auto: boolean) => {
    const wish = keeper.save(auto)
    keeper.update(performance.now())
    await wish
  }
  return { shelf, saves, keeper, save }
}
const settle = () => new Promise((resolve) => setTimeout(resolve, 0))

describe('seguir una partida guardada', () => {
  it('conserva los grupos, la velocidad y lo que se sabía del mapa, y empieza en pausa', () => {
    const match = start()
    match.selection.set(match.idle.slice(0, 2))
    match.saveGroup(3)
    match.speed = 2
    play(match, 40)
    const saved = structuredClone(match.save())
    const again = new Match(map, paths, { sides, difficulty: 'normal', saved })
    expect(again.paused).toBe(true)
    expect(again.speed).toBe(2)
    expect(again.selection.group(3)).toEqual(match.selection.group(3))
    expect(again.seconds).toBe(match.seconds)
    expect(again.gone).toEqual(match.gone)
    expect(again.buildings.all).toEqual(match.buildings.all)
    expect(again.messages).toEqual([])
    expect(again.history).toEqual(match.history)
    again.paused = false
    for (const one of [match, again]) while (one.seconds < 110) one.advance(1 / 60)
    expect(again.tick).toBe(match.tick)
    expect(again.simulation.hash()).toBe(match.simulation.hash())
    // Lo que se enseña en la gráfica del final sigue como si no se hubiera cortado.
    expect(again.history).toEqual(match.history)
    expect(match.history.army).toHaveLength(110 / RECORD + 1)
    expect(match.history.gathered.at(-1)![0]).toBeGreaterThanOrEqual(0)
  })

  it('en pausa no pasa el tiempo hasta que se sigue', () => {
    const match = start()
    play(match, 5)
    const again = new Match(map, paths, { sides, difficulty: 'normal', saved: match.save() })
    play(again, 5)
    expect(again.tick).toBe(match.tick)
  })

  it('si lo guardado está roto, falla en vez de abrirse a medias', () => {
    const saved = start().save()
    expect(() => new Match(map, paths, { sides, difficulty: 'normal', saved: { ...saved, simulation: { ...saved.simulation, units: undefined as never } } })).toThrow()
  })

  it('un árbol talado que aún no ha visto quien juega sigue sin verse como talado', () => {
    const match = start()
    play(match, 1)
    const { nodes } = match.economy
    const { sight } = match.simulation
    const far = Array.from({ length: nodes.count }, (_, k) => k).find((node) => !sight.ever[PLAYER]![nodes.cellOf(node)])!
    while (!nodes.take(far));
    play(match, 1)
    expect(match.gone).not.toContain(far)
    const again = new Match(map, paths, { sides, difficulty: 'normal', saved: match.save() })
    expect(again.gone).toEqual(match.gone)
    again.reveal()
    expect(again.gone).toContain(far)
  })
})

describe('guardar en el navegador', () => {
  it('guarda la ficha con todo lo que se enseña en la lista', async () => {
    const { shelf, saves, keeper, save } = setUp()
    const match = start()
    keeper.follow(match)
    play(match, 20)
    await save(false)
    const [card] = saves.cards!
    expect(card).toMatchObject({ auto: false, format: FORMAT, settings: map.settings, fingerprint: map.report.fingerprint, difficulty: 'normal', seconds: 20, age: 0 })
    expect(card!.sides).toEqual(sides)
    expect(canOpen(card!)).toBe(true)
    const game = await saves.read(card!.id)
    expect(game!.camera).toEqual({ x: 30, z: 40, distance: 25 })
    expect(new Match(map, paths, { sides, difficulty: 'normal', saved: game!.match }).simulation.hash()).toBe(match.simulation.hash())
    expect([...shelf.games.keys()]).toEqual([card!.id])
  })

  it('se guarda sola en cuanto hay algo que perder y luego cada minuto, siempre en el mismo hueco', async () => {
    const { shelf, keeper } = setUp()
    const match = start()
    keeper.follow(match)
    const now = performance.now()
    /** Deja pasar un fotograma y dice cuántos segundos llevaba lo último que se guardó. */
    const saved = async (time: number) => {
      keeper.update(now + time)
      await settle()
      return [...shelf.cards.values()].map(({ seconds }) => seconds)
    }
    play(match, 29)
    expect(await saved(0)).toEqual([])
    play(match, 2)
    expect(await saved(100)).toEqual([31])
    const [{ id }] = [...shelf.cards.values()] as [Card]
    play(match, 5)
    expect(await saved(EVERY / 2)).toEqual([31])
    expect(await saved(EVERY * 2)).toEqual([36])
    expect([...shelf.cards.values()]).toMatchObject([{ auto: true, id }])
  })

  it.each(['paused', 'held'] as const)('al parar el juego se guarda en el momento, y no se repite mientras siga parado (%s)', async (way) => {
    const { shelf, keeper } = setUp()
    const match = start()
    keeper.follow(match)
    play(match, 40)
    keeper.update(performance.now())
    await settle()
    play(match, 3)
    match[way] = true
    const write = vi.spyOn(shelf, 'write')
    for (let k = 0; k < 4; k++) {
      keeper.update(performance.now() + EVERY * k)
      await settle()
    }
    expect(write).toHaveBeenCalledOnce()
    expect([...shelf.cards.values()]).toMatchObject([{ auto: true, seconds: 43 }])
  })

  it('las órdenes que se dan en pausa tampoco se pierden al cerrar', async () => {
    const { shelf, keeper } = setUp()
    const match = start()
    keeper.follow(match)
    play(match, 40)
    match.paused = true
    keeper.update(performance.now())
    await settle()
    const before = match.queued
    match.simulation.order({ kind: 'stop', player: PLAYER, units: match.idle.slice(0, 1) })
    keeper.rescue()
    await settle()
    const [game] = [...shelf.games.values()]
    expect(game!.match.simulation.commands).toHaveLength(before + 1)
  })

  it('una partida abierta no se vuelve a guardar hasta que pasa un minuto', async () => {
    const { shelf, saves, keeper, save } = setUp()
    const match = start()
    play(match, 40)
    keeper.follow(match)
    await save(false)
    keeper.follow(match, saves.cards![0])
    keeper.update(performance.now())
    await settle()
    expect(shelf.cards.size).toBe(1)
    play(match, 1)
    keeper.update(performance.now() + EVERY + 100)
    await settle()
    expect(shelf.cards.size).toBe(2)
  })

  it('si no se puede guardar sola, avisa una vez y no más', async () => {
    const { shelf, keeper } = setUp()
    const match = start()
    keeper.follow(match)
    const now = performance.now()
    play(match, 31)
    shelf.broken = new Error('no hay almacén')
    keeper.update(now)
    await settle()
    expect(match.messages.map(({ text }) => text)).toEqual(['La partida no se está guardando. Este navegador no deja guardar partidas'])
    play(match, 6)
    expect(match.messages).toEqual([])
    keeper.update(now + EVERY * 2 + 200)
    await settle()
    expect(match.messages).toEqual([])
  })

  it('una partida recién empezada no gasta un hueco', async () => {
    const { shelf, keeper } = setUp()
    const match = start()
    keeper.follow(match)
    play(match, 10)
    keeper.update(performance.now() + EVERY * 2)
    keeper.rescue()
    await settle()
    expect(shelf.cards.size).toBe(0)
  })

  it('solo conserva las últimas que se guardaron solas; las hechas a mano no se tocan', async () => {
    const { shelf, saves, keeper, save } = setUp()
    const clock = vi.spyOn(Date, 'now')
    let hour = 1_800_000_000_000
    clock.mockImplementation(() => (hour += 1000))
    const match = start()
    keeper.follow(match)
    await save(false)
    const manual = saves.cards![0]!.id
    const autos: string[] = []
    for (let k = 0; k < KEPT + 2; k++) {
      keeper.follow(match)
      await save(true)
      autos.unshift(saves.cards![0]!.id)
    }
    expect(saves.cards!.map(({ id }) => id)).toEqual([...autos.slice(0, KEPT), manual])
    // Igual en una página recién abierta, que aún no ha leído la lista.
    const later = setUp(shelf)
    later.keeper.follow(match)
    await later.save(true)
    expect(later.saves.cards!.map(({ id }) => id).slice(1)).toEqual([...autos.slice(0, KEPT - 1), manual])
    expect(shelf.cards.size).toBe(KEPT + 1)
    clock.mockRestore()
  })

  it('al abrir una que se guardó sola se sigue en su hueco; si era a mano, en uno nuevo', async () => {
    const { saves, keeper, save } = setUp()
    const match = start()
    keeper.follow(match)
    await save(true)
    await save(false)
    const auto = saves.cards!.find((card) => card.auto)!
    const manual = saves.cards!.find((card) => !card.auto)!
    keeper.follow(start(), auto)
    await save(true)
    expect(saves.cards!.filter((card) => card.auto).map(({ id }) => id)).toEqual([auto.id])
    keeper.follow(start(), manual)
    await save(true)
    expect(saves.cards).toHaveLength(3)
  })

  it('al cerrar la página se guarda sin esperar al siguiente fotograma, y una sola vez', async () => {
    const last = new Blob(['foto'])
    const { shelf, keeper } = setUp(new Memory(), async () => last)
    const match = start()
    keeper.follow(match)
    play(match, 31)
    keeper.update(performance.now())
    await settle()
    play(match, 9)
    keeper.rescue()
    await settle()
    // Sin tiempo para hacer otra, lleva la última foto que hubiera.
    expect([...shelf.cards.values()]).toMatchObject([{ auto: true, seconds: 40, photo: { size: last.size } }])
    const write = vi.spyOn(shelf, 'write')
    keeper.rescue()
    expect(write).not.toHaveBeenCalled()
    play(match, 1)
    keeper.rescue()
    expect(write).toHaveBeenCalledOnce()
  })

  it('si se cierra mientras llega la foto, lo de antes no pisa a lo más nuevo', async () => {
    let arrive!: (photo: Blob | null) => void
    const { shelf, keeper } = setUp(new Memory(), () => new Promise((resolve) => (arrive = resolve)))
    const match = start()
    keeper.follow(match)
    play(match, 40)
    keeper.update(performance.now())
    play(match, 2)
    keeper.rescue()
    keeper.follow(null)
    arrive(null)
    await settle()
    expect([...shelf.cards.values()]).toMatchObject([{ auto: true, seconds: 42 }])
  })

  it('cuando la partida acaba, deja de ofrecerse', async () => {
    const { saves, keeper, save } = setUp()
    const match = start()
    keeper.follow(match)
    await save(true)
    await save(false)
    match.simulation.order({ kind: 'demolish', player: 1, building: [...match.economy.buildings.all].find(({ player }) => player === 1)!.id })
    play(match, 1)
    expect(match.outcome).toBe('gana')
    keeper.update(performance.now())
    await settle()
    expect(saves.cards!.map(({ auto }) => auto)).toEqual([false])
    await save(true)
    expect(saves.cards).toHaveLength(1)
  })

  it('espera a que lleguen las rutas pedidas, pero no para siempre', async () => {
    const { shelf, keeper } = setUp()
    const match = start()
    keeper.follow(match)
    vi.spyOn(match, 'settled', 'get').mockReturnValue(false)
    const now = performance.now()
    const wish = keeper.save(true)
    keeper.update(now + 500)
    await settle()
    expect(shelf.cards.size).toBe(0)
    keeper.update(now + 5000)
    await wish
    expect(shelf.cards.size).toBe(1)
  })

  it('la foto no es imprescindible: si falla o no llega nunca, se guarda sin ella', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout'] })
    for (const photo of [() => Promise.reject(new Error('sin foto')), () => new Promise<null>(() => {})]) {
      const { shelf, keeper } = setUp(new Memory(), photo)
      keeper.follow(start())
      const wish = keeper.save(false)
      keeper.update(performance.now())
      await vi.advanceTimersByTimeAsync(2000)
      await wish
      expect([...shelf.cards.values()]).toMatchObject([{ auto: false, photo: null }])
    }
    vi.useRealTimers()
  })

  it('si no se puede guardar lo dice, y quien lo pidió se entera', async () => {
    const { shelf, saves, keeper, save } = setUp()
    const match = start()
    keeper.follow(match)
    shelf.broken = new DOMException('lleno', 'QuotaExceededError')
    await expect(save(false)).rejects.toThrow('lleno')
    expect(saves.trouble).toContain('No queda sitio')
    shelf.broken = null
    await save(false)
    expect(saves.trouble).toBeNull()
    expect(troubleText(new Error('otro'))).toContain('no deja')
  })

  it('las de un formato que ya no vale no se pueden abrir, pero sí borrar', async () => {
    const { shelf, saves, keeper, save } = setUp()
    keeper.follow(start())
    await save(false)
    const old = { ...saves.cards![0]!, format: FORMAT - 1 }
    shelf.cards.set(old.id, old)
    await saves.refresh()
    expect(canOpen(saves.cards![0]!)).toBe(false)
    await saves.remove(old.id)
    expect(saves.cards).toEqual([])
    expect(shelf.games.size).toBe(0)
  })
})

describe('partidas de prueba', () => {
  /** Prepara una y la abre como quien pulsa en «Continuar». */
  async function open(name: string): Promise<Match> {
    const saves = new Saves(new Memory())
    expect(await prepareTrial(saves, name)).toBe(true)
    const [card] = saves.cards!
    const { match: saved } = (await saves.read(card!.id))!
    return new Match(generateMap(card!.settings), paths, { sides: card!.sides, difficulty: card!.difficulty, saved })
  }

  it('se preparan, quedan guardadas y se pueden seguir', async () => {
    const match = await open('cuarteles')
    expect(match.buildings.all.filter(({ id }) => match.joins(id, 'cuartel'))).toHaveLength(6)
    const saves = new Saves(new Memory())
    expect(await prepareTrial(saves, 'toString'), 'las que no existen no hacen nada').toBe(false)
    expect(saves.cards ?? []).toHaveLength(0)
  })

  it('la de la ficha trae aldeanos en todas las tareas, tropas heridas y rivales a la vista', async () => {
    const match = await open('ficha')
    const villagers = match.units.all.filter((id) => match.isMine(id) && match.isVillager(id))
    for (const task of ['madera', 'comida', 'oro', 'piedra', 'cultivos', 'construyendo', 'sin trabajo']) expect(describeWork(match, villagers)).toContain(task)
    expect(loadsOf(match, villagers).every(({ load }) => load > 0)).toBe(true)
    const { now, whole } = lifeOf(match.units, match.army)
    expect(now).toBeLessThan(whole)
    expect(match.units.all.filter((id) => !match.isMine(id) && match.shows(id)).length).toBeGreaterThan(0)
  })

  it('la de las órdenes en fila trae aldeanos parados, un ejército y tres casas rivales, que caen en el orden en el que se señalan', async () => {
    const match = await open('cadena')
    match.paused = false
    const houses = () => match.buildings.all.filter(({ player }) => player !== PLAYER)
    const [a, b, c] = houses().map(({ id }) => id)
    expect(houses()).toHaveLength(3)
    expect(match.idle.length).toBeGreaterThan(5)
    match.selection.set(match.army)
    for (const id of [b!, c!, a!]) {
      const { x, y } = houses().find((house) => house.id === id)!
      match.command({ kind: 'building', id }, x, y, true)
    }
    const fallen: number[] = []
    for (let k = 0; k < 120 * TICKS && fallen.length < 3; k++) {
      match.advance(1 / TICKS)
      const left = new Set(houses().map(({ id }) => id))
      for (const id of [a!, b!, c!]) if (!left.has(id) && !fallen.includes(id)) fallen.push(id)
    }
    expect(fallen).toEqual([b, c, a])
  })

  it('la del centro urbano trae dos cultivos a cada lado, ya trabajados, y con lo que hay se le da la vuelta entera', async () => {
    const match = await open('centro')
    match.paused = false
    const center = match.buildings.all.find(({ player, type }) => player === PLAYER && type === 'centro')!
    const fields = () => [...match.economy.buildings.all].filter(({ player, type, done }) => player === PLAYER && type === 'cultivo' && done)
    expect(fields()).toHaveLength(4)
    for (let k = 0; k < 10 * TICKS; k++) match.advance(1 / TICKS)
    expect(fields().every(({ farmer }) => farmer >= 0)).toBe(true)
    match.selection.set(match.idle)
    const free = plotsAround(center).filter(({ x, y }) => match.site('cultivo', x, y).problem === null)
    expect(free).toHaveLength(8)
    for (const { x, y } of free) expect(match.build('cultivo', x, y, true)).toBe(true)
    for (let k = 0; k < 60 * TICKS && fields().length < 12; k++) match.advance(1 / TICKS)
    expect(fields()).toHaveLength(12)
  })

  it('la del explorador trae tres torres rivales: las ve sin que lo alcancen, cae si se mete entre ellas y sale otro', async () => {
    const match = await open('explorador')
    match.paused = false
    const { Position, Unit, Health } = match.units.data
    const scoutsOf = () => match.units.all.filter((id) => match.isMine(id) && Unit.type[id] === SCOUT)
    const towers = () => match.buildings.all.filter(({ player }) => player !== PLAYER)
    const [scout] = scoutsOf()
    expect(towers(), 'al empezar no se sabe que están').toHaveLength(0)
    match.selection.set([scout!])
    match.command(null, Position.x[scout!]! + 10, Position.y[scout!]!)
    for (let k = 0; k < 4 * TICKS; k++) match.advance(1 / TICKS)
    expect(towers()).toHaveLength(3)
    expect(Health.now[scout!]).toBe(75)
    const [x, y] = [towers().reduce((sum, tower) => sum + tower.x + 1, 0) / 3, towers().reduce((sum, tower) => sum + tower.y + 1, 0) / 3]
    match.command(null, x, y)
    for (let k = 0; k < 20 * TICKS && scoutsOf().length; k++) match.advance(1 / TICKS)
    expect(scoutsOf()).toHaveLength(0)
    match.selection.setBuildings([match.home!.building!.id])
    match.train('explorador')
    for (let k = 0; k < 21 * TICKS; k++) match.advance(1 / TICKS)
    expect(scoutsOf()).toHaveLength(1)
  })

  it('la de las torres trae tres propias, una rival a la vista y a quién disparar', async () => {
    const match = await open('torres')
    const towers = [...match.buildings.all].filter(({ type }) => type === 'torre')
    expect(towers.filter(({ player }) => player === PLAYER)).toHaveLength(3)
    expect(towers).toHaveLength(4)
    const raiders = match.units.all.filter((id) => !match.isMine(id) && match.shows(id))
    expect(raiders).toHaveLength(8)
    match.paused = false
    for (let k = 0; k < 5 * TICKS; k++) match.advance(1 / TICKS)
    expect(raiders.filter((id) => match.units.data.Health.now[id]! < 60).length).toBeGreaterThan(3)
  })
})
