import recursos from '../data/recursos.json' with { type: 'json' }
import type { Ghost } from '../render/buildings/building-view.ts'
import type { View } from '../render/view.ts'
import { centerOf, isDamaged } from '../sim/economy/buildings.ts'
import { BUILDINGS, type BuildingType } from '../sim/economy/rules.ts'
import { RESOURCES } from '../sim/map/types.ts'
import { UNIT_STATS } from '../sim/units.ts'
import { isTyping } from './controls.ts'
import { actionOf, defaultKeys, type Action, type KeyMap, type Section } from './keys.ts'
import type { Match, Target } from './match.ts'
import { resourceName, SITE_TEXT } from './messages.ts'
import { buildingsIn, hitBuilding, hitNode, hitUnit, nearest, unitAt, unitsIn, type Hit, type Rect } from './picking.ts'
import { PLAYER } from './sides.ts'
import { villagerText } from './work.ts'

/** Píxeles que hay que arrastrar para que un clic pase a ser un recuadro. */
const DRAG = 6
/** Milisegundos entre dos pulsaciones seguidas. */
const DOUBLE = 350
/** Lo mismo sobre un edificio, que no se mueve: se espera tanto como en Windows. */
const DOUBLE_STILL = 500
/** Milisegundos entre dos miradas a lo que hay bajo el cursor. */
const LOOK = 50
/** Milisegundos hasta volver a comprobar si cabe el edificio que se está colocando. */
const RECHECK = 250
/** Unidades que se piden de una vez con mayúsculas. */
export const BATCH = 5
/** Las teclas de lo que entrena un edificio, en el orden de su lista. */
export const TRAINING: readonly Action[] = ['entrenar', 'especial']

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

/** Una tropa escondida detrás de un edificio no se elige ni se señala al apuntar a él. */
const inSight = (hit: Hit | null, building: Hit | null): number | null => (hit && building && building.depth < hit.depth && hit.gap >= building.gap ? null : (hit?.id ?? null))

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
  /** Pide parar o seguir la partida. */
  onPause: () => void = () => {}
  /** Pide abrir el menú de pausa. */
  onMenu: () => void = () => {}
  /** El edificio que se está colocando. */
  placing: BuildingType | null = null
  /** ¿El siguiente clic dice hacia dónde avanzar atacando? */
  aiming = false
  /** Se ha señalado ya alguno con mayúsculas: al soltarlas, se deja de señalar. */
  private struck = false
  private readonly modeListeners = new Set<() => void>()
  private drag: Drag | null = null
  /** Última posición del cursor sobre el mapa. */
  private pointer: Pointer | null = null
  private looked = 0
  private checked = { key: '', time: 0 }
  /** Lo último que se pulsó, que es un tipo de tropa o un edificio, y dónde. */
  private lastClick = { what: '', time: 0, x: 0, y: 0 }
  private second: ReturnType<typeof setTimeout> | undefined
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
    window.addEventListener('keyup', (e) => void (e.key === 'Shift' && this.struck && this.aim(false)), { signal })
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled
    if (enabled) return
    this.endDrag()
    this.awaitSecond(0)
    this.place(null)
    this.aim(false)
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
      if (this.aiming) return this.strike(event)
      this.drag = { x, y, ground: this.spotAt(event), atX: x, atY: y, add: event.shiftKey, open: false }
      this.canvas.setPointerCapture(event.pointerId)
    } else if (event.button === 2) {
      if (this.placing) return this.place(null)
      if (this.aiming) return this.aim(false)
      // Soltar el recuadro a medias con el botón derecho es arrepentirse, no mandar.
      if (this.drag?.open) return this.endDrag()
      const spot = this.spotAt(event)
      if (spot) match.command(this.targetAt(event, spot), spot.x, spot.z, event.shiftKey)
    }
  }

  private onMove(event: PointerEvent): void {
    this.pointer = { clientX: event.clientX, clientY: event.clientY }
    const { drag, lastClick } = this
    if (Math.hypot(event.clientX - lastClick.x, event.clientY - lastClick.y) >= DRAG) this.awaitSecond(0)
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
    if (this.aiming && !match.fights) this.aim(false)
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
    // Primero las propias: en una pelea es a quien se quiere dar órdenes.
    const mine = inSight(hitUnit(match.units, shown, project, x, y, match.isMine), building)
    const other = mine ?? inSight(hitUnit(match.units, shown, project, x, y, match.shows), building)
    const type = mine === null ? -1 : match.units.data.Unit.type[mine]!
    // Las tropas se mueven entre un clic y otro: vale cualquiera igual. Un edificio tiene que ser el mismo.
    const what = mine !== null ? `tropa ${type}` : other === null && building ? `edificio ${building.id}` : ''
    const time = performance.now()
    const limit = mine === null ? DOUBLE_STILL : DOUBLE
    const again = what !== '' && what === this.lastClick.what && time - this.lastClick.time < limit
    const all = event.ctrlKey || again
    this.lastClick = { what, time, x, y }
    if (what && !again) this.awaitSecond(limit)
    if (mine !== null) {
      if (all) match.selection.set([...(add ? match.selected : []), ...this.mineIn(this.screen, (id) => match.units.data.Unit.type[id] === type)])
      else this.pick([mine], add)
    } else if (other === null && building) this.pickBuilding(match, building.id, add, all)
    else if (!add) match.selection.set(other === null ? [] : [other])
  }

  /**
   * Mientras pueda venir la segunda mitad de un doble clic, el panel de lo elegido deja pasar el ratón: se abre
   * con la primera y puede quedar justo debajo del cursor. Si el cursor se va a otro sitio, ya no hay nada que esperar.
   */
  private awaitSecond(milliseconds: number): void {
    clearTimeout(this.second)
    this.canvas.toggleAttribute('data-doble', milliseconds > 0)
    if (milliseconds > 0) this.second = setTimeout(() => this.awaitSecond(0), milliseconds)
  }

  /** Elige un edificio o, con `all`, todos los iguales que se ven. Con `add` se suman a los que ya hubiera, y uno que ya estaba se quita. */
  private pickBuilding(match: Match, id: number, add: boolean, all: boolean): void {
    const { selection, chosen: [first] } = match
    const { type } = match.lookout.building(id)!
    /** Lo elegido admite más: son edificios propios y terminados. */
    const open = first !== undefined && match.joins(first.id, first.type)
    if (add) {
      // Con mayúsculas no se pierde lo elegido: ni las tropas ni otros edificios.
      if (match.selected.length > 0) return
      if (open && !match.joins(id, first.type)) return match.refuse('Solo se eligen juntos edificios iguales y ya terminados')
      if (open && !all) return selection.toggleBuilding(id)
    }
    const equal = all && match.joins(id, type) ? buildingsIn(match.buildings.all, this.view, this.view.projector(), this.screen).filter((other) => match.joins(other, type)) : []
    selection.setBuildings([...(add && open ? selection.buildings : []), id, ...equal])
  }

  private get screen(): Rect {
    const { left, top, right, bottom } = this.canvas.getBoundingClientRect()
    return { left, top, right, bottom }
  }

  // --- Qué hay bajo el cursor ---

  private buildingAt({ buildings }: Match, { clientX, clientY }: Pointer): Hit | null {
    return hitBuilding(buildings.all, this.view, this.view.projector(), clientX, clientY)
  }

  /** Lo que hay en un punto y puede recibir una orden: un rival, un edificio o un recurso. */
  private targetAt(at: Pointer, spot: Spot): Target | null {
    const { match, view } = this
    const land = view.landscape
    if (!match || !land) return null
    const { nodes } = match.economy
    const project = view.projector()
    const foe = hitUnit(match.units, view.units.shown, project, at.clientX, at.clientY, (id) => !match.isMine(id) && match.shows(id))
    const building = this.buildingAt(match, at)
    const node = hitNode(nodes, match.simulation.map.size, land.heightAt, project, at.clientX, at.clientY, spot)
    const best = nearest(foe, nearest(building, node))
    return best && { kind: best === foe ? 'unit' : best === building ? 'building' : 'node', id: best.id }
  }

  /** El aldeano propio al que se apunta. Con algo más bajo el cursor, solo si se le da de lleno. */
  private villagerAt(match: Match, at: Pointer, target: Target | null): number | null {
    const hit = hitUnit(match.units, this.view.units.shown, this.view.projector(), at.clientX, at.clientY, (id) => match.isMine(id) && match.isVillager(id))
    if (!hit || target?.kind === 'unit' || (target && hit.gap > 0)) return null
    return inSight(hit, target?.kind === 'building' ? this.buildingAt(match, at) : null)
  }

  /** Señala lo que hay bajo el cursor y dice qué es. */
  private look(match: Match, at: Pointer): void {
    const spot = this.spotAt(at)
    const target = spot && this.targetAt(at, spot)
    const attacks = target !== null && match.armed && match.isFoe(target)
    match.hover = null
    let text = ''
    if (target?.kind === 'unit') {
      const { shown } = this.view.units
      const { Unit } = match.units.data
      text = `${UNIT_STATS[Unit.type[target.id]!]!.nombre} rival`
      if (attacks) match.hover = { x: shown.x[target.id]!, z: shown.z[target.id]!, radius: Unit.radius[target.id]! * 1.35, foe: true }
    } else if (target?.kind === 'node') {
      const { nodes } = match.economy
      const kind = nodes.kind[target.id]!
      const id = RESOURCES[kind]!
      text = `${recursos.tipos[id].fuente}: quedan ${nodes.left[target.id]!} de ${resourceName(id)}`
      if (match.builders.length > 0) match.hover = { x: nodes.x[target.id]! + 0.5, z: nodes.y[target.id]! + 0.5, radius: 0.72 }
    } else if (target?.kind === 'building') {
      const building = match.lookout.building(target.id)!
      const { type, player, done, work, effort, health, strength, x, y, side } = building
      text = BUILDINGS[type].nombre
      if (player !== PLAYER) text += ' rival'
      if (!done) text += `, en obras: ${Math.floor((work / effort) * 100)} %`
      else if (isDamaged(building)) {
        text += `: le queda el ${Math.ceil((health / strength) * 100)} % de vida`
        if (player === PLAYER && match.builders.length > 0) text += '. Clic derecho para reparar'
      }
      if (attacks) match.hover = { x, z: y, radius: side / 2, side, foe: true }
    }
    // Junto a su árbol o en su cultivo, interesa más lo que lleva que lo que tiene al lado.
    const villager = this.villagerAt(match, at, target)
    if (villager !== null) text = villagerText(match, villager)
    const clickable = target?.kind === 'building' || match.hover !== null || unitAt(match.units, this.view.units.shown, this.view.projector(), at.clientX, at.clientY, match.shows) !== null
    this.canvas.style.cursor = attacks || this.aiming ? 'crosshair' : clickable ? 'pointer' : ''
    this.onHint(text && !this.drag?.open ? { text, x: at.clientX, y: at.clientY, bad: false } : null)
  }

  /** Avisa cuando cambia lo que hará el siguiente clic: colocar un edificio o señalar adónde atacar. */
  onMode(listener: () => void): () => void {
    this.modeListeners.add(listener)
    return () => this.modeListeners.delete(listener)
  }

  private modeChanged(): void {
    for (const listener of this.modeListeners) listener()
  }

  // --- Avanzar atacando ---

  /** El siguiente clic dirá hacia dónde avanzar atacando, o lo deja. */
  aim(on: boolean): void {
    const next = on && this.match !== null && this.match.fights
    if (next === this.aiming) return
    this.place(null)
    this.aiming = next
    this.struck = false
    this.canvas.style.cursor = next ? 'crosshair' : ''
    this.modeChanged()
  }

  /** Avanza atacando hacia un sitio del mapa. Con `later`, después de lo que ya tengan mandado, y se puede señalar otro más. */
  strikeAt(target: Target | null, x: number, y: number, later = false): void {
    const { match } = this
    if (!match) return
    if (target && match.isFoe(target)) match.attack(target, later)
    else match.assault(x, y, later)
    this.struck = later
    if (!later) this.aim(false)
  }

  private strike(event: PointerEvent): void {
    const spot = this.spotAt(event)
    if (spot) this.strikeAt(this.targetAt(event, spot), spot.x, spot.z, event.shiftKey)
  }

  // --- Colocar edificios ---

  /** Empieza a colocar un edificio, o lo deja con `null`. */
  place(type: BuildingType | null): void {
    const next = type && this.match?.canPlace(type) ? type : null
    if (next === this.placing) return
    if (next) this.aim(false)
    this.placing = next
    this.checked.key = ''
    if (this.match) this.match.ghost = this.match.hover = null
    this.canvas.style.cursor = ''
    this.onHint(null)
    this.modeChanged()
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
      const site = match.site(type, x, y)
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
    const action = actionOf(this.keys, event.code, this.section(match))
    if (action === null) return
    if (action === 'parar') match.stop()
    else if (action === 'atacar') this.aim(!this.aiming)
    else if (action === 'explorar') {
      // Con la tecla mantenida se pondría y se quitaría sin parar.
      if (!event.repeat) match.explore(event.shiftKey)
    }
    else if (action === 'pausa') this.onPause()
    else if (action === 'alarma') this.goToAlarm()
    else if (action === 'soltar') this.release(match, event.repeat)
    else if (action === 'ejercito') match.selection.set(match.army)
    else if (action === 'centrar') this.centerOnChosen(match)
    else if (action === 'base') this.goToBase()
    else if (action === 'ocioso') this.pickIdle()
    else if (TRAINING.includes(action)) match.trainHere(TRAINING.indexOf(action), event.shiftKey ? BATCH : 1)
    else if (action === 'edad') match.advanceAge()
    else if (action in BUILDINGS) this.startBuilding(match, action as BuildingType)
    else return
    event.preventDefault()
  }

  /** De qué son las teclas que valen para varias cosas, según lo que haya elegido. */
  private section(match: Match): Section {
    if (match.chosen.length > 0) return 'edificios'
    return match.builders.length === 0 && match.commands ? 'tropas' : 'construir'
  }

  private startBuilding(match: Match, type: BuildingType): void {
    if (match.builders.length === 0) match.refuse('Elige antes a los aldeanos que van a construir')
    else this.place(type)
  }

  /** Primero se deja lo que se estuviera colocando o señalando y luego lo elegido. Si no hay nada que dejar, se abre el menú. */
  private release(match: Match, repeat: boolean): void {
    if (this.placing) this.place(null)
    else if (this.aiming) this.aim(false)
    else if (match.selected.length > 0 || match.chosen.length > 0) match.selection.set([])
    // Con la tecla mantenida se abriría y se cerraría sin parar.
    else if (!repeat) this.onMenu()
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
    if (ctrlKey) {
      match.saveGroup(n)
      return match.onCue('clic')
    }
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
    if (chosen.length === 0) return this.centerOn(selected)
    const middle = (axis: 'x' | 'y') => chosen.reduce((sum, building) => sum + centerOf(building)[axis], 0) / chosen.length
    this.view.rig?.lookAt(middle('x'), middle('y'))
  }

  /** Va al sitio del último ataque que se ha sufrido. */
  goToAlarm(): void {
    const { match } = this
    if (!match) return
    const { lastAlarm } = match
    if (lastAlarm) this.view.rig?.lookAt(lastAlarm.x, lastAlarm.y)
    else match.say('Nadie te está atacando', 'bien')
  }

  /** Va al centro urbano y lo elige. */
  goToBase(): void {
    const home = this.match?.home
    if (!home) return
    this.view.rig?.lookAt(home.x, home.y)
    if (home.building) this.match!.selection.setBuildings([home.building.id])
  }

  dispose(): void {
    this.awaitSecond(0)
    this.abort.abort()
  }
}
