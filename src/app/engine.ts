import type { Difficulty } from '../sim/ai/levels.ts'
import type { GameMap } from '../sim/map/types.ts'
import { loadAssets } from '../render/assets.ts'
import { View } from '../render/view.ts'
import { Commander } from './commander.ts'
import { CameraControls } from './controls.ts'
import type { Quality } from '../render/quality.ts'
import type { KeyMap } from './keys.ts'
import { Match, SPEEDS } from './match.ts'
import { Music } from './music.ts'
import { PathClient } from './path-client.ts'
import { Showcase, townOf } from './showcase.ts'
import { PLAYER, resolveSides, type Choice, type Side } from './sides.ts'

/** Milisegundos entre dos avisos a los paneles de que el tiempo pasa: reservas, colas y obras. */
const PULSE = 150

/** Distancia de la cámara al pueblo de muestra, y lo que queda la mira al sur del centro urbano. */
const TOWN_VIEW = { distance: 34, south: 3 }

/**
 * `mapa`: vista general mientras se ajusta el mapa. `bandos`: el pueblo de muestra de un
 * bando mientras se eligen civilizaciones y colores. `jugar`: cámara de juego y tropas.
 */
export type Mode = 'mapa' | 'bandos' | 'jugar'

/** Une el dibujo, la partida, los controles y el bucle de fotogramas. La interfaz solo habla con esto. */
export class Engine {
  readonly view: View
  readonly commander: Commander
  readonly music = new Music()
  /** La partida en curso; antes de empezar no hay ninguna. */
  match: Match | null = null
  /** Lo bien que jugarán los rivales en la siguiente partida. */
  difficulty: Difficulty = 'normal'
  /** Lo elegido para cada bando y cómo queda en el mapa que se está viendo. */
  private choices: readonly Choice[] = []
  private sides: readonly Side[] = []
  /** El pueblo de muestra, y el bando que se está cambiando. */
  private showcase: Showcase | null = null
  private focus = PLAYER
  private readonly camera: CameraControls
  private mode: Mode = 'mapa'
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
    this.commander = new Commander(canvas, view)
    this.commander.onPause = () => this.setPaused(!this.match?.paused)
    this.observer = new ResizeObserver(() => {
      view.resize()
      this.frame(true)
    })
    this.observer.observe(canvas)
    document.addEventListener('visibilitychange', this.onVisibility)
  }

  static async create(canvas: HTMLCanvasElement, quality: Quality): Promise<Engine> {
    const assets = await loadAssets()
    return new Engine(canvas, await View.create(canvas, assets, quality))
  }

  private onVisibility = (): void => this.music.setHidden(document.hidden)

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

  setMap(map: GameMap): void {
    const first = this.view.rig === null
    this.clearStage()
    this.dress(map)
    this.view.setMap(map)
    if (this.mode === 'jugar') {
      this.beginMatch()
      this.goToBase(!first)
      return
    }
    if (this.mode === 'bandos') this.openShowcase()
    this.frame(true)
  }

  setQuality(quality: Quality): void {
    this.view.setQuality(quality)
  }

  /** Civilización y colores de la siguiente partida. Se ven al momento. */
  setChoices(choices: readonly Choice[]): void {
    this.choices = choices
    const map = this.view.landscape?.map
    if (!map || this.mode === 'jugar') return
    const before = this.sides
    this.dress(map)
    if (!this.showcase) return
    // Con otra civilización cambian la tropa y los edificios; los colores se cambian sin tocar nada más.
    if (this.sides.some(({ civ }, player) => civ !== before[player]?.civ)) this.openShowcase()
    else this.showcase.sides = this.sides
  }

  private dress(map: GameMap): void {
    this.sides = resolveSides(this.choices, map.bases.length, map.settings.semilla)
    this.view.dress(this.sides)
  }

  /** El bando que se está cambiando: la cámara va a su pueblo. */
  setFocus(player: number): void {
    this.focus = player
    this.frame(false)
  }

  private openShowcase(): void {
    const map = this.view.landscape?.map
    if (map) this.view.stage = this.showcase = new Showcase(map, this.sides)
  }

  setKeys(keys: KeyMap): void {
    this.camera.keys = this.commander.keys = keys
  }

  setMode(mode: Mode): void {
    if (mode === this.mode) return
    this.mode = mode
    this.camera.setEnabled(mode === 'jugar')
    this.commander.setEnabled(mode === 'jugar')
    this.clearStage()
    if (mode === 'jugar') {
      this.beginMatch()
      this.goToBase(false)
      return
    }
    this.music.stop()
    if (mode === 'bandos') this.openShowcase()
    this.frame(false)
  }

  /** Recoge la partida o el pueblo de muestra, lo que hubiera. */
  private clearStage(): void {
    this.endMatch()
    if (this.showcase) this.showcase = this.view.stage = null
  }

  private beginMatch(): void {
    const map = this.view.landscape?.map
    if (!map) return
    this.match = new Match(map, (grid) => new PathClient(grid), { sides: this.sides, difficulty: this.difficulty })
    this.match.onScreen = this.isOnScreen
    this.match.selection.onChange(this.announce)
    this.match.onMessages = this.announce
    this.commander.match = this.view.stage = this.match
    this.music.play(this.match.sides[PLAYER]!.civ, true)
    this.announce()
  }

  private endMatch(): void {
    if (!this.match) return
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

  /** Empieza otra partida en el mismo mapa. */
  restart(): void {
    if (this.mode !== 'jugar') return
    this.endMatch()
    this.beginMatch()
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

  /** Antes de la partida, encuadra el mapa entero o el pueblo del bando que se está cambiando. */
  private frame(instant: boolean): void {
    const { rig, camera } = this.view
    const { left, right } = this.panels
    if (this.mode === 'mapa') rig?.overview(camera.aspect, left, right, instant)
    if (this.mode !== 'bandos' || !this.showcase) return
    const town = townOf(this.showcase, this.focus) ?? townOf(this.showcase, PLAYER)
    if (town) rig?.lookBetween(town.x, town.y + TOWN_VIEW.south, TOWN_VIEW.distance, camera.aspect, left, right, instant)
  }

  private goToBase(instant: boolean): void {
    const base = this.match?.base
    if (base) this.view.rig?.lookAt(base.x + 0.5, base.y + 4, 40, instant)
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
    this.observer.disconnect()
    this.camera.dispose()
    this.commander.dispose()
    this.view.dispose()
  }
}
