import { nearestTo, middleOf, type Board, type Point } from '../ai/camp.ts'
import { SPIRAL } from '../ai/plots.ts'
import { centerOf, cornerOf, distanceTo, type Building } from '../economy/buildings.ts'
import { checkSite } from '../economy/placement.ts'
import { BUILDING_TYPES, BUILDINGS, FOOD, isWalkable, VILLAGER, type Bag, type BuildingType } from '../economy/rules.ts'
import { refund } from '../economy/treasury.ts'
import type { GameEvent, Report } from '../events.ts'
import { RESOURCES } from '../map/types.ts'
import { TICKS } from '../ticks.ts'
import { CIVIL, Task, UNIT_TYPES, type UnitType } from '../units.ts'
import { amountAt, MISSIONS, type Amount, type Census, type Deed, type Duty, type Hoard, type Mission, type MissionRules, type Objective, type Speaker, type Spot, type When } from './mission.ts'

/** Lo que un guion puede mirar y hacer en la partida. */
export interface World extends Board {
  spawn(player: number, types: readonly UnitType[], x: number, y: number, face: Point): number[]
  /** Pone un edificio terminado con la esquina noroeste en una casilla. */
  found(type: BuildingType, player: number, x: number, y: number): number
  /** Unas unidades y unos edificios cambian de bando. */
  hand(units: readonly number[], buildings: readonly Building[], player: number): void
  report: Report
}

export type GoalState = 'oculto' | 'abierto' | 'hecho' | 'fallado'
/** Cómo va un objetivo, y el paso en el que cambió por última vez. */
export interface Goal {
  state: GoalState
  since: number
}

/** Algo que ha dicho alguien, el sitio del que hablaba y el paso en el que lo dijo. */
export interface Line {
  who: Speaker
  text: string
  place: Point | null
  tick: number
}

/** Tropas y edificios a los que el guion llama por un nombre. */
interface Group {
  player: number
  units: number[]
  buildings: number[]
  /** Los que ya han caído. */
  fallen: number
  duty: Duty | null
  /** Cuántas etapas de su camino se le han mandado ya. */
  leg: number
  /** Paso hasta el que no se puede mover de donde está. */
  stuck: number
}

export interface Outcome {
  won: boolean
  /** Por qué se ha perdido. */
  reason: string
}

/** La campaña es para uno: siempre lleva el primer bando. */
const HUMAN = 0
/** Pasos entre dos vistazos al guion, y entre dos órdenes a un mismo grupo. */
const LOOK = 5
const DRIVE = 40
/** Casillas a las que un grupo da por alcanzada una etapa, y a las que busca a quién atacar antes que un edificio. */
const ARRIVED = 8
const NEARBY = 12
/** Lo más lejos de donde se pide que se pone un edificio. */
const ASTRAY = 14

const list = <T>(value: T | readonly T[]): readonly T[] => (Array.isArray(value) ? (value as readonly T[]) : [value as T])
const gap = (ax: number, ay: number, bx: number, by: number) => Math.sqrt((ax - bx) * (ax - bx) + (ay - by) * (ay - by))

/** Todas las señales de la pantalla que espera una misión. */
function signalsIn(value: unknown): string[] {
  if (typeof value !== 'object' || value === null) return []
  return Object.entries(value).flatMap(([key, inner]) => (key === 'senal' && typeof inner === 'string' ? [inner] : signalsIn(inner)))
}

/**
 * El guion de una misión: qué objetivos hay, qué va pasando y quién gana. Forma parte de la
 * partida, así que con las mismas órdenes ocurre siempre lo mismo. Mueve a los grupos que
 * tienen nombre con las mismas órdenes que cualquiera.
 */
export class Script {
  readonly rules: MissionRules
  readonly mission: Mission
  /** Por objetivo, en el orden en que están escritos. */
  readonly goals = new Map<string, Goal>()
  /** Todo lo que se ha dicho. */
  log: Line[] = []
  outcome: Outcome | null = null
  private readonly world: World
  private tick = 0
  /** Paso en el que ocurrió cada suceso y se cumplió cada objetivo, por su nombre. */
  private readonly past = new Map<string, number>()
  private readonly groups = new Map<string, Group>()
  private readonly signals = new Set<string>()
  /** Lo que ha perdido y lo que ha hecho quien juega, por tipo de unidad y de edificio. */
  private lost: Record<string, number> = {}
  private made: Record<string, number> = {}
  /** Las unidades con nombre y, en negativo, los edificios: el rival automático ni los toca ni acude a defenderlos. */
  private led = new Set<number>()
  private readonly awaited: ReadonlySet<string>

  constructor(world: World, rules: MissionRules) {
    this.world = world
    this.rules = rules
    this.mission = MISSIONS[rules.id]
    this.awaited = new Set(signalsIn(this.mission))
    for (const { id } of this.mission.objetivos) this.goals.set(id, { state: 'oculto', since: 0 })
  }

  // --- Consultas: sirven también a los paneles ---

  /** ¿Lleva el guion a esta unidad, o a este edificio si el número es negativo? */
  leads(id: number): boolean {
    return this.led.has(id)
  }

  /** ¿Está parada a la fuerza? Entonces no hace caso a las órdenes. */
  holdsBack(id: number): boolean {
    for (const { stuck, units } of this.groups.values()) if (stuck > this.tick && units.includes(id)) return true
    return false
  }

  /** ¿Le interesa todavía que se haga algo en la pantalla? */
  awaits(signal: string): boolean {
    return this.awaited.has(signal) && !this.signals.has(signal)
  }

  /** Segundos que faltan para que se cumpla o se pierda un objetivo con plazo. */
  timeLeft({ id, aguanta, antes }: Objective): number | null {
    const { state, since } = this.goals.get(id)!
    const limit = aguanta ?? antes
    return limit === undefined || state !== 'abierto' ? null : Math.max(0, this.amount(limit) - (this.tick - since) / TICKS)
  }

  /** Cuánto se lleva de lo que pide un objetivo, si es algo que se cuenta. */
  progressOf({ hecho }: Objective): { now: number; goal: number } | null {
    return hecho ? this.count(hecho) : null
  }

  /**
   * Dónde está un objetivo, o `null` si no se sabe. De un grupo repartido se señala a quien esté
   * más al centro, y de uno que ya no está queda su sitio, si se llama igual.
   */
  placeOf(spot: Spot): Point | null {
    const group = typeof spot === 'string' ? this.groups.get(spot) : undefined
    const building = group?.buildings.map((id) => this.world.economy.buildings.get(id)).find((one) => one)
    if (building) return centerOf(building)
    if (group?.units.length) {
      const { units } = this.world
      const [inner] = nearestTo(units, group.units, middleOf(units, group.units), 1)
      return { x: units.data.Position.x[inner!]!, y: units.data.Position.y[inner!]! }
    }
    return typeof spot !== 'string' || this.mission.sitios[spot] || spot.startsWith('base') ? this.at(spot) : null
  }

  private amount(amount: Amount): number {
    return amountAt(amount, this.rules.difficulty)
  }

  private bagOf(hoard: Hoard): Bag {
    return RESOURCES.map((id) => this.amount(hoard[id] ?? 0))
  }

  private at(spot: Spot): Point {
    if (typeof spot !== 'string') {
      const [first, ...rest] = spot
      if (typeof first === 'number') return { x: first + 0.5, y: Number(rest[0]) + 0.5 }
      const { x, y } = this.at(first!)
      return { x: x + Number(rest[0]), y: y + Number(rest[1]) }
    }
    const site = this.mission.sitios[spot]
    if (site) return { x: site[0]! + 0.5, y: site[1]! + 0.5 }
    const base = this.world.map.bases.find(({ jugador }) => spot === `base${jugador}`)
    if (!base) throw new Error(`La misión no tiene ningún sitio «${spot}»`)
    return { x: base.x + 0.5, y: base.y + 0.5 }
  }

  // --- Lo que ocurre ---

  /** Coloca lo que hay al empezar. */
  begin(): void {
    const { players } = this.world.economy
    for (const [player, { edad = 0, reserva }] of this.mission.bandos.entries()) {
      players[player]!.age = this.amount(edad)
      if (reserva) players[player]!.stock = [...this.bagOf(reserva)]
    }
    for (const deed of this.mission.inicio) this.perform(deed)
    for (const { id, oculto, tras } of this.mission.objetivos) if (!oculto && !tras) this.turn(id, 'abierto')
  }

  signal(what: string): void {
    this.signals.add(what)
  }

  /** Se llama al acabar cada paso; sus órdenes se cumplen en el siguiente. */
  step(tick: number, events: readonly GameEvent[]): void {
    this.tick = tick
    for (const event of events) this.note(event)
    if (this.outcome) return
    if (tick % LOOK === 0) {
      for (const objective of this.mission.objetivos) this.judge(objective)
      for (const { id, cuando, repite, hacer } of this.mission.sucesos) {
        const last = this.past.get(id)
        if (last !== undefined && (repite === undefined || tick - last < this.amount(repite) * TICKS)) continue
        if (!this.holds(cuando)) continue
        this.past.set(id, tick)
        for (const deed of hacer) this.perform(deed)
      }
      this.conclude()
    }
    let turn = 0
    for (const group of this.groups.values()) if ((tick + turn++ * 3) % DRIVE === 0) this.drive(group)
  }

  private note(event: GameEvent): void {
    const count = (tally: Record<string, number>, type: string) => (tally[type] = (tally[type] ?? 0) + 1)
    if (event.kind === 'died') {
      if (event.player === HUMAN) count(this.lost, UNIT_TYPES[event.type]!)
      this.led.delete(event.unit)
      this.strike((group) => group.units, event.unit)
    } else if (event.kind === 'razed') {
      if (event.player === HUMAN && event.done && event.from >= 0) count(this.lost, event.type)
      this.led.delete(-event.building)
      this.strike((group) => group.buildings, event.building)
    } else if (event.kind === 'trained' && event.player === HUMAN) count(this.made, event.unit)
    else if (event.kind === 'built' && event.player === HUMAN) count(this.made, event.building)
  }

  /** Quita a alguien de su grupo. */
  private strike(pick: (group: Group) => number[], id: number): void {
    for (const group of this.groups.values()) {
      const at = pick(group).indexOf(id)
      if (at < 0) continue
      pick(group).splice(at, 1)
      group.fallen++
    }
  }

  /** Un objetivo cambia. */
  private turn(id: string, state: GoalState): void {
    Object.assign(this.goals.get(id)!, { state, since: this.tick })
    if (state === 'hecho') this.past.set(id, this.tick)
    this.world.report({ kind: 'goal', goal: id, state })
  }

  private judge(objective: Objective): void {
    const { id, tras, hecho, falla, aguanta, antes } = objective
    const goal = this.goals.get(id)!
    if (goal.state === 'oculto' && tras && this.past.has(tras)) this.turn(id, 'abierto')
    if (goal.state !== 'abierto') return
    if (hecho && this.holds(hecho)) this.turn(id, 'hecho')
    else if (falla && this.holds(falla)) this.turn(id, 'fallado')
    else if (this.timeLeft(objective) === 0) this.turn(id, aguanta === undefined && antes !== undefined ? 'fallado' : 'hecho')
  }

  /** ¿Se ha acabado la misión? */
  private conclude(): void {
    const { objetivos } = this.mission
    const main = objetivos.filter(({ secundario }) => !secundario)
    const failed = main.find(({ id }) => this.goals.get(id)!.state === 'fallado')
    if (this.world.economy.players[HUMAN]!.fallen) this.outcome = { won: false, reason: 'Han derribado tu centro urbano.' }
    else if (failed) this.outcome = { won: false, reason: failed.derrota ?? '' }
    else if (main.every(({ id }) => this.goals.get(id)!.state === 'hecho')) {
      for (const { id, alFinal } of objetivos) if (alFinal && this.goals.get(id)!.state === 'abierto') this.turn(id, 'hecho')
      this.outcome = { won: true, reason: '' }
    }
  }

  private perform(deed: Deed): void {
    const { world } = this
    if ('dice' in deed) this.log.push({ who: deed.dice, text: deed.texto, place: deed.mira === undefined ? null : this.placeOf(deed.mira), tick: this.tick })
    else if ('objetivo' in deed) {
      if (this.goals.get(deed.objetivo)!.state === 'oculto') this.turn(deed.objetivo, 'abierto')
    } else if ('salen' in deed) this.bring(deed)
    else if ('pon' in deed) for (let k = this.amount(deed.cuantos ?? 1); k > 0; k--) this.place(deed)
    else if ('para' in deed) {
      const group = this.groupOf(deed.para, HUMAN)
      group.stuck = this.tick + this.amount(deed.segundos) * TICKS
      world.order({ kind: 'stop', player: group.player, units: [...group.units] })
    } else if ('manda' in deed) Object.assign(this.groupOf(deed.manda, HUMAN), { duty: deed.orden, leg: 0 })
    else if ('da' in deed) refund(world.economy.players[HUMAN]!, this.bagOf(deed.da))
    else if ('entrega' in deed) {
      const group = this.groupOf(deed.entrega, deed.a)
      world.hand(group.units, group.buildings.map((id) => world.economy.buildings.get(id)!), deed.a)
      for (const id of [...group.units, ...group.buildings.map((building) => -building)]) if (deed.a === HUMAN) this.led.delete(id)
      Object.assign(group, { player: deed.a, duty: null, leg: 0 })
    } else {
      const { x, y } = this.at(deed.descubre)
      world.sight.scout(HUMAN, Math.floor(x), Math.floor(y), deed.radio)
    }
  }

  private groupOf(name: string, player: number): Group {
    let group = this.groups.get(name)
    if (!group) this.groups.set(name, (group = { player, units: [], buildings: [], fallen: 0, duty: null, leg: 0, stuck: 0 }))
    return group
  }

  /** Aparecen unas tropas. */
  private bring({ salen, en, bando = HUMAN, grupo, hacia, orden }: Extract<Deed, { salen: unknown }>): void {
    const types = (Object.entries(salen) as [UnitType, Amount][]).flatMap(([type, amount]) => Array.from({ length: this.amount(amount) }, () => type))
    if (types.length === 0 && !grupo) return
    const { x, y } = this.at(en)
    const goal = this.at(hacia ?? (orden && 'ataca' in orden ? (orden.por?.[0] ?? orden.ataca) : orden && 'va' in orden ? orden.va : [this.world.map.size / 2, this.world.map.size / 2]))
    const far = gap(goal.x, goal.y, x, y)
    const ids = this.world.spawn(bando, types, x, y, far < 0.5 ? { x: 0, y: 1 } : { x: (goal.x - x) / far, y: (goal.y - y) / far })
    if (!grupo) return
    const group = this.groupOf(grupo, bando)
    group.units.push(...ids)
    if (orden) Object.assign(group, { duty: orden, leg: 0 })
    if (bando !== HUMAN) for (const id of ids) this.led.add(id)
  }

  /** Pone un edificio en el solar más cercano en el que quepa. */
  private place({ pon, en, bando = HUMAN, grupo }: Extract<Deed, { pon: unknown }>): void {
    const { map, ground, economy } = this.world
    const { x, y } = this.at(en)
    const half = BUILDINGS[pon].lado / 2
    // Un centro urbano cae donde en una partida normal: así los cultivos casan igual a su alrededor.
    const corner = pon === 'centro' ? cornerOf(pon, Math.floor(x), Math.floor(y)) : { x: Math.round(x - half), y: Math.round(y - half) }
    const spot = SPIRAL.find(({ x: dx, y: dy, far }) => far <= ASTRAY && checkSite(map, ground, economy.buildings, pon, corner.x + dx, corner.y + dy).problem === null)
    if (!spot) {
      if (this.tick === 0) throw new Error(`No cabe «${pon}» cerca de ${JSON.stringify(en)}`)
      return
    }
    const id = this.world.found(pon, bando, corner.x + spot.x, corner.y + spot.y)
    if (!grupo) return
    this.groupOf(grupo, bando).buildings.push(id)
    if (bando !== HUMAN) this.led.add(-id)
  }

  // --- Condiciones ---

  private holds(when: When): boolean {
    const { economy, units, sight } = this.world
    const { segundos, tras, hecho, fallado, senal, edad, caen, ve, caido, no, alguna } = when
    if (segundos !== undefined && this.tick < this.amount(segundos) * TICKS) return false
    if (tras && !(this.tick - (this.past.get(tras[0]) ?? Infinity) >= this.amount(tras[1]) * TICKS)) return false
    if (hecho !== undefined && list(hecho).some((id) => this.goals.get(id)!.state !== 'hecho')) return false
    if (fallado !== undefined && this.goals.get(fallado)!.state !== 'fallado') return false
    if (senal !== undefined && !this.signals.has(senal)) return false
    if (edad !== undefined && economy.players[HUMAN]!.age < edad) return false
    if (caen && Object.entries(caen).some(([name, amount]) => (this.groups.get(name)?.fallen ?? 0) < this.amount(amount))) return false
    if (ve !== undefined) {
      const group = this.groups.get(ve)
      const { Position } = units.data
      if (!group || !(group.units.some((id) => sight.seesAt(HUMAN, Position.x[id]!, Position.y[id]!)) || group.buildings.some((id) => sight.seesBuilding(HUMAN, economy.buildings.get(id)!)))) return false
    }
    if (caido !== undefined && !economy.players[caido]!.fallen) return false
    if (no && this.holds(no)) return false
    if (alguna && !alguna.some((one) => this.holds(one))) return false
    if (when.pierde && Object.entries(when.pierde).some(([type, amount]) => (this.lost[type] ?? 0) < this.amount(amount))) return false
    // Lo demás se cuenta.
    const count = this.count(when)
    return !count || count.now >= count.goal
  }

  /** Suma lo que se lleva de todo lo que se cuenta en una condición. Lo que sobra de una cosa no tapa lo que falta de otra. */
  private count({ tiene, hace, trabajan, acabado, llega }: When): { now: number; goal: number } | null {
    let now = 0
    let goal = 0
    const add = (have: number, want: number) => {
      now += Math.min(have, want)
      goal += want
    }
    const all = (census: Census, have: (type: string) => number) => {
      for (const [type, amount] of Object.entries(census)) add(have(type), this.amount(amount))
    }
    if (tiene) all(tiene, (type) => this.owned(type))
    if (hace) all(hace, (type) => this.made[type] ?? 0)
    if (trabajan) for (const [what, amount] of Object.entries(trabajan)) add(this.working(what), this.amount(amount))
    if (acabado !== undefined) {
      const names = list(acabado)
      if (names.length > 1) for (const name of names) add(this.isGone(name) ? 1 : 0, 1)
      else {
        const { fallen = 0, units = [], buildings = [] } = this.groups.get(names[0]!) ?? {}
        // Un grupo que aún no ha salido no está acabado.
        add(fallen, Math.max(1, fallen + units.length + buildings.length))
      }
    }
    if (llega) {
      const { quien, a, radio, cuantos = 1 } = llega
      const { x, y } = this.at(a)
      const { Position, Unit } = this.world.units.data
      const members = quien === undefined ? this.world.units.all.filter((id) => Unit.player[id] === HUMAN) : (this.groups.get(quien)?.units ?? [])
      add(members.filter((id) => gap(Position.x[id]!, Position.y[id]!, x, y) <= radio).length, cuantos === 'todos' ? Math.max(1, members.length) : this.amount(cuantos))
    }
    return goal ? { now, goal } : null
  }

  private isGone(name: string): boolean {
    const group = this.groups.get(name)
    return group !== undefined && group.fallen > 0 && group.units.length + group.buildings.length === 0
  }

  /** Lo que tiene quien juega de un tipo de unidad o de edificio; `tropa` es todo el que pelea. */
  private owned(type: string): number {
    const { units, economy } = this.world
    const { Unit } = units.data
    if ((BUILDING_TYPES as string[]).includes(type)) return [...economy.buildings.all].filter((one) => one.player === HUMAN && one.done && one.type === type).length
    const index = UNIT_TYPES.indexOf(type as UnitType)
    return units.all.filter((id) => Unit.player[id] === HUMAN && (index < 0 ? !CIVIL[Unit.type[id]!] : Unit.type[id] === index)).length
  }

  private working(what: string): number {
    const { units, economy } = this.world
    const { Unit, Job } = units.data
    const kind = (RESOURCES as readonly string[]).indexOf(what)
    return units.all.filter((id) => {
      if (Unit.player[id] !== HUMAN) return false
      if (Job.task[id] === Task.Farm) return kind < 0 || kind === FOOD
      return Job.task[id] === Task.Gather && economy.nodes.kind[Job.target[id]!] === kind
    }).length
  }

  // --- Grupos ---

  /** Da a un grupo la orden que le toque. */
  private drive(group: Group): void {
    const { units } = this.world
    const { duty, player, units: members } = group
    if (!duty || members.length === 0) return
    const { Fight, Job } = units.data
    if ('recoge' in duty) {
      const spare = members.filter((id) => units.data.Unit.type[id] === VILLAGER && !Job.task[id])
      const node = spare.length ? this.nodeNear(RESOURCES.indexOf(duty.recoge), middleOf(units, spare)) : -1
      if (node >= 0) this.world.order({ kind: 'gather', player, units: spare, node })
      return
    }
    const march = (ids: number[], { x, y }: Point) => {
      if (ids.length) this.world.order({ kind: 'va' in duty ? 'move' : 'assault', player, units: ids, x, y })
    }
    const stops = 'va' in duty ? [duty.va] : 'ronda' in duty ? duty.ronda : [...(duty.por ?? []), duty.ataca]
    const free = members.filter((id) => !Fight.foe[id])
    if (group.leg === 0) {
      group.leg = 1
      return march(free, this.at(stops[0]!))
    }
    // A los de quien juega se les manda una vez: después ya son cosa suya.
    if (player === HUMAN) return
    const stop = this.at(stops['ronda' in duty ? (group.leg - 1) % stops.length : Math.min(group.leg, stops.length) - 1]!)
    const middle = middleOf(units, members)
    const idle = free.filter((id) => !units.isMoving(id))
    const isThere = gap(middle.x, middle.y, stop.x, stop.y) < ARRIVED || idle.length * 2 > members.length
    if (!isThere) return march(idle, stop)
    if ('ronda' in duty || group.leg < stops.length) {
      march(free, this.at(stops[group.leg % stops.length]!))
      group.leg++
    } else if ('ataca' in duty && idle.length) {
      const prey = this.preyNear(player, middleOf(units, idle))
      if (prey) march(idle, prey)
    }
  }

  /** Lo que atacará quien ya ha llegado: alguien que esté cerca o, si no, el edificio más próximo. */
  private preyNear(player: number, from: Point): Point | null {
    const { units, economy } = this.world
    const { Unit, Position } = units.data
    const foes = nearestTo(units, units.all.filter((id) => Unit.player[id] !== player && Unit.player[id] === HUMAN), from, 1)
    const place = foes.length ? { x: Position.x[foes[0]!]!, y: Position.y[foes[0]!]! } : null
    if (place && gap(place.x, place.y, from.x, from.y) < NEARBY) return place
    let best: Building | null = null
    for (const building of economy.buildings.all) {
      if (building.player !== HUMAN || isWalkable(building.type)) continue
      if (!best || distanceTo(building, from.x, from.y) < distanceTo(best, from.x, from.y)) best = building
    }
    return best ? centerOf(best) : place
  }

  private nodeNear(kind: number, from: Point): number {
    const { nodes } = this.world.economy
    let best = -1
    let least = Infinity
    for (let node = 0; node < nodes.count; node++) {
      if (nodes.kind[node] !== kind || !nodes.has(node)) continue
      const far = gap(nodes.x[node]!, nodes.y[node]!, from.x, from.y)
      if (far >= least) continue
      best = node
      least = far
    }
    return best
  }

  // --- Guardar ---

  save() {
    const { goals, log, outcome, past, groups, signals, lost, made, led } = this
    return structuredClone({ goals: [...goals], log, outcome, past: [...past], groups: [...groups], signals: [...signals], lost, made, led: [...led] })
  }

  /** Continúa el guion de una partida guardada. Lo que haya cambiado de nombre desde entonces se olvida. */
  load(saved: ReturnType<Script['save']>, tick: number): void {
    const { goals, log, outcome, past, groups, signals, lost, made, led } = structuredClone(saved)
    Object.assign(this, { log, outcome, lost, made, tick })
    for (const [id, goal] of goals) if (this.goals.has(id)) this.goals.set(id, goal)
    for (const [id, when] of past) this.past.set(id, when)
    for (const [name, group] of groups) this.groups.set(name, group)
    for (const signal of signals) this.signals.add(signal)
    this.led = new Set(led)
  }
}
