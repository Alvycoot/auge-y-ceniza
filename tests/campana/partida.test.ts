import { describe, expect, it, vi } from 'vitest'
import { missionSides } from '../../src/app/campaign.ts'
import { Match } from '../../src/app/match.ts'
import { canOpen, Keeper, Saves, type Card, type SavedGame, type Shelf } from '../../src/app/saves.ts'
import { Talk } from '../../src/app/talk.ts'
import type { Difficulty } from '../../src/sim/ai/levels.ts'
import { generateMap } from '../../src/sim/map/generate.ts'
import { CAMPAIGN, MISSION_IDS, MISSIONS, type MissionId, type MissionRules } from '../../src/sim/missions/mission.ts'
import type { Line, Script } from '../../src/sim/missions/script.ts'
import { InstantPaths } from '../../src/sim/paths/service.ts'
import type { WalkGrid } from '../../src/sim/paths/walk-grid.ts'

const paths = (grid: WalkGrid) => new InstantPaths(grid)
const maps = Object.fromEntries(MISSION_IDS.map((id) => [id, generateMap(MISSIONS[id].mapa)]))
function start(id: MissionId, difficulty: Difficulty = 'normal'): Match {
  const mission: MissionRules = { id, difficulty }
  return new Match(maps[id]!, paths, { sides: missionSides(id), mission })
}
function play(match: Match, seconds: number): void {
  for (let k = 0; k < seconds * 60; k++) match.advance(1 / 60)
}
const texts = (match: Match) => match.messages.map(({ text }) => text)
const goalOf = (match: Match, id: string) => match.simulation.script!.goals.get(id)!

describe('jugar una misión', () => {
  it('empieza con lo que dice el guion y sin nada de más', () => {
    const match = start('paso')
    expect([...match.simulation.economy.buildings.all].filter(({ player, type }) => player === 0 && type === 'centro')).toEqual([])
    expect(match.countTypes(match.units.all.filter(match.isMine)).map(({ type }) => type)).toContain('carreta')
    expect(match.difficulty).toBe('normal')
    // Sin centro urbano, la tecla de la base lleva a donde está casi toda la gente, y no al punto medio entre las tres carretas.
    const [x, y] = MISSIONS.paso.sitios.salida!
    expect(match.home).toMatchObject({ building: null })
    expect(Math.hypot(match.home!.x - x!, match.home!.y - y!)).toBeLessThan(6)
    expect(match.nameOf(0)).toBe('Tú')
    expect(match.nameOf(1)).toBe(CAMPAIGN.nombre)
  })

  it('en los tres pozos solo cuentan los dos bandos que hay, aunque el mapa tenga cuatro bases', () => {
    const match = start('pozos')
    play(match, 1)
    expect(match.simulation.map.bases).toHaveLength(4)
    match.simulation.script!.outcome = { won: true, reason: '' }
    play(match, 1)
    expect(match.report.map(({ player }) => player)).toEqual([0, 1])
  })

  it('mover la vista cumple el primer objetivo, y solo entonces se abre el siguiente', () => {
    const match = start('lumbre')
    play(match, 2)
    expect(match.objectives().map(({ id }) => id)).toEqual(['camara', 'nadie'])
    match.signal('otra cosa')
    play(match, 1)
    expect(goalOf(match, 'camara').state).toBe('abierto')
    const notify = vi.fn()
    match.onMessages = notify
    match.signal('camara')
    play(match, 1)
    expect(texts(match)).toEqual(['Objetivo cumplido: Mira a tu alrededor'])
    expect(notify).toHaveBeenCalled()
    // El cumplido se queda un rato a la vista y luego se retira. En la lista completa sigue.
    expect(match.objectives().map(({ id }) => id)).toEqual(['camara', 'bayas', 'nadie'])
    expect(match.beacons).toMatchObject([{ x: 22.5, z: 16.5, main: true }])
    play(match, 10)
    expect(match.objectives().map(({ id }) => id)).toEqual(['bayas', 'nadie'])
    expect(match.objectives(true).map(({ id }) => id)).toEqual(['camara', 'bayas', 'nadie'])
  })

  it('avisa una sola vez de cómo ha acabado', () => {
    for (const won of [true, false]) {
      const match = start('lumbre')
      const finished = vi.fn()
      match.onFinish = finished
      play(match, 1)
      match.simulation.script!.outcome = { won, reason: 'Por la prueba.' }
      play(match, 3)
      expect(match.outcome).toBe(won ? 'gana' : 'pierde')
      expect(finished).toHaveBeenCalledTimes(1)
      expect([match.beacons, match.messages]).toEqual([[], []])
    }
  })
})

describe('los diálogos', () => {
  const line = (text: string, tick: number): Line => ({ who: 'marcia', text, place: null, tick })
  const talkOf = (...log: Line[]) => ({ log, talk: new Talk({ log } as unknown as Script) })

  it('cada frase dura según lo larga que es, y la última se queda un poco más', () => {
    const [short, long] = [line('Bien.', 0), line('Una frase bastante más larga, que cuesta más leer que la de antes.', 0)]
    const { talk } = talkOf(short, long)
    const shown = [0, 0]
    while (talk.line) {
      shown[talk.read]! += 0.1
      talk.advance(0.1)
    }
    expect(shown[0]).toBeGreaterThan(2)
    expect(shown[0]).toBeLessThan(4)
    expect(shown[1]).toBeGreaterThan(9)
    expect(shown[1]).toBeLessThan(14)
  })

  it('se puede pasar a la siguiente, y repetir lo último que se ha contado', () => {
    const { log, talk } = talkOf(line('Uno', 0), line('Dos', 40), line('Tres', 40))
    expect([talk.line!.text, talk.more]).toEqual(['Uno', true])
    talk.next()
    talk.next()
    expect([talk.line!.text, talk.more]).toEqual(['Tres', false])
    talk.next()
    talk.next()
    expect([talk.line, talk.read]).toEqual([null, 3])
    // Lo de «Dos» y «Tres» se dijo a la vez.
    talk.again()
    expect(talk.line!.text).toBe('Dos')
    talk.next()
    talk.next()
    expect(talk.advance(0.1)).toBe(true)
    expect(talk.advance(0.1), 'nada nuevo').toBe(false)
    log.push(line('Cuatro', 90))
    expect(talk.advance(0.1), 'hay que enseñarla').toBe(true)
    expect(talk.line!.text).toBe('Cuatro')
  })

  it('en pausa nadie sigue hablando', () => {
    const match = start('lumbre')
    match.paused = true
    play(match, 60)
    expect(match.talk!.read).toBe(0)
    match.paused = false
    play(match, 15)
    expect(match.talk!.read).toBeGreaterThan(0)
  })
})

/** Un almacén en la memoria. Copia lo que le dan, como el del navegador. */
function memory(): Shelf {
  const [cards, games] = [new Map<string, Card>(), new Map<string, SavedGame>()]
  return {
    list: async () => [...cards.values()],
    read: async (id) => structuredClone(games.get(id)),
    async write(card, game) {
      cards.set(card.id, structuredClone(card))
      games.set(card.id, structuredClone(game))
    },
    async remove(ids) {
      for (const id of ids) for (const shelf of [cards, games]) shelf.delete(id)
    },
  }
}

describe('guardar una misión', () => {
  it('sigue por donde iba, también lo que se estaba diciendo', async () => {
    const saves = new Saves(memory())
    const keeper = new Keeper(saves, { camera: () => ({ x: 1, z: 2, distance: 30 }), photo: async () => null })
    const match = start('lumbre', 'dificil')
    keeper.follow(match)
    play(match, 1)
    match.nextLine()
    match.signal('camara')
    play(match, 2)
    const wish = keeper.save(false)
    keeper.update(performance.now())
    await wish
    const [card] = saves.cards!
    expect(card).toMatchObject({ difficulty: 'dificil', mission: { id: 'lumbre', version: MISSIONS.lumbre.version } })
    expect(canOpen(card!)).toBe(true)
    expect(canOpen({ ...card!, mission: { id: 'lumbre', version: MISSIONS.lumbre.version + 1 } }), 'el guion ha cambiado').toBe(false)
    expect(canOpen({ ...card!, mission: { id: 'perdida' as MissionId, version: 1 } }), 'la misión ya no existe').toBe(false)

    const { match: saved } = (await saves.read(card!.id))!
    const again = new Match(maps.lumbre!, paths, { sides: card!.sides, mission: { id: card!.mission!.id, difficulty: card!.difficulty }, saved })
    expect(again.paused).toBe(true)
    expect([again.talk!.read, again.talk!.line]).toEqual([match.talk!.read, match.talk!.line])
    expect(again.objectives()).toEqual(match.objectives())
    expect(again.beacons).toEqual(match.beacons)
    again.paused = false
    for (const one of [match, again]) play(one, 60)
    expect(again.simulation.hash()).toBe(match.simulation.hash())
    expect(again.simulation.script!.log).toEqual(match.simulation.script!.log)
  })
})
