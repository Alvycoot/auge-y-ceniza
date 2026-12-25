import sonidos from '../data/sonidos.json' with { type: 'json' }
import type { Listener, Stage, View } from '../render/view.ts'
import type { Trade } from '../render/units/unit-view.ts'
import { isWalkable, VILLAGER } from '../sim/economy/rules.ts'
import type { GameEvent } from '../sim/events.ts'
import { RESOURCES } from '../sim/map/types.ts'
import type { Line } from '../sim/missions/script.ts'
import { createRng } from '../sim/random.ts'
import { UNIT_TYPES, type UnitType } from '../sim/units.ts'
import type { Match } from './match.ts'
import type { Music } from './music.ts'
import { PLAYER } from './sides.ts'
import type { SoundName, Sounds } from './sounds.ts'

const WORK: Record<Trade, SoundName> = { comida: 'bayas', madera: 'hacha', oro: 'pico', piedra: 'pico', cultivo: 'azada', obra: 'martillo' }
const WEAPON: Partial<Record<UnitType, SoundName>> = { aldeano: 'hacha', carro: 'arco', arquero: 'arco', catapulta: 'catapulta' }
/** Al caer se rompen, en vez de desplomarse. */
const MACHINES: readonly UnitType[] = ['catapulta', 'carreta']
const WOOD = RESOURCES.indexOf('madera')

/** Lo que se oye trabajar a la gente en los menús, donde solo acompaña. */
const QUIET = 0.5
/** Con menos soldados andando no se oye nada, y segundos entre una pisada y otra. */
const FEW = 4
const STEP = { feet: 0.42, hooves: 0.36 }
/** Milisegundos que la música baja para dejar oír lo importante. */
const HUSH: Partial<Record<SoundName, number>> = { victoria: 6000, derrota: 6000, edad: 2600 }
/** A partir de cuánto se nota que amanece, y segundos entre dos miradas a si hay agua cerca. */
const DAWN = 0.35
const LOOK = 1

/** Lo que se oye en cada pantalla: lo que pasa en la partida, lo que manda quien juega y el campo de fondo. */
export class Soundscape implements Listener {
  private readonly sounds: Sounds
  private readonly music: Music
  private readonly view: View
  private readonly rng = createRng('fondo')
  private match: Match | null = null
  /** Lo último que ya se ha oído: novedades, recursos agotados, la frase de una misión y el final. */
  private news: Stage['news'] | null = null
  private gone = 0
  private line: Line | null = null
  private outcome: Match['outcome'] = null
  private chosen: ReadonlySet<number> = new Set()
  private buildings: readonly number[] = []
  /** Segundos hasta la siguiente pisada y hasta cada ruido de fondo. */
  private readonly next = { feet: 0, hooves: 0 }
  private readonly waits = new Map<string, number>()
  private wet = false
  private looked = 0

  constructor(sounds: Sounds, music: Music, view: View) {
    this.sounds = sounds
    this.music = music
    this.view = view
    view.listener = this
  }

  /** Escucha una partida, o deja de hacerlo con `null`. */
  follow(match: Match | null): void {
    this.match = match
    this.line = this.outcome = null
    this.chosen = new Set()
    this.buildings = []
    if (!match) return
    this.news = match.news
    this.gone = match.gone.length
    match.onCue = (name) => this.sounds.cue(name)
    match.selection.onChange(() => this.pick(match))
  }

  /** Se llama en cada fotograma, después de dibujarlo. */
  update(dt: number): void {
    const { match, sounds, view } = this
    sounds.ear = view.focus
    if (match) {
      this.tell(match)
      this.fell(match)
      const line = match.talk?.line ?? null
      if (line && line !== this.line) sounds.cue('mensaje')
      this.line = line
      if (match.outcome !== this.outcome) this.announce(match.outcome === 'gana' ? 'victoria' : 'derrota')
      this.outcome = match.outcome
    }
    // Con el tiempo parado, el campo también se calla.
    if (match?.pace !== 0) {
      this.march(dt)
      this.background(dt)
    }
    sounds.flush()
  }

  /** Toca un aviso y, si es de los grandes, aparta la música. */
  private announce(name: SoundName): void {
    this.sounds.cue(name)
    const hush = HUSH[name]
    if (hush) this.music.hush(hush)
  }

  // --- Lo que pasa ---

  private tell({ news, outcome }: Match): void {
    if (news === this.news) return
    this.news = news
    for (const event of news) {
      this.happen(event)
      // Cuando ya ha acabado, lo que se termine o se pierda no es noticia.
      if (!outcome) this.report(event)
    }
  }

  /** Lo que hace ruido donde ocurre. */
  private happen(event: GameEvent): void {
    const { sounds } = this
    if (event.kind === 'crash') sounds.noise('piedra', event.x, event.y)
    else if (event.kind === 'razed') sounds.noise('derrumbe', event.x, event.y, event.done ? 1 : 0.6, event.done ? 1 : 1.2)
    else if (event.kind === 'died') {
      if (MACHINES.includes(UNIT_TYPES[event.type]!)) sounds.noise('derrumbe', event.x, event.y, 0.55, 1.35)
      else sounds.noise('caida', event.x, event.y)
    }
  }

  /** Los avisos para quien juega. */
  private report(event: GameEvent): void {
    if (event.kind === 'goal') {
      if (event.state === 'hecho') this.announce('objetivo')
      else if (event.state === 'fallado') this.announce('perdido')
    } else if (event.kind === 'fallen') this.announce('objetivo')
    else if (!('player' in event) || event.player !== PLAYER) return
    else if (event.kind === 'built') {
      if (!isWalkable(event.building)) this.announce('obra')
    } else if (event.kind === 'trained') this.announce('listo')
    else if (event.kind === 'aged') this.announce('edad')
    else if (event.kind === 'full' || event.kind === 'broke') this.announce('error')
    else if (event.kind === 'razed' && event.from >= 0) this.announce('perdido')
  }

  /** Los árboles que caen al talarlos. */
  private fell({ gone, nodes }: Match): void {
    for (; this.gone < gone.length; this.gone++) {
      const node = gone[this.gone]!
      if (nodes.kind[node] === WOOD) this.sounds.noise('arbol', nodes.x[node]! + 0.5, nodes.y[node]! + 0.5)
    }
  }

  // --- Lo que se ve hacer ---

  strike(type: UnitType, wall: boolean, x: number, z: number): void {
    const own = WEAPON[type]
    if (own) this.sounds.noise(own, x, z)
    // Contra un edificio, el filo da en madera.
    else if (wall) this.sounds.noise('hacha', x, z, 1, 0.85)
    else this.sounds.noise('espada', x, z, 1, type === 'berserker' ? 0.86 : 1)
  }

  work(trade: Trade, x: number, z: number): void {
    this.sounds.noise(WORK[trade], x, z, this.match ? 1 : QUIET)
  }

  /** Un edificio dispara. */
  shoot(x: number, z: number): void {
    this.sounds.noise('arco', x, z, 1, 0.9)
  }

  /** Una flecha da en su sitio. */
  land(x: number, z: number): void {
    this.sounds.noise('flecha', x, z)
  }

  burn(x: number, z: number, fierce: number): void {
    if (this.match?.pace !== 0) this.sounds.noise('fuego', x, z, 0.45 + 0.55 * fierce)
  }

  /** Una tropa que anda se oye más cuanta más gente lleva. */
  private march(dt: number): void {
    const { feet, hooves } = this.view.units.steps
    for (const [kind, { count, x, z }, name, least] of [['feet', feet, 'pasos', FEW], ['hooves', hooves, 'cascos', 1]] as const) {
      this.next[kind] -= dt
      if (this.next[kind] > 0 || count < least) continue
      this.next[kind] = STEP[kind] * this.rng.range(0.92, 1.08)
      this.sounds.noise(name, x / count, z / count, Math.min(1, 0.25 + 0.12 * Math.sqrt(count)))
    }
  }

  // --- Lo que manda quien juega ---

  /** Suena al elegir a alguien más, no al soltarlo ni cuando cae uno de los elegidos. */
  private pick({ selection: { ids, buildings }, units }: Match): void {
    const [before, last] = [this.chosen, this.buildings]
    this.chosen = new Set(ids)
    this.buildings = buildings
    if (buildings.some((id) => !last.includes(id))) return this.sounds.cue('elegir_edificio')
    if (ids.every((id) => before.has(id))) return
    const villagers = ids.filter((id) => units.data.Unit.type[id] === VILLAGER).length
    this.sounds.cue(villagers * 2 > ids.length ? 'elegir_aldeano' : 'elegir_tropa')
  }

  // --- El campo ---

  /** Pájaros, viento, agua: cada uno a su ritmo, según el mapa, la hora y lo que haya cerca. */
  private background(dt: number): void {
    const { view, rng } = this
    const map = view.landscape?.map
    if (!map) return
    this.looked -= dt
    if (this.looked <= 0) {
      this.looked = LOOK
      this.wet = map.hasWater && this.nearWater()
    }
    const { ambiente } = sonidos
    const now = { [map.settings.tipo]: ambiente[map.settings.tipo], ...(this.wet && { agua: ambiente.agua }), ...((view.stage?.weather.dawn ?? 0) > DAWN && { alba: ambiente.alba }) }
    for (const [group, sounds] of Object.entries(now)) {
      for (const [name, every] of Object.entries(sounds) as [SoundName, number][]) {
        const key = `${group}/${name}`
        const left = (this.waits.get(key) ?? every * rng.range(0.1, 1)) - dt
        this.waits.set(key, left > 0 ? left : every * rng.range(0.5, 1.5))
        if (left <= 0) this.sounds.cue(name, rng.range(0.5, 1), rng.range(-0.8, 0.8))
      }
    }
  }

  /** ¿Hay agua cerca de donde mira la cámara? */
  private nearWater(): boolean {
    const { focus, terrain } = this.view
    if (!focus || !terrain) return false
    const { x, z, distance } = focus
    for (const far of [0, 0.14, 0.28]) for (const [dx, dz] of [[1, 0], [0.7, 0.7], [0, 1], [-0.7, 0.7], [-1, 0], [-0.7, -0.7], [0, -1], [0.7, -0.7]] as const) if (terrain.heightAt(x + dx * far * distance, z + dz * far * distance) < 0) return true
    return false
  }
}
