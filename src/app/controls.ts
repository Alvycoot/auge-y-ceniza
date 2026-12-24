import camara from '../data/camara.json'
import type { View } from '../render/view.ts'
import { type Action, defaultKeys, type KeyMap } from './keys.ts'

const DIRECTIONS = ['arriba', 'abajo', 'izquierda', 'derecha'] as const satisfies Action[]

/** Segundos moviendo la vista a partir de los que se da por hecho que quien juega sabe cómo, y los que cuenta un toque de rueda. */
const ROAM = 0.8
const NOTCH = 0.3

const NOT_TEXT = new Set(['radio', 'checkbox', 'range', 'button', 'submit'])

/** Si se está escribiendo, las letras son texto y no órdenes. */
export const isTyping = (target: EventTarget | null) =>
  target instanceof HTMLTextAreaElement || (target instanceof HTMLInputElement && !NOT_TEXT.has(target.type)) || (target instanceof HTMLElement && target.isContentEditable)

/** Los desplegables y las opciones se manejan con las flechas: se les dejan. */
const usesArrows = (target: EventTarget | null) => target instanceof HTMLSelectElement || target instanceof HTMLInputElement

/**
 * Mueve la cámara con el teclado, los bordes de la pantalla y la rueda.
 * Usa la posición física de las teclas, así que WASD funciona en cualquier teclado.
 */
export class CameraControls {
  /** Con `false` no se mueve nada; se usa mientras se ajusta el mapa. */
  enabled = false
  keys: KeyMap = defaultKeys()
  /** Avisa de que quien juega ha estado moviendo la vista. */
  onRoam: () => void = () => {}
  private roamed = 0
  private readonly held = new Set<string>()
  private pointer: { x: number; y: number } | null = null
  private readonly abort = new AbortController()
  private readonly view: View
  private readonly canvas: HTMLElement

  constructor(canvas: HTMLElement, view: View) {
    this.canvas = canvas
    this.view = view
    const { signal } = this.abort
    window.addEventListener('keydown', (e) => this.onKeyDown(e), { signal })
    window.addEventListener('keyup', (e) => this.held.delete(e.code), { signal })
    // Si la ventana pierde el foco no llega el aviso de soltar la tecla.
    window.addEventListener('blur', () => this.release(), { signal })
    document.addEventListener('pointerleave', () => (this.pointer = null), { signal })
    // Hay páginas metidas dentro de otras a las que el aviso de arriba no les llega: si el ratón no pasa a otra cosa, es que ha salido.
    window.addEventListener('pointerout', (e) => !e.relatedTarget && (this.pointer = null), { signal })
    window.addEventListener('pointermove', (e) => this.onPointerMove(e), { signal })
    canvas.addEventListener('wheel', (e) => this.onWheel(e), { signal, passive: false })
  }

  private onKeyDown(event: KeyboardEvent): void {
    if (!this.enabled || event.ctrlKey || event.metaKey || event.altKey || isTyping(event.target)) return
    if (!DIRECTIONS.some((direction) => this.keys[direction].includes(event.code))) return
    if (event.code.startsWith('Arrow') && usesArrows(event.target)) return
    this.held.add(event.code)
    event.preventDefault()
  }

  private onPointerMove(event: PointerEvent): void {
    // Sobre un panel el borde no cuenta: ahí se va a pulsar, no a desplazarse.
    const onPanel = event.target instanceof Element && event.target.closest('[data-panel]') !== null
    this.pointer = onPanel || event.pointerType === 'touch' ? null : { x: event.clientX, y: event.clientY }
  }

  private onWheel(event: WheelEvent): void {
    event.preventDefault()
    const { rig } = this.view
    if (!this.enabled || !rig) return
    const pixels = event.deltaY * (event.deltaMode === 1 ? 33 : event.deltaMode === 2 ? 400 : 1)
    const steps = Math.max(-3, Math.min(3, pixels / 100))
    const box = this.canvas.getBoundingClientRect()
    const anchor = this.view.groundAt((event.clientX - box.left) / box.width, (event.clientY - box.top) / box.height)
    rig.zoomBy(steps, anchor ?? undefined)
    this.roam(NOTCH)
  }

  private roam(seconds: number): void {
    this.roamed += seconds
    if (this.roamed < ROAM) return
    this.roamed = 0
    this.onRoam()
  }

  private release(): void {
    this.held.clear()
    this.pointer = null
  }

  /** Se llama una vez por fotograma. */
  update(dt: number): void {
    const { rig } = this.view
    if (!this.enabled || !rig) return
    const pressed = (direction: (typeof DIRECTIONS)[number]) => (this.keys[direction].some((code) => this.held.has(code)) ? 1 : 0)
    let right = pressed('derecha') - pressed('izquierda')
    let down = pressed('abajo') - pressed('arriba')
    if (this.pointer && document.hasFocus()) {
      const { x, y } = this.pointer
      const edge = camara.margenBorde
      if (x <= edge) right -= 1
      if (x >= window.innerWidth - 1 - edge) right += 1
      if (y <= edge) down -= 1
      if (y >= window.innerHeight - 1 - edge) down += 1
    }
    if (right === 0 && down === 0) return
    rig.pan(Math.max(-1, Math.min(1, right)), Math.max(-1, Math.min(1, down)), dt)
    this.roam(dt)
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled
    if (!enabled) this.release()
  }

  dispose(): void {
    this.abort.abort()
  }
}
