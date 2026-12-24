import type { View } from '../render/view.ts'
import { isTyping } from './controls.ts'
import { actionOf, defaultKeys, type KeyMap } from './keys.ts'
import type { Match } from './match.ts'
import { unitAt, unitsIn, type Rect } from './picking.ts'

/** Píxeles que hay que arrastrar para que un clic pase a ser un recuadro. */
const DRAG = 6
/** Milisegundos entre dos pulsaciones seguidas. */
const DOUBLE = 350

interface Drag {
  /** Esquina de partida, en la pantalla y en el terreno: si la cámara se mueve, la esquina se queda en su sitio. */
  x: number
  y: number
  ground: { x: number; y: number; z: number } | null
  /** Dónde está ahora el cursor. */
  atX: number
  atY: number
  add: boolean
  open: boolean
}

/** Da órdenes con el ratón y el teclado: elegir, mandar y manejar grupos. */
export class Commander {
  enabled = false
  keys: KeyMap = defaultKeys()
  match: Match | null = null
  /** Avisa del recuadro que se está dibujando, o de `null` al terminar. */
  onBox: (rect: Rect | null) => void = () => {}
  private drag: Drag | null = null
  private lastClick = { type: -1, time: 0 }
  private lastGroup = { n: 0, time: 0 }
  private readonly abort = new AbortController()
  private readonly view: View
  private readonly canvas: HTMLElement

  constructor(canvas: HTMLElement, view: View) {
    this.canvas = canvas
    this.view = view
    const { signal } = this.abort
    canvas.addEventListener('pointerdown', (e) => this.onDown(e), { signal })
    canvas.addEventListener('pointermove', (e) => this.onMove(e), { signal })
    canvas.addEventListener('pointerup', (e) => this.onUp(e), { signal })
    canvas.addEventListener('pointercancel', () => this.endDrag(), { signal })
    canvas.addEventListener('contextmenu', (e) => e.preventDefault(), { signal })
    window.addEventListener('blur', () => this.endDrag(), { signal })
    window.addEventListener('keydown', (e) => this.onKey(e), { signal })
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled
    if (!enabled) this.endDrag()
  }

  private spotAt({ clientX, clientY }: PointerEvent): { x: number; y: number; z: number } | null {
    const box = this.canvas.getBoundingClientRect()
    return this.view.terrainAt((clientX - box.left) / box.width, (clientY - box.top) / box.height)
  }

  private onDown(event: PointerEvent): void {
    if (!this.enabled || !this.match) return
    const { clientX: x, clientY: y } = event
    if (event.button === 0) {
      this.drag = { x, y, ground: this.spotAt(event), atX: x, atY: y, add: event.shiftKey, open: false }
      this.canvas.setPointerCapture(event.pointerId)
    } else if (event.button === 2) {
      // Soltar el recuadro a medias con el botón derecho es arrepentirse, no mandar.
      if (this.drag?.open) return this.endDrag()
      const spot = this.spotAt(event)
      if (spot) this.match.move(spot.x, spot.z)
    }
  }

  private onMove(event: PointerEvent): void {
    const { drag } = this
    if (!drag) return
    drag.atX = event.clientX
    drag.atY = event.clientY
    if (Math.hypot(drag.atX - drag.x, drag.atY - drag.y) >= DRAG) drag.open = true
  }

  private onUp(event: PointerEvent): void {
    const { drag, match } = this
    if (event.button !== 0 || !drag || !match) return
    if (drag.open) this.pick(this.mineIn(this.boxOf(drag)), drag.add)
    else this.click(event, drag.add)
    this.endDrag()
  }

  private endDrag(): void {
    if (this.drag?.open) this.onBox(null)
    this.drag = null
  }

  /** Se llama una vez por fotograma. */
  update(): void {
    if (this.drag?.open) this.onBox(this.boxOf(this.drag))
  }

  private boxOf({ x, y, ground, atX, atY }: Drag): Rect {
    const corner = { x, y, depth: 0 }
    if (ground) this.view.projector()(ground.x, ground.y, ground.z, corner)
    return { left: Math.min(corner.x, atX), right: Math.max(corner.x, atX), top: Math.min(corner.y, atY), bottom: Math.max(corner.y, atY) }
  }

  private mineIn(rect: Rect, accept: (id: number) => boolean = () => true): number[] {
    const { match, view } = this
    if (!match) return []
    return unitsIn(match.units, view.units.shown, view.projector(), rect, (id) => match.isMine(id) && accept(id))
  }

  private pick(ids: number[], add: boolean): void {
    const { selection } = this.match!
    if (!add || this.match!.watching) selection.set(ids)
    else if (ids.length > 0) selection.toggle(ids)
  }

  private click(event: PointerEvent, add: boolean): void {
    const match = this.match!
    const { shown } = this.view.units
    const project = this.view.projector()
    // Primero las propias: en una pelea es a quien se quiere dar órdenes.
    const mine = unitAt(match.units, shown, project, event.clientX, event.clientY, match.isMine)
    const id = mine ?? unitAt(match.units, shown, project, event.clientX, event.clientY)
    const type = mine === null ? -1 : match.units.data.Unit.type[mine]!
    const now = performance.now()
    const again = type >= 0 && type === this.lastClick.type && now - this.lastClick.time < DOUBLE
    this.lastClick = { type, time: now }
    if (type >= 0 && (again || event.ctrlKey)) match.selection.set(this.sameOnScreen(type))
    else if (mine !== null) this.pick([mine], add)
    else if (!add) match.selection.set(id === null ? [] : [id])
  }

  private sameOnScreen(type: number): number[] {
    const { left, top, right, bottom } = this.canvas.getBoundingClientRect()
    return this.mineIn({ left, top, right, bottom }, (id) => this.match!.units.data.Unit.type[id] === type)
  }

  private onKey(event: KeyboardEvent): void {
    const { match } = this
    if (!this.enabled || !match || isTyping(event.target) || event.altKey || event.metaKey) return
    const digit = /^(?:Digit|Numpad)([1-9])$/.exec(event.code)
    if (digit) {
      event.preventDefault()
      if (!event.repeat) this.useGroup(Number(digit[1]), event)
      return
    }
    if (event.ctrlKey) return
    // En un botón con el foco, la barra espaciadora es para pulsarlo.
    if (event.target instanceof HTMLButtonElement && event.code === 'Space') return
    const action = actionOf(this.keys, event.code)
    if (action === 'parar') match.stop()
    else if (action === 'soltar') match.selection.set([])
    else if (action === 'todas') match.selection.set(match.units.all.filter(match.isMine))
    else if (action === 'centrar') this.centerOn(match.selected)
    else if (action === 'base') this.goToBase()
    else return
    event.preventDefault()
  }

  /** Con Control se guarda el grupo, con mayúsculas se suma y solo con el número se elige. Dos veces, además, se centra. */
  useGroup(n: number, { ctrlKey, shiftKey }: { ctrlKey: boolean; shiftKey: boolean }): void {
    const { match } = this
    if (!match) return
    if (ctrlKey) return match.saveGroup(n)
    if (!match.selection.recall(n, shiftKey && !match.watching)) return
    const now = performance.now()
    if (this.lastGroup.n === n && now - this.lastGroup.time < DOUBLE * 1.3) this.centerOn(match.selection.group(n))
    this.lastGroup = { n, time: now }
  }

  centerOn(ids: readonly number[]): void {
    const center = this.match?.centerOf(ids)
    if (center) this.view.rig?.lookAt(center.x, center.y)
  }

  goToBase(): void {
    const base = this.match?.base
    if (base) this.view.rig?.lookAt(base.x + 0.5, base.y + 0.5)
  }

  dispose(): void {
    this.abort.abort()
  }
}
