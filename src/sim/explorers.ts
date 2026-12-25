import { PLAIN } from './civs.ts'
import { alertOf } from './combat/weapons.ts'
import { BUILDINGS } from './economy/rules.ts'
import type { Player } from './economy/treasury.ts'
import type { Report } from './events.ts'
import type { Ground } from './ground.ts'
import type { GameMap } from './map/types.ts'
import { segmentDistance } from './maths.ts'
import type { Movement } from './movement.ts'
import type { Wishes } from './paths/finder.ts'
import type { Routes } from './paths/routes.ts'
import { SPANS, type Sight } from './sight.ts'
import { TICKS } from './ticks.ts'
import { ARMED, CIVIL, UNIT_STATS, type Units, type UnitStats } from './units.ts'

/** Pasos entre dos vistazos a lo que tiene alrededor, y los que espera si no puede ir a ningún sitio. */
const LOOK = TICKS / 2
const WAIT = 3 * TICKS

/** Casillas entre dos sitios a los que podría ir, y a cuántas de uno basta con llegar. */
const SPREAD = 6
const NEAR = 2
/** De un sitio solo cuenta lo que verá seguro, aunque se quede a `NEAR` casillas de él: si no, podría esperar para siempre a ver algo que desde ahí no alcanza. */
const SHORT = 3
/** Con lo que falta por ver ahí por debajo de esta parte ya busca otro sitio, y por menos casillas que estas no se mueve. */
const ENOUGH = 0.35
const CRUMBS = 16
/** Lo que le echa para atrás de un sitio, en casillas: ir, que esté lejos de casa (por casilla), que le quede a la espalda y que haya peligro cerca. */
const EFFORT = 10
const HOMESICK = 0.5
const BEHIND = 4
const WARY = 25

/** Lado de las zonas en las que apunta cuándo miró por última vez. */
const ZONE = 8
/** Una zona interesa más cuantas más veces hayan pasado estos pasos sin mirarla, hasta un tope. */
const AGE = 30 * TICKS
const OLDEST = 20

/** Lo que se aparta de las tropas, además de la distancia a la que se lanzarían a por él, y del alcance de los edificios que disparan. */
const WIDE = 2.5
const CLEAR = 2
/** Lo que se aparta de donde le han pegado. */
const SORE = 9
/** Pasos que se acuerda de unas tropas que ya no ve, y de donde le han pegado. */
const RECALL = 30 * TICKS
const GRUDGE = 75 * TICKS
/** Lo que se tiene que meter en un mal sitio para que cambie de camino: así no duda con cada paso que dan los demás. */
const SLACK = 1
/** A esta distancia de una esquina ya va hacia la siguiente. */
const ROUND = 1.2

/** Qué hace: ver cosas nuevas, repasar lo que hace más que no mira, alejarse de un peligro o esperar a que pase. */
export type Mood = 'explora' | 'repasa' | 'huye' | 'espera'

interface Point {
  x: number
  y: number
}

/** Un sitio al que no conviene acercarse a menos de `reach`. */
interface Danger extends Point {
  reach: number
}
/** Uno que se olvida al llegar a un paso. */
interface Scare extends Danger {
  until: number
}

/** Lo que recuerda cada bando, aunque cambie de explorador. */
interface Memory {
  /** Paso en el que se vio por última vez cada zona, por su casilla del medio. */
  watched: number[]
  /** Tropas de otros, por su número, donde se las vio la última vez. */
  troops: Map<number, Scare>
  /** Donde le han pegado. */
  wounds: Scare[]
  /** ¿Se ha dicho ya que no queda nada nuevo? */
  told: boolean
}

/** El paseo de una que explora. */
interface Trip {
  /** Casilla a la que va, o -1, y lo que esperaba ver desde ella. */
  goal: number
  worth: number
  /** Paso en el que se quedó sin nada nuevo que ver, o 0 si lo hay. Desde entonces repasa, o espera si tampoco tiene adónde ir. */
  spent: number
  /** ¿Está donde le pueden hacer daño? */
  scared: boolean
  /** Casillas en las que gira, y cuál es la siguiente. */
  corners: readonly number[]
  next: number
  /** Lo que ha preguntado y aún no le han contestado, o 0. */
  route: number
  /** Paso desde el que puede volver a preguntar. */
  rest: number
  /** La vida que tenía en el paso anterior: si baja, le están pegando. */
  life: number
}

/** Lo que hace falta para mirar la partida y andar por ella. */
interface World {
  map: GameMap
  units: Units
  players: readonly Player[]
  sight: Sight
  ground: Ground
  movement: Movement
  routes: Routes
  report: Report
}

/**
 * Quienes exploran por su cuenta. Van a donde más terreno nuevo se vea por lo que cuesta
 * llegar y, cuando no queda, repasan lo que hace más tiempo que no miran. Rodean lo que les
 * haría daño. Solo cuentan con lo que ha visto su bando: lo que esconde la niebla lo
 * descubren al llegar, como cualquiera.
 */
export class Explorers {
  private readonly world: World
  private readonly memories: Memory[]
  private readonly trips = new Map<number, Trip>()
  /** Zonas por lado. */
  private readonly perSide: number

  constructor(world: World) {
    this.world = world
    this.perSide = Math.ceil(world.map.size / ZONE)
    this.memories = world.players.map(() => ({ watched: Array.from({ length: this.perSide * this.perSide }, () => 0), troops: new Map(), wounds: [], told: false }))
  }

  /** `ids` son las que tienen orden de explorar. */
  step(tick: number, ids: readonly number[]): void {
    for (const id of this.trips.keys()) if (!ids.includes(id)) this.forget(id)
    for (const id of ids) this.lead(id, tick)
  }

  /** Ya no explora. */
  forget(id: number): void {
    const trip = this.trips.get(id)
    if (trip?.route) this.world.routes.leave(trip.route)
    this.trips.delete(id)
  }

  /** Qué hace una que explora por su cuenta, o `null` si no lo hace. */
  moodOf(id: number): Mood | null {
    const trip = this.trips.get(id)
    if (!trip) return null
    if (trip.scared) return 'huye'
    return trip.spent === 0 ? 'explora' : trip.goal < 0 ? 'espera' : 'repasa'
  }

  /** ¿Ha visto ya todo lo que puede ver sin arriesgarse? Si lo que falta está detrás de unas tropas, antes les da tiempo a irse. */
  isDone(id: number, tick: number): boolean {
    const spent = this.trips.get(id)?.spent
    if (!spent) return false
    const { troops, wounds } = this.memories[this.world.units.data.Unit.player[id]!]!
    return troops.size + wounds.length === 0 || tick - spent > GRUDGE
  }

  /** Por dónde piensa ir una que explora, desde donde está. */
  wayOf(id: number): Point[] {
    const trip = this.trips.get(id)
    return trip ? trip.corners.slice(trip.next).map((cell) => this.middleOf(cell)) : []
  }

  // --- Cada paso ---

  private lead(id: number, tick: number): void {
    const { units, report } = this.world
    const { Unit, Position, Health } = units.data
    const player = Unit.player[id]!
    const at = { x: Position.x[id]!, y: Position.y[id]! }
    const life = Health.now[id]!
    let trip = this.trips.get(id)
    const isNew = !trip
    if (!trip) this.trips.set(id, (trip = { goal: -1, worth: 0, spent: 0, scared: false, corners: [], next: 0, route: 0, rest: 0, life }))
    if (trip.route) this.receive(id, trip, tick)
    const hurt = life < trip.life
    trip.life = life
    if (hurt) this.resent(player, at, tick)
    if (isNew || hurt || (tick + id) % LOOK === 0) {
      this.look(player, tick)
      const dangers = this.dangersOf(player)
      trip.scared = dangers.some((danger) => gapBetween(danger, at) < danger.reach - SLACK)
      const isBad = trip.scared || crosses([at, ...this.wayOf(id)], dangers)
      // Ante un peligro no hay nada que esperar.
      if (isBad || (tick >= trip.rest && this.hasFinished(id, trip, player, tick))) this.ask(id, trip, at, dangers, tick)
      const memory = this.memories[player]!
      if (!memory.told && this.isDone(id, tick)) {
        memory.told = true
        report({ kind: 'explored', player })
      }
    }
    this.walk(id, trip, at)
  }

  /** ¿Toca buscar otro sitio? Sin llegar a él, si ya ha visto casi todo lo que esperaba. */
  private hasFinished(id: number, { goal, worth, spent }: Trip, player: number, tick: number): boolean {
    return goal < 0 || !this.world.units.isMoving(id) || this.countAround(this.missing(player, spent === 0, tick), goal, this.viewOf(id)) < worth * ENOUGH
  }

  /** De una esquina a la siguiente, sin frenar. */
  private walk(id: number, trip: Trip, at: Point): void {
    const { corners } = trip
    if (corners.length === 0) return
    const near = gapBetween(at, this.middleOf(corners[trip.next]!)) < ROUND
    if (near && trip.next + 1 < corners.length) trip.next++
    else if (near || this.world.units.isMoving(id)) return
    this.goTo(id, corners[trip.next]!)
  }

  private goTo(id: number, cell: number): void {
    const { x, y } = this.middleOf(cell)
    this.world.movement.follow(id, x, y, this.statsOf(id).velocidad)
  }

  // --- Preguntar por dónde ir ---

  private ask(id: number, trip: Trip, at: Point, dangers: readonly Danger[], tick: number): void {
    const { units, ground, routes } = this.world
    const { Unit } = units.data
    const from = ground.nearest(at.x, at.y, ground.regionAt(at.x, at.y))
    if (trip.route || from < 0) return
    // Primero lo que nunca se ha visto; después, lo demás.
    const wishes = [true, false].map((fresh) => this.wishesOf(id, at, this.missing(Unit.player[id]!, fresh, tick), dangers))
    trip.route = routes.ask({ kind: 'survey', from, radius: Unit.radius[id]!, wishes, near: NEAR, avoid: dangers.flatMap(({ x, y, reach }) => [x, y, reach]) }, tick)
    routes.follow(trip.route)
    trip.rest = tick + LOOK
  }

  /** Recoge la respuesta, si ya ha llegado, y cambia de camino. */
  private receive(id: number, trip: Trip, tick: number): void {
    const { routes, movement } = this.world
    const answer = routes.answer(trip.route)
    if (answer?.kind !== 'survey') return
    routes.leave(trip.route)
    const { place, list, worth, corners } = answer
    Object.assign(trip, { goal: place, worth, spent: list === 0 ? 0 : trip.spent || tick, corners: [...corners], next: 0, route: 0 })
    if (place < 0) trip.rest = tick + WAIT
    if (corners.length > 0) this.goTo(id, corners[0]!)
    else movement.halt(id)
  }

  /** Los sitios a los que podría ir para ver algo de lo que falta, lo que vería y lo que le echa para atrás de cada uno. */
  private wishesOf(id: number, at: Point, missing: Uint16Array, dangers: readonly Danger[]): Wishes {
    const { map, units } = this.world
    const { size } = map
    const { Unit, Heading } = units.data
    const home = map.bases.find(({ jugador }) => jugador === Unit.player[id])
    const view = this.viewOf(id)
    const places: number[] = []
    const worth: number[] = []
    const extra: number[] = []
    for (let y = SPREAD >> 1; y < size; y += SPREAD) {
      for (let x = SPREAD >> 1; x < size; x += SPREAD) {
        const cell = y * size + x
        const count = this.countAround(missing, cell, view)
        if (count < CRUMBS) continue
        const place = this.middleOf(cell)
        const far = gapBetween(place, at)
        const back = far > 0 ? 1 - ((place.x - at.x) * Heading.x[id]! + (place.y - at.y) * Heading.y[id]!) / far : 0
        const isRisky = dangers.some((danger) => gapBetween(place, danger) < danger.reach + ZONE)
        places.push(cell)
        worth.push(count)
        extra.push(Math.round((EFFORT + back * BEHIND + (home ? gapBetween(place, home) * HOMESICK : 0) + (isRisky ? WARY : 0)) * 10))
      }
    }
    return { places, worth, extra }
  }

  /**
   * Lo que interesa ver de cada casilla, sumado a lo largo de su fila: así, contar lo que hay
   * en un círculo cuesta poco. De lo que nunca se ha visto, uno por casilla. Del resto, lo de
   * toda una zona en su casilla del medio, y más cuanto más hace que no se mira.
   */
  private missing(player: number, fresh: boolean, tick: number): Uint16Array {
    const { size } = this.world.map
    const ever = this.world.sight.ever[player]!
    const sums = new Uint16Array(size * (size + 1))
    if (!fresh) for (const [zone, last] of this.memories[player]!.watched.entries()) {
      const cell = this.centerOf(zone)
      sums[cell + Math.floor(cell / size) + 1] = Math.min(OLDEST, Math.floor((tick - last) / AGE)) * ZONE * ZONE
    }
    for (let y = 0; y < size; y++) {
      const row = y * (size + 1)
      for (let x = 0; x < size; x++) sums[row + x + 1]! += sums[row + x]! + (fresh ? 1 - ever[y * size + x]! : 0)
    }
    return sums
  }

  /** Suma lo que interesa de lo que se vería desde una casilla. */
  private countAround(missing: Uint16Array, cell: number, view: number): number {
    const { size } = this.world.map
    const x = cell % size
    const y = (cell - x) / size
    let count = 0
    for (let ty = Math.max(0, y - view); ty <= Math.min(size - 1, y + view); ty++) {
      const half = SPANS[view]![Math.abs(ty - y)]!
      const row = ty * (size + 1)
      count += missing[row + Math.min(size, x + half + 1)]! - missing[row + Math.max(0, x - half)]!
    }
    return count
  }

  // --- Peligros ---

  /** Se acuerda de dónde le han pegado. */
  private resent(player: number, at: Point, tick: number): void {
    const { wounds } = this.memories[player]!
    const known = wounds.find((wound) => gapBetween(wound, at) < SORE / 2)
    if (known) known.until = tick + GRUDGE
    else wounds.push({ ...at, reach: SORE, until: tick + GRUDGE })
  }

  /** Pone al día lo que recuerda un bando con lo que ve ahora. */
  private look(player: number, tick: number): void {
    const { units, sight } = this.world
    const { Unit, Position } = units.data
    const memory = this.memories[player]!
    const { troops, watched } = memory
    for (const id of units.all) {
      const type = Unit.type[id]!
      const x = Position.x[id]!
      const y = Position.y[id]!
      if (Unit.player[id] !== player && ARMED[type] && !CIVIL[type] && sight.seesAt(player, x, y)) troops.set(id, { x, y, reach: alertOf(this.statsOf(id).arma) + WIDE, until: tick + RECALL })
    }
    // A las que ya no ve las olvida con el tiempo, o al comprobar que se han ido de donde estaban.
    for (const [id, { x, y, until }] of troops) if (until <= tick || (until < tick + RECALL && sight.seesAt(player, x, y))) troops.delete(id)
    memory.wounds = memory.wounds.filter(({ until }) => until > tick)
    for (const zone of watched.keys()) if (sight.sees(player, this.centerOf(zone))) watched[zone] = tick
  }

  /** Todo aquello a lo que no conviene acercarse, hasta donde sabe un bando. */
  private dangersOf(player: number): Danger[] {
    const { troops, wounds } = this.memories[player]!
    const forts = [...this.world.sight.known[player]!.values()].flatMap(({ type, done, x, y, side }) => {
      const { arma } = BUILDINGS[type]
      return arma && done ? [{ x: x + side / 2, y: y + side / 2, reach: arma.alcance + side / 2 + CLEAR }] : []
    })
    return [...forts, ...troops.values(), ...wounds]
  }

  // --- Ayudas ---

  private statsOf(id: number): UnitStats {
    const { type, player } = this.world.units.data.Unit
    return (this.world.players[player[id]!]?.traits ?? PLAIN).units[type[id]!]!
  }

  private viewOf(id: number): number {
    return UNIT_STATS[this.world.units.data.Unit.type[id]!]!.vista - SHORT
  }

  /** La casilla del medio de una zona. */
  private centerOf(zone: number): number {
    const { size } = this.world.map
    const along = (k: number) => Math.min(size - 1, k * ZONE + ZONE / 2)
    return along(Math.floor(zone / this.perSide)) * size + along(zone % this.perSide)
  }

  private middleOf(cell: number): Point {
    const { size } = this.world.map
    return { x: (cell % size) + 0.5, y: Math.floor(cell / size) + 0.5 }
  }

  // --- Guardar ---

  save() {
    return structuredClone({ memories: this.memories, trips: this.trips })
  }

  /** Solo vale recién creada. */
  load(saved: ReturnType<Explorers['save']>): void {
    const { memories, trips } = structuredClone(saved)
    for (const [player, memory] of memories.entries()) Object.assign(this.memories[player]!, memory)
    for (const [id, trip] of trips) this.trips.set(id, trip)
  }

  /** Números que resumen adónde van, para comparar dos partidas. */
  *summary(): Iterable<number> {
    for (const [id, { goal, next, route }] of this.trips) yield* [id, goal, next, route]
  }
}

const gapBetween = (a: Point, b: Point) => Math.sqrt((a.x - b.x) * (a.x - b.x) + (a.y - b.y) * (a.y - b.y))

/** ¿Pasa un camino por algún sitio malo? */
const crosses = (way: readonly Point[], dangers: readonly Danger[]): boolean =>
  way.some((to, k) => k > 0 && dangers.some(({ x, y, reach }) => segmentDistance(x, y, way[k - 1]!.x, way[k - 1]!.y, to.x, to.y) < reach - SLACK))
