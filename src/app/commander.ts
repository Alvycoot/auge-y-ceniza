import recursos from '../data/recursos.json' with { type: 'json' }
import type { Ghost } from '../render/buildings/building-view.ts'
import type { View } from '../render/view.ts'
import { BUILDINGS, type BuildingType } from '../sim/economy/rules.ts'
import { RESOURCES } from '../sim/map/types.ts'
import { isTyping } from './controls.ts'
import { actionOf, defaultKeys, type KeyMap } from './keys.ts'
import { PLAYER, type Match, type Target } from './match.ts'
import { SITE_TEXT } from './messages.ts'
import { hitBuilding, hitNode, hitUnit, nearest, unitAt, unitsIn, type Hit, type Rect } from './picking.ts'

/** Píxeles que hay que arrastrar para que un clic pase a ser un recuadro. */
const DRAG = 6
/** Milisegundos entre dos pulsaciones seguidas. */
const DOUBLE = 350
/** Milisegundos entre dos miradas a lo que hay bajo el cursor. */
const LOOK = 50
/** Milisegundos hasta volver a comprobar si cabe el edificio que se está colocando. */
const RECHECK = 250
/** Unidades que se piden de una vez con mayúsculas. */
export const BATCH = 5

interface Drag {
  /** Esquina de partida, en la pantalla y en el terreno: si la cámara se mueve, la esquina se queda en su sitio. */
  x: number
  y: number
  ground: Spot | null
  /** Dónde está ahora el cursor. */
  atX: number
  atY: number
  add: boolean
  open: boolean
}
interface Spot {
  x: number
  y: number
  z: number
}
type Pointer = { clientX: number; clientY: number }

/** Letrero que acompaña al cursor. */
export interface Hint {
  text: string
  x: number
  y: number
  /** Cuenta algo que no se puede hacer. */
  bad: boolean
}

/** Da órdenes con el ratón y el teclado: elegir, mandar, colocar edificios y manejar grupos. */
export class Commander {
  enabled = false
  keys: KeyMap = defaultKeys()
  match: Match | null = null
  /** Avisa del recuadro que se está dibujando, o de `null` al terminar. */
  onBox: (rect: Rect | null) => void = () => {}
  /** Avisa de lo que hay que escribir junto al cursor. */
  onHint: (hint: Hint | null) => void = () => {}
  /** Avisa cuando se empieza o se deja de colocar un edificio. */
  onPlacing: () => void = () => {}
  /** El edificio que se está colocando. */
  placing: BuildingType | null = null
  private drag: Drag | null = null
  /** Última posición del cursor sobre el mapa. */
  private pointer: Pointer | null = null
  private looked = 0
  private checked = { key: '', time: 0 }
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
    canvas.addEventListener('pointerleave', () => this.leave(), { signal })
    canvas.addEventListener('contextmenu', (e) => e.preventDefault(), { signal })
    window.addEventListener('blur', () => this.endDrag(), { signal })
    window.addEventListener('keydown', (e) => this.onKey(e), { signal })
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled
    if (enabled) return
    this.endDrag()
    this.place(null)
    this.leave()
  }

  private leave(): void {
    this.pointer = null
    this.canvas.style.cursor = ''
    if (this.match) this.match.hover = this.match.ghost = null
    this.onHint(null)
  }

  private spotAt({ clientX, clientY }: Pointer): Spot | null {
    const box = this.canvas.getBoundingClientRect()
    return this.view.terrainAt((clientX - box.left) / box.width, (clientY - box.top) / box.height)
  }

  // --- Ratón ---

  private onDown(event: PointerEvent): void {
    const { match } = this
    if (!this.enabled || !match) return
    const { clientX: x, clientY: y } = event
    if (event.button === 0) {
      if (this.placing) return this.putDown(event)
      this.drag = { x, y, ground: this.spotAt(event), atX: x, atY: y, add: event.shiftKey, open: false }
      this.canvas.setPointerCapture(event.pointerId)
    } else if (event.button === 2) {
      if (this.placing) return this.place(null)
      // Soltar el recuadro a medias con el botón derecho es arrepentirse, no mandar.
      if (this.drag?.open) return this.endDrag()
      const spot = this.spotAt(event)
      if (spot) match.command(this.targetAt(event, spot), spot.x, spot.z)
    }
  }

  private onMove(event: PointerEvent): void {
    this.pointer = { clientX: event.clientX, clientY: event.clientY }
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
    const { match, pointer } = this
    if (!match) return
    if (this.placing && match.builders.length === 0) this.place(null)
    if (!pointer) return
    if (this.placing) return this.moveGhost(match, pointer, this.placing)
    const now = performance.now()
    if (now - this.looked < LOOK) return
    this.looked = now
    this.look(match, pointer)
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
    const { clientX: x, clientY: y } = event
    const { shown } = this.view.units
    const project = this.view.projector()
    const building = this.buildingAt(match, event)
    // Una tropa escondida detrás de un edificio no se elige al pulsar sobre él.
    const inSight = (hit: Hit | null) => (hit && building && building.depth < hit.depth && hit.gap >= building.gap ? null : (hit?.id ?? null))
    // Primero las propias: en una pelea es a quien se quiere dar órdenes.
    const mine = inSight(hitUnit(match.units, shown, project, x, y, match.isMine))
    const other = mine ?? inSight(hitUnit(match.units, shown, project, x, y))
    const type = mine === null ? -1 : match.units.data.Unit.type[mine]!
    const now = performance.now()
    const again = type >= 0 && type === this.lastClick.type && now - this.lastClick.time < DOUBLE
    this.lastClick = { type, time: now }
    if (type >= 0 && (again || event.ctrlKey)) match.selection.set(this.sameOnScreen(type))
    else if (mine !== null) this.pick([mine], add)
    else if (add) return
    else if (other !== null) match.selection.set([other])
    else if (building) match.selection.setBuilding(building.id)
    else match.selection.set([])
  }

  private sameOnScreen(type: number): number[] {
    const { left, top, right, bottom } = this.canvas.getBoundingClientRect()
    return this.mineIn({ left, top, right, bottom }, (id) => this.match!.units.data.Unit.type[id] === type)
  }

  // --- Qué hay bajo el cursor ---

  private buildingAt({ buildings }: Match, { clientX, clientY }: Pointer): Hit | null {
    return hitBuilding(buildings.all, this.view.floorOf, this.view.projector(), clientX, clientY)
  }

  /** El edificio o el recurso que hay en un punto: a lo que se puede mandar a trabajar. */
  private targetAt(at: Pointer, spot: Spot): Target | null {
    const { match, view } = this
    const land = view.landscape
    if (!match || !land) return null
    const { nodes } = match.economy
    const building = this.buildingAt(match, at)
    const node = hitNode(nodes, match.simulation.map.size, land.heightAt, view.projector(), at.clientX, at.clientY, spot)
    const best = nearest(building, node)
    return best && { kind: best === building ? 'building' : 'node', id: best.id }
  }

  /** Señala lo que hay bajo el cursor y dice qué es. */
  private look(match: Match, at: Pointer): void {
    const spot = this.spotAt(at)
    const target = spot && this.targetAt(at, spot)
    match.hover = null
    let text = ''
    if (target?.kind === 'node') {
      const { nodes } = match.economy
      const kind = nodes.kind[target.id]!
      const { fuente, nombre } = recursos.tipos[RESOURCES[kind]!]
      text = `${fuente}: quedan ${nodes.left[target.id]!} de ${nombre.toLowerCase()}`
      if (match.builders.length > 0) match.hover = { x: nodes.x[target.id]! + 0.5, z: nodes.y[target.id]! + 0.5, radius: 0.72 }
    } else if (target?.kind === 'building') {
      const { type, player, done, work, effort } = match.buildings.get(target.id)!
      text = BUILDINGS[type].nombre
      if (!done) text += `, en obras: ${Math.floor((work / effort) * 100)} %`
      if (player !== PLAYER) text += ' de otro bando'
    }
    const clickable = target?.kind === 'building' || match.hover !== null || unitAt(match.units, this.view.units.shown, this.view.projector(), at.clientX, at.clientY) !== null
    this.canvas.style.cursor = clickable ? 'pointer' : ''
    this.onHint(text && !this.drag?.open ? { text, x: at.clientX, y: at.clientY, bad: false } : null)
  }

  // --- Colocar edificios ---

  /** Empieza a colocar un edificio, o lo deja con `null`. */
  place(type: BuildingType | null): void {
    const next = type && this.match?.canPlace(type) ? type : null
    if (next === this.placing) return
    this.placing = next
    this.checked.key = ''
    if (this.match) this.match.ghost = this.match.hover = null
    this.canvas.style.cursor = ''
    this.onHint(null)
    this.onPlacing()
  }

  private cornerAt(at: Pointer, type: BuildingType): { x: number; y: number } | null {
    const spot = this.spotAt(at)
    const half = BUILDINGS[type].lado / 2
    return spot && { x: Math.round(spot.x - half), y: Math.round(spot.z - half) }
  }

  private moveGhost(match: Match, at: Pointer, type: BuildingType): void {
    const corner = this.cornerAt(at, type)
    if (!corner) return
    const { x, y } = corner
    const now = performance.now()
    const key = `${type},${x},${y}`
    if (key !== this.checked.key || now - this.checked.time > RECHECK) {
      this.checked = { key, time: now }
      const site = match.economy.site(type, x, y)
      const { size } = match.simulation.map
      const taken = new Set(site.problem === 'ocupado' ? site.taken : [])
      const cells: { x: number; y: number; allowed: boolean }[] = []
      const { lado } = BUILDINGS[type]
      for (let ty = y; ty < y + lado; ty++) for (let tx = x; tx < x + lado; tx++) cells.push({ x: tx, y: ty, allowed: site.problem === 'ocupado' ? !taken.has(ty * size + tx) : site.problem === null })
      match.ghost = { type, player: PLAYER, x, y, allowed: site.problem === null, cells } satisfies Ghost & { cells: unknown }
      this.problem = site.problem ? SITE_TEXT[site.problem] : ''
    }
    this.onHint(this.problem ? { text: this.problem, x: at.clientX, y: at.clientY, bad: true } : null)
  }
  private problem = ''

  /** Pone la obra donde está el cursor. Con mayúsculas se sigue colocando otra igual. */
  private putDown(event: PointerEvent): void {
    const { match, placing } = this
    const corner = placing && this.cornerAt(event, placing)
    if (!match || !corner || !match.build(placing, corner.x, corner.y, event.shiftKey)) return
    this.checked.key = ''
    if (!event.shiftKey) this.place(null)
  }

  // --- Teclado ---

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
    if (action === null) return
    if (action === 'parar') match.stop()
    else if (action === 'soltar') this.release(match)
    else if (action === 'ejercito') match.selection.set(match.army)
    else if (action === 'centrar') this.centerOnChosen(match)
    else if (action === 'base') this.goToBase()
    else if (action === 'ocioso') this.pickIdle()
    else if (action === 'entrenar') match.trainHere(event.shiftKey ? BATCH : 1)
    else if (action === 'edad') match.advanceAge()
    else if (action in BUILDINGS) this.startBuilding(match, action as BuildingType)
    else return
    event.preventDefault()
  }

  private startBuilding(match: Match, type: BuildingType): void {
    if (match.builders.length === 0) match.say('Elige antes a los aldeanos que van a construir', 'mal')
    else this.place(type)
  }

  /** Primero se deja lo que se estuviera colocando y luego lo elegido. */
  private release(match: Match): void {
    if (this.placing) this.place(null)
    else match.selection.set([])
  }

  /** Elige al siguiente aldeano parado y va a él. */
  pickIdle(): void {
    const { match } = this
    if (!match) return
    const id = match.nextIdle()
    if (id < 0) return match.say('Todos los aldeanos están trabajando', 'bien')
    match.selection.set([id])
    this.centerOn([id])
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

  private centerOnChosen({ chosen, selected }: Match): void {
    if (chosen) this.view.rig?.lookAt(chosen.x + chosen.side / 2, chosen.y + chosen.side / 2)
    else this.centerOn(selected)
  }

  /** Va al centro urbano y lo elige. */
  goToBase(): void {
    const home = this.match?.home
    if (!home) return
    this.view.rig?.lookAt(home.x, home.y)
    if (home.building) this.match!.selection.setBuilding(home.building.id)
  }

  dispose(): void {
    this.abort.abort()
  }
}
