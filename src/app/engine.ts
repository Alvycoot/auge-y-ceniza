import type { GameMap } from '../sim/map/types.ts'
import { loadAssets } from '../render/assets.ts'
import { View } from '../render/view.ts'
import { CameraControls } from './controls.ts'
import type { Quality } from '../render/quality.ts'

/** `taller`: vista general mientras se ajusta el mapa. `explorar`: cámara de juego. */
export type Mode = 'taller' | 'explorar'

/** Une el dibujo, los controles y el bucle de fotogramas. La interfaz solo habla con esto. */
export class Engine {
  readonly view: View
  private readonly controls: CameraControls
  private mode: Mode = 'taller'
  private panels = { left: 0, right: 0 }
  private last = 0
  private frames = 0
  private since = 0
  private request = 0
  private readonly fpsListeners = new Set<(fps: number) => void>()
  private readonly observer: ResizeObserver

  private constructor(canvas: HTMLCanvasElement, view: View) {
    this.view = view
    this.controls = new CameraControls(canvas, view)
    this.observer = new ResizeObserver(() => {
      view.resize()
      if (this.mode === 'taller') this.frameMap(true)
    })
    this.observer.observe(canvas)
  }

  static async create(canvas: HTMLCanvasElement, quality: Quality): Promise<Engine> {
    const assets = await loadAssets()
    return new Engine(canvas, await View.create(canvas, assets, quality))
  }

  start(): void {
    if (this.request) return
    this.last = this.since = performance.now()
    const loop = (now: number) => {
      this.request = requestAnimationFrame(loop)
      // Tras una pausa larga no se intenta recuperar el tiempo perdido.
      const dt = Math.min(0.1, Math.max(0, (now - this.last) / 1000))
      this.last = now
      this.controls.update(dt)
      this.view.render(dt)
      this.countFrame(now)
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

  setMap(map: GameMap): void {
    const first = this.view.rig === null
    this.view.setMap(map)
    if (this.mode === 'taller') this.frameMap(true)
    else this.goToBase(!first)
  }

  setQuality(quality: Quality): void {
    this.view.setQuality(quality)
  }

  setMode(mode: Mode): void {
    if (mode === this.mode) return
    this.mode = mode
    this.controls.setEnabled(mode === 'explorar')
    if (mode === 'explorar') this.goToBase(false)
    else this.frameMap(false)
  }

  /** Parte de la pantalla que tapan los paneles, para centrar el mapa en el hueco. */
  setPanels(left: number, right: number): void {
    this.panels = { left, right }
    if (this.mode === 'taller') this.frameMap(false)
  }

  private frameMap(instant: boolean): void {
    this.view.rig?.overview(this.view.camera.aspect, this.panels.left, this.panels.right, instant)
  }

  private goToBase(instant: boolean): void {
    const base = this.view.landscape?.map.bases[0]
    if (base) this.view.rig?.lookAt(base.x + 0.5, base.y + 0.5, 40, instant)
  }

  dispose(): void {
    this.stop()
    this.observer.disconnect()
    this.controls.dispose()
    this.view.dispose()
  }
}
