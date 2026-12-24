import recursos from '../data/recursos.json' with { type: 'json' }
import tropas from '../data/tropas.json' with { type: 'json' }
import type { Stage } from '../render/view.ts'
import { centerOf, type Building } from '../sim/economy/buildings.ts'
import type { Economy } from '../sim/economy/economy.ts'
import { ADVANCE, AGE_COST, BUILDING_COST, BUILDINGS, FOOD, queueTicks, START, trains, UNIT_COST, VILLAGER, type BuildingType } from '../sim/economy/rules.ts'
import type { Player } from '../sim/economy/treasury.ts'
import { RESOURCES, type Base, type GameMap } from '../sim/map/types.ts'
import type { PathSource } from '../sim/paths/service.ts'
import type { WalkGrid } from '../sim/paths/walk-grid.ts'
import { Simulation, TICKS } from '../sim/simulation.ts'
import { Task, UNIT_STATS, UNIT_TYPES, type UnitType } from '../sim/units.ts'
import { eventText, listOf, refusalText, SITE_TEXT, type Message } from './messages.ts'
import { Selection } from './selection.ts'

/** Pasos de simulación que se recuperan como mucho tras un parón. */
const CATCH_UP = 4
/** Segundos que se ve el destino de una orden. */
const GOAL_TIME = 1
/** Segundos que se lee un aviso y cuántos hay a la vez. */
const MESSAGE_TIME = 5
const MESSAGES = 3
/** Bando de quien juega. */
export const PLAYER = 0
/** Lo rápido que puede ir el tiempo. */
export const SPEEDS: readonly number[] = START.velocidades

type Goal = Stage['goals'][number]
type Source = PathSource & { dispose?(): void }
/** Lo que hay bajo el cursor, además del suelo. */
export type Target = { kind: 'unit' | 'building' | 'node'; id: number }

/** Reparte un número de tropas según el peso de cada tipo; lo que sobra va al primero. */
export function composeArmy(size: number, share: Partial<Record<UnitType, number>>): UnitType[] {
  const kinds = Object.entries(share) as [UnitType, number][]
  const total = kinds.reduce((sum, [, part]) => sum + part, 0)
  const counts = kinds.map(([, part]) => Math.floor((size * part) / total))
  counts[0]! += size - counts.reduce((a, b) => a + b, 0)
  return kinds.flatMap(([type], i) => Array.from({ length: counts[i]! }, () => type))
}

/** Una partida en marcha: hace avanzar la simulación y recuerda qué hay elegido. */
export class Match implements Stage {
  readonly simulation: Simulation
  readonly selection = new Selection()
  readonly stepsPerSecond = TICKS
  between = 0
  speed = 1
  goals: Goal[] = []
  ghost: Stage['ghost'] = null
  hover: Stage['hover'] = null
  /** Avisos que se están enseñando, del más viejo al más nuevo. */
  messages: readonly Message[] = []
  onMessages: () => void = () => {}
  /** Pasos pendientes de dar. */
  private debt = 0
  /** A quiénes se acaba de mandar: en cuanto tengan sitio asignado, se enseña. */
  private sent: readonly number[] = []
  private written = 0
  private lastIdle = -1
  private readonly paths: Source

  /** Con `army` se empieza con ese ejército, para medir; sin él, con unos pocos aldeanos. */
  constructor(map: GameMap, paths: (grid: WalkGrid) => Source, army?: number) {
    let source!: Source
    this.simulation = new Simulation(map, (grid) => (source = paths(grid)))
    this.paths = source
    const { guarnicion, ejercito } = tropas
    const size = Object.values(guarnicion).reduce((a, b) => a + b, 0)
    for (const { jugador, x, y } of map.bases) {
      this.simulation.found('centro', jugador, x, y)
      if (jugador !== PLAYER) this.simulation.spawn(jugador, composeArmy(size, guarnicion), x + 0.5, y + 6)
      else if (army !== undefined) this.simulation.spawn(jugador, composeArmy(army, ejercito), x + 0.5, y + 7)
      else this.simulation.spawn(jugador, Array.from({ length: START.aldeanos }, () => 'aldeano'), x + 0.5, y + 4.6)
    }
  }

  // --- Qué hay ---

  get units() {
    return this.simulation.units
  }

  get economy(): Economy {
    return this.simulation.economy
  }

  get buildings() {
    return this.economy.buildings
  }

  get nodes() {
    return this.economy.nodes
  }

  get gone(): readonly number[] {
    return this.economy.nodes.gone
  }

  /** Las reservas, la edad y los habitantes de quien juega. */
  get me(): Player {
    return this.economy.players[PLAYER]!
  }

  get base(): Base | undefined {
    return this.simulation.map.bases.find((base) => base.jugador === PLAYER)
  }

  /** Dónde está el primer centro urbano que quede en pie; si no hay ninguno, donde se empezó. */
  get home(): { x: number; y: number; building: Building | null } | null {
    for (const building of this.buildings.all) if (building.player === PLAYER && building.type === 'centro' && building.done) return { ...centerOf(building), building }
    return this.base ? { x: this.base.x + 0.5, y: this.base.y + 0.5, building: null } : null
  }

  isMine = (id: number): boolean => this.units.has(id) && this.units.data.Unit.player[id] === PLAYER

  private isVillager = (id: number): boolean => this.units.data.Unit.type[id] === VILLAGER

  /** Todas las tropas propias, sin los aldeanos. */
  get army(): number[] {
    return this.units.all.filter((id) => this.isMine(id) && !this.isVillager(id))
  }

  /** Aldeanos propios que no están haciendo nada. */
  get idle(): number[] {
    const { task } = this.units.data.Job
    return this.units.all.filter((id) => this.isMine(id) && this.isVillager(id) && task[id] === Task.None && !this.units.isMoving(id))
  }

  /** Cuántos aldeanos trabajan en cada recurso, en el orden de `RESOURCES`. */
  get workers(): number[] {
    const { Job } = this.units.data
    const counts = RESOURCES.map(() => 0)
    for (const id of this.units.all) {
      if (!this.isMine(id)) continue
      if (Job.task[id] === Task.Gather) counts[this.economy.nodes.kind[Job.target[id]!]!]!++
      else if (Job.task[id] === Task.Farm) counts[FOOD]!++
    }
    return counts
  }

  /** Cuánto falta para la edad siguiente, de 0 a 1, o `null` si no se está pasando. */
  get ageProgress(): number | null {
    if (!this.me.advancing) return null
    for (const { player, queue, spent, started } of this.buildings.all) if (player === PLAYER && started && queue[0] === ADVANCE) return spent / queueTicks(ADVANCE, this.me.age)
    return 0
  }

  /** Qué está haciendo cada aldeano, contado: «3 a por madera y 1 sin trabajo». */
  describeWork(ids: readonly number[]): string {
    const { Job } = this.units.data
    const counts = new Map<string, number>()
    const add = (what: string) => counts.set(what, (counts.get(what) ?? 0) + 1)
    for (const id of ids) {
      const task = Job.task[id]
      if (task === Task.Gather) add(`a por ${recursos.tipos[RESOURCES[this.economy.nodes.kind[Job.target[id]!]!]!].nombre.toLowerCase()}`)
      else if (task === Task.Farm) add('en los cultivos')
      else if (task === Task.Build) add('construyendo')
      else if (task === Task.Deliver) add('llevando su carga')
      else add(this.units.isMoving(id) ? 'de camino' : 'sin trabajo')
    }
    return listOf([...counts].sort((a, b) => b[1] - a[1]).map(([what, count]) => `${count} ${what}`))
  }

  /** Cuántas hay de cada tipo, en el orden de `unidades.json`. */
  countTypes(ids: readonly number[]): { type: UnitType; count: number }[] {
    const counts = UNIT_TYPES.map((type) => ({ type, count: 0 }))
    for (const id of ids) counts[this.units.data.Unit.type[id]!]!.count++
    return counts.filter(({ count }) => count > 0)
  }

  /** Centro de un grupo de unidades, o `null` si no hay ninguna. */
  centerOf(ids: readonly number[]): { x: number; y: number } | null {
    if (ids.length === 0) return null
    const { x, y } = this.units.data.Position
    return { x: ids.reduce((sum, id) => sum + x[id]!, 0) / ids.length, y: ids.reduce((sum, id) => sum + y[id]!, 0) / ids.length }
  }

  // --- Lo elegido ---

  get selected(): readonly number[] {
    return this.selection.ids
  }

  get chosen(): Building | null {
    return this.buildings.get(this.selection.building) ?? null
  }

  /** ¿Lo elegido es de otro bando? Entonces solo se puede mirar. */
  get watching(): boolean {
    const [first] = this.selection.ids
    if (first !== undefined) return !this.isMine(first)
    return this.chosen !== null && this.chosen.player !== PLAYER
  }

  /** Los aldeanos propios que hay entre lo elegido. */
  get builders(): number[] {
    return this.selected.filter((id) => this.isMine(id) && this.isVillager(id))
  }

  /** El edificio propio y terminado que está elegido. */
  private get ready(): Building | null {
    const { chosen } = this
    return chosen?.done && chosen.player === PLAYER ? chosen : null
  }

  get rally(): Stage['rally'] {
    const rally = this.ready?.rally
    return rally ? { x: rally.x, z: rally.y, player: PLAYER } : null
  }

  /** El siguiente aldeano parado, o -1. Cada vez que se pide pasa a otro. */
  nextIdle(): number {
    const { idle } = this
    this.lastIdle = idle.find((id) => id > this.lastIdle) ?? idle[0] ?? -1
    return this.lastIdle
  }

  saveGroup(n: number): void {
    if (!this.watching) this.selection.saveGroup(n)
  }

  // --- Órdenes ---

  /** Clic derecho: lo que haga falta según lo que haya en ese punto. */
  command(target: Target | null, x: number, y: number): void {
    const { nodes, ready } = this
    // El suelo que se ve detrás de un árbol no es donde está el árbol.
    const node = target?.kind === 'node' ? { x: nodes.x[target.id]! + 0.5, y: nodes.y[target.id]! + 0.5 } : null
    if (ready) return this.setRally(ready, node?.x ?? x, node?.y ?? y)
    const units = [...this.selected]
    if (units.length === 0 || this.watching) return
    const villagers = this.builders.length > 0
    if (node && villagers) {
      this.simulation.order({ kind: 'gather', player: PLAYER, units, node: target!.id })
      return this.point(units, node.x, node.y, 0.8)
    }
    const building = target?.kind === 'building' ? this.buildings.get(target.id) : undefined
    if (building?.player === PLAYER && villagers) {
      this.simulation.order({ kind: 'work', player: PLAYER, units, building: building.id })
      const center = centerOf(building)
      return this.point(units, center.x, center.y, building.side * 0.62)
    }
    this.move(x, y)
  }

  move(x: number, y: number): void {
    const units = [...this.selected]
    if (units.length === 0 || this.watching) return
    this.simulation.order({ kind: 'move', player: PLAYER, units, x, y })
    this.point(units, x, y, 0.6)
  }

  /** Señala adónde se acaba de mandar a unas unidades. */
  private point(units: readonly number[], x: number, y: number, radius: number): void {
    this.sent = units
    this.goals = [{ x, z: y, radius, age: 0 }]
  }

  stop(): void {
    const units = this.selected
    if (units.length === 0 || this.watching) return
    this.simulation.order({ kind: 'stop', player: PLAYER, units: [...units] })
    this.goals = []
    this.sent = []
  }

  private setRally(building: Building, x: number, y: number): void {
    if (!BUILDINGS[building.type].entrena) return
    this.simulation.order({ kind: 'rally', player: PLAYER, building: building.id, x, y })
    this.goals = [{ x, z: y, radius: 0.6, age: 0 }]
  }

  /** ¿Se puede empezar a colocar este edificio? Si no, dice por qué. */
  canPlace(type: BuildingType): boolean {
    if (this.builders.length === 0) return false
    const refusal = this.economy.refusesBuilding(PLAYER, type)
    if (refusal) this.say(refusalText(refusal, this.me, BUILDING_COST[type], BUILDINGS[type].edad), 'mal')
    return refusal === null
  }

  /** Empieza una obra con la esquina noroeste en una casilla. Con `later`, quien ya esté en otra la acaba antes. */
  build(type: BuildingType, x: number, y: number, later: boolean): boolean {
    if (!this.canPlace(type)) return false
    const { problem } = this.economy.site(type, x, y)
    if (problem) {
      this.say(SITE_TEXT[problem], 'mal')
      return false
    }
    this.simulation.order({ kind: 'build', player: PLAYER, units: this.builders, type, x, y, later })
    return true
  }

  /** Pone en cola una o varias unidades en el edificio elegido. */
  train(unit: UnitType, count = 1): void {
    const { ready, me } = this
    const index = UNIT_TYPES.indexOf(unit)
    if (!ready || !trains(ready.type, index)) return
    const refusal = this.economy.refusesTraining(PLAYER, ready, index)
    if (refusal) return this.say(refusalText(refusal, me, UNIT_COST[index]!, UNIT_STATS[index]!.edad), 'mal')
    // Las que no se puedan pagar, la simulación no las pone.
    for (let k = 0; k < count; k++) this.simulation.order({ kind: 'train', player: PLAYER, building: ready.id, unit })
  }

  /** Entrena lo que sepa hacer el edificio elegido: es la orden de la tecla. */
  trainHere(count: number): void {
    const [unit] = this.ready ? (BUILDINGS[this.ready.type].entrena ?? []) : []
    if (unit) this.train(unit, count)
  }

  advanceAge(): void {
    const { ready, me } = this
    if (!ready || !BUILDINGS[ready.type].avanza) return
    const refusal = this.economy.refusesAdvance(PLAYER, ready)
    if (refusal) return refusal === 'ya' && !me.advancing ? undefined : this.say(refusalText(refusal, me, AGE_COST[me.age + 1] ?? []), 'mal')
    this.simulation.order({ kind: 'advance', player: PLAYER, building: ready.id })
  }

  cancel(slot: number): void {
    if (this.ready) this.simulation.order({ kind: 'cancel', player: PLAYER, building: this.ready.id, slot })
  }

  demolish(): void {
    const { chosen } = this
    if (chosen?.player === PLAYER) this.simulation.order({ kind: 'demolish', player: PLAYER, building: chosen.id })
  }

  // --- Avisos ---

  say(text: string, tone: Message['tone']): void {
    // Repetido no se amontona: solo se alarga.
    this.messages = [...this.messages.filter((message) => message.text !== text), { id: ++this.written, text, tone, left: MESSAGE_TIME }].slice(-MESSAGES)
    this.onMessages()
  }

  // --- El tiempo ---

  /** Avanza la partida lo que ha durado el último fotograma. */
  advance(dt: number): void {
    this.debt = Math.min(this.debt + dt * TICKS * this.speed, CATCH_UP)
    while (this.debt >= 1) {
      // Si falta una ruta por llegar se espera: saltársela daría una partida distinta.
      if (!this.simulation.ready) {
        this.debt = 1
        break
      }
      this.simulation.step()
      this.debt--
      this.markPosts()
      this.tell()
    }
    this.between = this.debt
    for (const goal of this.goals) goal.age += dt / GOAL_TIME
    if (this.goals.some((goal) => goal.age >= 1)) this.goals = this.goals.filter((goal) => goal.age < 1)
    for (const message of this.messages) message.left -= dt
    if (this.messages.some(({ left }) => left <= 0)) {
      this.messages = this.messages.filter(({ left }) => left > 0)
      this.onMessages()
    }
  }

  /** Cuenta lo que ha pasado en el último paso y suelta el edificio elegido si ya no está. */
  private tell(): void {
    for (const event of this.economy.events) {
      const message = event.player === PLAYER ? eventText(event) : null
      if (message) this.say(message.text, message.tone)
    }
    if (this.selection.building && !this.chosen) this.selection.set([])
  }

  /** Enseña dónde se va a colocar cada una. */
  private markPosts(): void {
    if (this.sent.length === 0) return
    const { Post, Unit, Job } = this.units.data
    // Las que tienen trabajo van a un árbol o a una obra: ya se ha señalado.
    for (const id of this.sent) if (this.units.has(id) && !Job.task[id]) this.goals.push({ x: Post.x[id]!, z: Post.y[id]!, radius: Unit.radius[id]! * 0.5, age: 0, small: true })
    this.sent = []
  }

  dispose(): void {
    this.paths.dispose?.()
  }
}
