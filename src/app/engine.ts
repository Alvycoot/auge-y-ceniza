import type { Difficulty } from '../sim/ai/levels.ts'
import type { GameMap } from '../sim/map/types.ts'
import type { MissionId } from '../sim/missions/mission.ts'
import { loadAssets } from '../render/assets.ts'
import { View } from '../render/view.ts'
import { featOf, type Feat, type Plan } from './campaign.ts'
import { Commander } from './commander.ts'
import { CameraControls } from './controls.ts'
import { Disk } from './disk.ts'
import type { Quality } from '../render/quality.ts'
import type { KeyMap } from './keys.ts'
import { Match, SPEEDS, type Options } from './match.ts'
import { Music, type Sound } from './music.ts'
import { PathClient } from './path-client.ts'
import { Photographer } from './photo.ts'
import { Keeper, Saves, type Card, type SavedGame } from './saves.ts'
import { SCENE_SIDES, SCENE_WEATHER, sceneFlight } from './scene.ts'
import { Showcase, townOf } from './showcase.ts'
import { PLAYER, resolveSides, type Choice, type Side } from './sides.ts'
import { Sounds } from './sounds.ts'
import { Soundscape } from './soundscape.ts'
import { weatherAt } from './weather.ts'

/** Milisegundos entre dos avisos a los paneles de que el tiempo pasa: reservas, colas y obras. */
const PULSE = 150

/** Distancia de la cámara al pueblo de muestra, y lo que queda la mira al sur del centro urbano. */
const TOWN_VIEW = { distance: 34, south: 3 }
/** Lo mismo antes de una misión: algo más lejos, para que se vea el terreno. */
const CAMP_VIEW = { distance: 46, south: 4 }

/**
 * `menu`: el fondo del menú principal, con la cámara volando entre los pueblos. `mapa`: vista
 * general mientras se ajusta el mapa. `bandos`: el pueblo de muestra de un bando mientras se
 * eligen civilizaciones y colores. `campana`: el campamento con el que empieza una misión.
 * `jugar`: cámara de juego y tropas.
 */
export type Mode = 'menu' | 'mapa' | 'bandos' | 'campana' | 'jugar'

/** Une el dibujo, la partida, los controles y el bucle de fotogramas. La interfaz solo habla con esto. */
export class Engine {
  readonly view: View
  readonly commander: Commander
  readonly music = new Music()
  readonly sounds = new Sounds()
  private readonly soundscape: Soundscape
  /** Las partidas guardadas, y quien guarda la que se está jugando. */
  readonly saves = new Saves(new Disk())
  readonly keeper: Keeper
  private readonly photographer: Photographer
  /** La partida en curso; antes de empezar no hay ninguna. */
  match: Match | null = null
  /** Lo bien que jugarán los rivales en la siguiente partida rápida. */
  difficulty: Difficulty = 'normal'
  /** La misión que se prepara o se juega; en la partida rápida, ninguna. */
  private plan: Plan | null = null
  /** Se ha ganado una misión. */
  onVictory: (id: MissionId, feat: Feat) => void = () => {}
  /** Lo elegido para cada bando y cómo queda en el mapa que se está viendo. */
  private choices: readonly Choice[] = []
  private sides: readonly Side[] = []
  /** El pueblo de muestra, y el bando que se está cambiando. */
  private showcase: Showcase | null = null
  private focus = PLAYER
  private readonly camera: CameraControls
  private mode: Mode | null = null
  private panels = { left: 0, right: 0 }
  private last = 0
  private frames = 0
  private since = 0
  private pulsed = 0
  private request = 0
  /** Cambia cada vez que hay algo nuevo que contar de la partida. */
  version = 0
  private readonly fpsListeners = new Set<(fps: number) => void>()
  private readonly matchListeners = new Set<() => void>()
  private readonly pulseListeners = new Set<() => void>()
  private readonly observer: ResizeObserver

  private constructor(canvas: HTMLCanvasElement, view: View) {
    this.view = view
    this.camera = new CameraControls(canvas, view)
    this.camera.onRoam = () => this.match?.signal('camara')
    this.commander = new Commander(canvas, view)
    this.commander.onPause = () => this.setPaused(!this.match?.paused)
    this.soundscape = new Soundscape(this.sounds, this.music, view)
    this.photographer = new Photographer(canvas)
    this.keeper = new Keeper(this.saves, { camera: () => view.rig!, photo: () => this.photographer.take() })
    this.observer = new ResizeObserver(() => {
      view.resize()
      this.frame(true)
    })
    this.observer.observe(canvas)
    document.addEventListener('visibilitychange', this.onVisibility)
    document.addEventListener('click', this.onClick, true)
    addEventListener('pagehide', this.onLeave)
    // Un clic fuera de la página puede ser para cerrarla, y no todos los programas avisan al hacerlo.
    addEventListener('blur', this.onLeave)
  }

  static async create(canvas: HTMLCanvasElement, quality: Quality): Promise<Engine> {
    const assets = await loadAssets()
    return new Engine(canvas, await View.create(canvas, assets, quality))
  }

  private onVisibility = (): void => {
    this.music.setHidden(document.hidden)
    // Es el último aviso seguro: después, el navegador puede cerrar la página sin decir nada.
    if (document.hidden) this.keeper.rescue()
  }

  private onLeave = (): void => this.keeper.rescue()

  private onClick = ({ target }: MouseEvent): void => {
    if (target instanceof Element && target.closest('button, a, label, summary')) this.sounds.cue('clic')
  }

  start(): void {
    if (this.request) return
    this.last = this.since = performance.now()
    const loop = (now: number) => {
      this.request = requestAnimationFrame(loop)
      // Tras una pausa larga no se intenta recuperar el tiempo perdido.
      const dt = Math.min(0.1, Math.max(0, (now - this.last) / 1000))
      this.last = now
      this.camera.update(dt)
      this.match?.advance(dt)
      this.showcase?.advance(dt)
      this.view.render(dt)
      this.soundscape.update(dt)
      this.keeper.update(now)
      this.commander.update()
      this.countFrame(now)
      if (now - this.pulsed >= PULSE) this.pulse(now)
    }
    this.request = requestAnimationFrame(loop)
  }

  stop(): void {
    cancelAnimationFrame(this.request)
    this.request = 0
  }

  private countFrame(now: number): void {
    this.frames++
    if (now - this.since < 500) return
    const fps = (this.frames * 1000) / (now - this.since)
    this.frames = 0
    this.since = now
    for (const listener of this.fpsListeners) listener(fps)
  }

  onFps(listener: (fps: number) => void): () => void {
    this.fpsListeners.add(listener)
    return () => this.fpsListeners.delete(listener)
  }

  private pulse(now: number): void {
    this.pulsed = now
    for (const listener of this.pulseListeners) listener()
  }

  /** Avisa varias veces por segundo: para lo que cambia solo, como las reservas. */
  onPulse(listener: () => void): () => void {
    this.pulseListeners.add(listener)
    return () => this.pulseListeners.delete(listener)
  }

  /** Avisa cuando cambia la partida, la selección o un grupo. */
  onMatch(listener: () => void): () => void {
    this.matchListeners.add(listener)
    return () => this.matchListeners.delete(listener)
  }

  private announce = (): void => {
    this.version++
    for (const listener of this.matchListeners) listener()
  }

  /** Pone una pantalla con su mapa y, en la campaña, su misión. Si es la que ya había, no hace nada. */
  show(mode: Mode, map: GameMap, plan: Plan | null = null): void {
    const fresh = map !== this.view.landscape?.map
    const same = JSON.stringify(plan) === JSON.stringify(this.plan)
    if (!fresh && same && mode === this.mode) return
    this.clearStage()
    this.plan = plan
    this.setMode(mode)
    this.dress(map)
    if (fresh) this.view.setMap(map)
    if (mode === 'jugar') {
      this.beginMatch(map, { sides: this.sides, difficulty: this.difficulty, mission: plan?.mission })
      return this.goToBase(fresh)
    }
    if (mode !== 'mapa') this.openShowcase()
    if (mode === 'menu') this.view.flight = sceneFlight(map, this.view.terrain!)
    this.frame(fresh)
  }

  /** Sigue una partida guardada, con su mapa ya generado. Si no se puede, falla y todo queda como estaba. */
  resume(map: GameMap, card: Card, { match: saved, camera }: SavedGame): void {
    if (map.report.fingerprint !== card.fingerprint) throw new Error('El mapa ya no sale igual que cuando se guardó')
    const mission = card.mission && { id: card.mission.id, difficulty: card.difficulty }
    const match = this.createMatch(map, { sides: card.sides, difficulty: card.difficulty, mission, saved })
    this.clearStage()
    this.plan = null
    this.setMode('jugar')
    this.view.dress(card.sides)
    if (map !== this.view.landscape?.map) this.view.setMap(map)
    this.follow(match, card)
    this.view.rig?.lookAt(camera.x, camera.z, camera.distance, true)
  }

  setQuality(quality: Quality): void {
    this.view.setQuality(quality)
  }

  setSound(sound: Sound): void {
    this.music.setSound(sound)
    this.sounds.setSound(sound)
  }

  /** Civilización y colores de la siguiente partida rápida. Se ven al momento. */
  setChoices(choices: readonly Choice[]): void {
    this.choices = choices
    const map = this.view.landscape?.map
    if (!map || (this.mode !== 'mapa' && this.mode !== 'bandos')) return
    const before = this.sides
    this.dress(map)
    if (!this.showcase) return
    // Con otra civilización cambian la tropa y los edificios; los colores se cambian sin tocar nada más.
    if (this.sides.some(({ civ }, player) => civ !== before[player]?.civ)) this.openShowcase()
    else this.showcase.sides = this.sides
  }

  private dress(map: GameMap): void {
    this.sides = this.mode === 'menu' ? SCENE_SIDES : (this.plan?.sides ?? resolveSides(this.choices, map.bases.length, map.settings.semilla))
    this.view.dress(this.sides)
  }

  /** El bando que se está cambiando: la cámara va a su pueblo. */
  setFocus(player: number): void {
    this.focus = player
    this.frame(false)
  }

  private openShowcase(): void {
    const map = this.view.landscape?.map
    if (!map) return
    // Los colores se eligen con luz de día; el campamento de una misión se ve como empezará.
    const { mission = null } = this.plan ?? {}
    const weather = this.mode === 'menu' ? SCENE_WEATHER : mission ? weatherAt(0, mission) : undefined
    this.view.stage = this.showcase = new Showcase(map, this.sides, weather, mission)
  }

  setKeys(keys: KeyMap): void {
    this.camera.keys = this.commander.keys = keys
  }

  private setMode(mode: Mode): void {
    this.mode = mode
    this.camera.setEnabled(mode === 'jugar')
    this.commander.setEnabled(mode === 'jugar')
    this.view.flight = null
    // En el menú suena la música de la civilización que se suele llevar, y sigue mientras se prepara la partida.
    const [mine] = this.choices
    if (mode === 'menu') this.music.play(mine && mine.civ !== 'azar' ? mine.civ : 'romanos', true)
  }

  /** Recoge la partida o el pueblo de muestra, lo que hubiera. */
  private clearStage(): void {
    this.endMatch()
    if (this.showcase) this.showcase = this.view.stage = null
  }

  private createMatch(map: GameMap, options: Options): Match {
    return new Match(map, (grid) => new PathClient(grid), options)
  }

  private beginMatch(map: GameMap, options: Options): void {
    this.follow(this.createMatch(map, options))
  }

  /** Hace de una partida la que se está jugando. `card` es la ficha de la que viene, si se había guardado. */
  private follow(match: Match, card?: Card): void {
    match.onScreen = this.isOnScreen
    match.selection.onChange(this.announce)
    match.onMessages = this.announce
    match.onFinish = () => {
      const { script } = match.simulation
      if (script && match.outcome === 'gana') this.onVictory(script.rules.id, featOf(script, match.seconds))
    }
    this.match = this.commander.match = this.view.stage = match
    this.keeper.follow(match, card)
    this.soundscape.follow(match)
    this.music.play(match.sides[PLAYER]!.civ, true)
    this.announce()
  }

  private endMatch(): void {
    if (!this.match) return
    this.keeper.follow(null)
    this.soundscape.follow(null)
    this.commander.place(null)
    this.commander.aim(false)
    this.match.dispose()
    this.match = this.commander.match = this.view.stage = null
    this.announce()
  }

  /** Cambia lo rápido que pasa el tiempo, entre los valores de `SPEEDS`. */
  setSpeed(speed: number): void {
    if (!this.match || !SPEEDS.includes(speed)) return
    this.match.speed = speed
    this.announce()
  }

  setPaused(paused: boolean): void {
    if (!this.match || this.match.outcome) return
    this.match.paused = paused
    this.announce()
  }

  /** Para el juego y suelta el teclado y el ratón mientras está abierto el menú de pausa. */
  setHeld(held: boolean): void {
    if (!this.match) return
    this.match.held = held
    this.camera.setEnabled(!held)
    this.commander.setEnabled(!held)
    this.announce()
  }

  /** Empieza otra partida en el mismo mapa, con los mismos bandos y la misma dificultad. */
  restart(): void {
    const { match } = this
    if (!match) return
    const { sides, difficulty, mission, simulation } = match
    this.endMatch()
    this.setMode('jugar')
    this.beginMatch(simulation.map, { sides, difficulty, mission })
    this.goToBase(false)
  }

  private isOnScreen = (x: number, y: number): boolean => {
    const land = this.view.landscape
    const at = { x: 0, y: 0, depth: 0 }
    return land !== null && this.view.projector()(x, land.heightAt(x, y), y, at) && at.x >= 0 && at.y >= 0 && at.x <= innerWidth && at.y <= innerHeight
  }

  /** Parte de la pantalla que tapan los paneles, para centrar el mapa en el hueco. */
  setPanels(left: number, right: number): void {
    this.panels = { left, right }
    this.frame(false)
  }

  /** Antes de la partida, encuadra el mapa entero, el pueblo del bando que se está cambiando o el campamento de la misión. */
  private frame(instant: boolean): void {
    const { rig, camera } = this.view
    const { left, right } = this.panels
    if (this.mode === 'mapa') rig?.overview(camera.aspect, left, right, instant)
    if ((this.mode !== 'bandos' && this.mode !== 'campana') || !this.showcase) return
    const { distance, south } = this.plan ? CAMP_VIEW : TOWN_VIEW
    const town = townOf(this.showcase, this.plan ? PLAYER : this.focus) ?? townOf(this.showcase, PLAYER)
    if (town) rig?.lookBetween(town.x, town.y + south, distance, camera.aspect, left, right, instant)
  }

  private goToBase(instant: boolean): void {
    const home = this.match?.home
    if (home) this.view.rig?.lookAt(home.x, home.y + 3.5, 40, instant)
  }

  /** Lleva la cámara a un punto del mapa. */
  lookAt(x: number, y: number): void {
    this.view.rig?.lookAt(x, y)
  }

  /** Trozo de mapa que se ve: las cuatro esquinas, en casillas y en orden. */
  get outline(): { x: number; y: number }[] {
    return [[0, 0], [1, 0], [1, 1], [0, 1]].flatMap(([u, v]) => {
      const spot = this.view.groundAt(u!, v!)
      return spot ? { x: spot.x, y: spot.z } : []
    })
  }

  dispose(): void {
    this.stop()
    this.clearStage()
    this.music.stop()
    document.removeEventListener('visibilitychange', this.onVisibility)
    document.removeEventListener('click', this.onClick, true)
    removeEventListener('pagehide', this.onLeave)
    removeEventListener('blur', this.onLeave)
    this.observer.disconnect()
    this.photographer.dispose()
    this.camera.dispose()
    this.commander.dispose()
    this.view.dispose()
  }
}
