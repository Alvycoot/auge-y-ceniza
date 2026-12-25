import { readFileSync } from 'node:fs'
import { beforeEach, describe, expect, it } from 'vitest'
import cortes from '../../src/data/cortes.json' with { type: 'json' }
import sonidos from '../../src/data/sonidos.json' with { type: 'json' }
import { Match } from '../../src/app/match.ts'
import type { Music } from '../../src/app/music.ts'
import { PLAYER, resolveSides } from '../../src/app/sides.ts'
import { Sounds, type SoundName, type Voice } from '../../src/app/sounds.ts'
import { Soundscape } from '../../src/app/soundscape.ts'
import type { View } from '../../src/render/view.ts'
import { generateMap } from '../../src/sim/map/generate.ts'
import { normalizeSettings } from '../../src/sim/map/settings.ts'
import { MAP_TYPES, RESOURCES, type ResourceId } from '../../src/sim/map/types.ts'
import { InstantPaths } from '../../src/sim/paths/service.ts'
import { RECIPES } from '../../tools/sounds/recipes.ts'

/** Lo que se ha oído, con el reloj en la mano. */
let heard: ({ name: SoundName; take: number } & Voice)[]
let clock: number
let ready: boolean
let sounds: Sounds
const names = () => heard.map(({ name }) => name)
/** Pasa un rato y devuelve lo que ha sonado, para empezar de cero. */
function rest(ms = 10_000): SoundName[] {
  const now = names()
  heard = []
  clock += ms
  return now
}

beforeEach(() => {
  heard = []
  clock = 0
  ready = true
  const speaker = {
    get ready() {
      return ready
    },
    play: (name: SoundName, take: number, voice: Voice) => void heard.push({ name, take, ...voice }),
  }
  sounds = new Sounds(() => speaker, () => clock)
  sounds.setSound({ musica: 60, efectos: 100, silencio: false })
  sounds.ear = { x: 50, z: 50, distance: 20 }
})

describe('el archivo de los sonidos', () => {
  it('tiene todos los que el juego usa, y ninguno de más (si falla: npm run sonidos)', () => {
    expect(Object.keys(cortes).sort()).toEqual(Object.keys(sonidos.tipos).sort())
    for (const [name, { takes }] of Object.entries(RECIPES)) expect(cortes[name as SoundName], name).toHaveLength(takes)
  })

  it('no se pisan unos a otros y caben en el archivo', () => {
    const cuts = Object.values(cortes).flat()
    for (const [k, [start, length]] of cuts.entries()) {
      expect(length).toBeGreaterThan(20)
      if (k > 0) expect(start!).toBeGreaterThan(cuts[k - 1]![0]! + cuts[k - 1]![1]! + 40)
    }
    // A 64 kilobits por segundo, ocho bytes son un milisegundo.
    const [start, length] = cuts.at(-1)!
    expect(readFileSync(new URL('../../public/assets/sonidos.mp3', import.meta.url)).length / 8).toBeGreaterThan(start! + length!)
  })

  it('cada paisaje tiene su fondo, con sonidos que existen', () => {
    const { ambiente, tipos } = sonidos
    for (const kind of MAP_TYPES) expect(Object.keys(ambiente[kind]).length).toBeGreaterThan(0)
    for (const table of Object.values(ambiente)) for (const [name, every] of Object.entries(table)) expect(every * 1000, name).toBeGreaterThan(tipos[name as SoundName].descanso)
  })
})

describe('los sonidos', () => {
  it('de lo que pasa a la vez en el mapa, solo se oye lo más cercano de cada cosa', () => {
    sounds.noise('espada', 62, 50)
    sounds.noise('espada', 50, 50)
    sounds.noise('espada', 40, 45)
    sounds.noise('hacha', 50, 50)
    expect(heard).toEqual([])
    sounds.flush()
    expect(names()).toEqual(['espada', 'hacha'])
    expect(heard[0]!.volume).toBeCloseTo(sonidos.tipos.espada.volumen)
    sounds.flush()
    expect(heard).toHaveLength(2)
  })

  it('lo de lejos se oye menos, y cada cosa por su lado', () => {
    const at = (x: number, z: number, distance = 20) => {
      rest()
      sounds.ear = { x: 50, z: 50, distance }
      sounds.noise('hacha', x, z)
      sounds.flush()
      return heard[0]
    }
    const [here, right, left] = [at(50, 50)!, at(64, 50)!, at(36, 50)!]
    expect(right.volume).toBeLessThan(here.volume)
    expect(left.volume).toBeCloseTo(right.volume)
    expect(here.pan).toBe(0)
    expect(right.pan).toBeCloseTo(-left.pan)
    expect(right.pan).toBeGreaterThan(0.5)
    // Con la cámara arriba se oye menos, pero se abarca más.
    expect(at(50, 50, 80)!.volume).toBeLessThan(here.volume * 0.5)
    expect(at(85, 50)).toBeUndefined()
    expect(at(85, 50, 80)).toBeDefined()
  })

  it('una batalla no se amontona', () => {
    // Dos segundos con cincuenta espadazos y diez caídos por fotograma.
    for (let k = 0; k < 120; k++) {
      for (let n = 0; n < 50; n++) sounds.noise('espada', 45 + (n % 10), 50)
      for (let n = 0; n < 10; n++) sounds.noise('caida', 45 + n, 50)
      sounds.flush()
      clock += 1000 / 60
    }
    const swords = names().filter((name) => name === 'espada').length
    expect(swords).toBeGreaterThan(15)
    expect(swords).toBeLessThan(2000 / sonidos.tipos.espada.descanso)
    // Y no siempre sale el mismo.
    expect(new Set(heard.filter(({ name }) => name === 'espada').map(({ take }) => take)).size).toBe(cortes.espada.length)
  })

  it('lo que lleva notas nunca se desafina', () => {
    for (let k = 0; k < 8; k++) {
      sounds.cue('objetivo')
      sounds.cue('orden')
      clock += 5000
    }
    expect(new Set(heard.filter(({ name }) => name === 'objetivo').map(({ rate }) => rate))).toEqual(new Set([1]))
    expect(new Set(heard.filter(({ name }) => name === 'orden').map(({ rate }) => rate)).size).toBeGreaterThan(5)
  })

  it('callan en silencio, sin volumen, y mientras el navegador no deja', () => {
    sounds.setSound({ musica: 60, efectos: 70, silencio: true })
    sounds.cue('clic')
    sounds.setSound({ musica: 60, efectos: 0, silencio: false })
    sounds.cue('clic')
    sounds.setSound({ musica: 0, efectos: 50, silencio: false })
    ready = false
    sounds.cue('clic')
    expect(heard).toEqual([])
    ready = true
    sounds.cue('clic')
    expect(heard[0]!.volume).toBeCloseTo(sonidos.tipos.clic.volumen / 4)
  })
})

describe('lo que se oye en una partida', () => {
  const map = generateMap(normalizeSettings({ semilla: 'pruebas', tipo: 'llanura', tamano: 'pequeno', jugadores: 2 }))
  const free = { primary: null, secondary: null }
  const sides = resolveSides([{ civ: 'romanos', ...free }, { civ: 'vikingos', ...free }], 2, 'pruebas')
  let match: Match
  let scape: Soundscape
  let hushed: number
  /** Una vista de mentira: solo lo que se mira para oír. */
  let view: { focus: Sounds['ear']; units: { steps: { feet: { count: number; x: number; z: number }; hooves: { count: number; x: number; z: number } } }; landscape: null }

  beforeEach(() => {
    match = new Match(map, (grid) => new InstantPaths(grid), { sides })
    hushed = 0
    const none = () => ({ count: 0, x: 0, z: 0 })
    view = { focus: { x: match.base!.x, z: match.base!.y, distance: 40 }, units: { steps: { feet: none(), hooves: none() } }, landscape: null }
    scape = new Soundscape(sounds, { hush: () => void hushed++ } as unknown as Music, view as unknown as View)
    scape.follow(match)
  })

  const mine = () => match.units.all.filter(match.isMine)
  /** Deja pasar unos segundos de partida. */
  const play = (seconds: number) => {
    for (let k = 0; k < seconds * 30; k++) {
      match.advance(1 / 30)
      scape.update(1 / 30)
      clock += 1000 / 30
    }
  }

  it('elegir y mandar suenan; soltar, no', () => {
    const villagers = mine()
    match.selection.set(villagers)
    expect(rest()).toEqual(['elegir_aldeano'])
    match.selection.set(villagers.slice(1))
    match.selection.set([])
    expect(rest()).toEqual([])
    match.selection.set(villagers)
    rest()
    match.move(match.base!.x, match.base!.y + 9)
    expect(rest()).toEqual(['orden'])
    match.assault(match.base!.x, match.base!.y + 9)
    expect(rest()).toEqual(['ataque'])
    match.selection.setBuildings([match.home!.building!.id])
    expect(rest()).toEqual(['elegir_edificio'])
    match.simulation.spawn(PLAYER, ['soldado', 'soldado'], match.base!.x, match.base!.y + 9)
    match.selection.set(match.army)
    expect(rest()).toEqual(['elegir_tropa'])
  })

  it('no es lo mismo que caiga uno de los elegidos que elegir a otro', () => {
    const villagers = mine()
    match.selection.set(villagers)
    rest()
    match.selection.drop(new Set(villagers.slice(0, 2)))
    expect(rest()).toEqual([])
  })

  it('lo que no se puede hacer suena a que no', () => {
    match.selection.set(mine())
    rest()
    match.me.stock.fill(0)
    match.build('casa', match.base!.x + 8, match.base!.y, false)
    expect(rest()).toEqual(['error'])
    expect(match.messages.at(-1)!.tone).toBe('mal')
  })

  it('avisa de lo que se entrena, de lo que se cae y del final', () => {
    match.selection.setBuildings([match.home!.building!.id])
    match.train('aldeano')
    rest()
    play(16)
    expect(names()).toContain('listo')
    rest()
    const { building } = match.home!
    match.simulation.order({ kind: 'demolish', player: 1, building: [...match.economy.buildings.all].find(({ player }) => player === 1)!.id })
    play(1)
    expect(match.outcome).toBe('gana')
    expect(names()).toContain('victoria')
    expect(hushed).toBeGreaterThan(0)
    rest()
    // Lo que se derrumbe después se oye, pero ya no es noticia.
    match.simulation.order({ kind: 'demolish', player: PLAYER, building: building!.id })
    play(1)
    expect(names()).toContain('derrumbe')
    expect(names()).not.toContain('perdido')
    expect(names()).not.toContain('derrota')
  })

  it('una tropa que anda se oye según la gente que lleva, y en pausa no', () => {
    const { feet, hooves } = view.units.steps
    const { x, z } = view.focus!
    Object.assign(feet, { count: 2, x: 2 * x, z: 2 * z })
    scape.update(1)
    expect(rest()).toEqual([])
    Object.assign(feet, { count: 8, x: 8 * x, z: 8 * z })
    scape.update(1)
    const few = heard[0]!
    expect(few.name).toBe('pasos')
    rest()
    Object.assign(feet, { count: 60, x: 60 * x, z: 60 * z })
    Object.assign(hooves, { count: 1, x, z })
    scape.update(1)
    expect(names()).toEqual(['pasos', 'cascos'])
    expect(heard[0]!.volume).toBeGreaterThan(few.volume)
    rest()
    match.paused = true
    scape.update(1)
    expect(rest()).toEqual([])
  })

  it('un árbol talado cruje al caer, y una mina no', () => {
    const { nodes, simulation } = match
    const far = (k: number) => Math.hypot(nodes.x[k]! - match.base!.x, nodes.y[k]! - match.base!.y)
    const fell = (what: ResourceId) => {
      const node = Array.from({ length: nodes.count }, (_, k) => k)
        .filter((k) => nodes.kind[k] === RESOURCES.indexOf(what))
        .reduce((best, k) => (far(k) < far(best) ? k : best))
      // Van hasta allí para verlo, y se marchan justo después.
      match.selection.set(mine())
      match.move(nodes.x[node]! - 1, nodes.y[node]!)
      play(12)
      rest()
      while (nodes.left[node]! > 0) simulation.economy.nodes.take(node)
      match.move(match.base!.x, match.base!.y + 5)
      play(1)
      return rest()
    }
    expect(fell('madera')).toContain('arbol')
    expect(fell('oro')).not.toContain('arbol')
  })
})
