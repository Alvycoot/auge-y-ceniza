import type { Report } from '../events.ts'
import { fits } from '../formation.ts'
import type { Ground } from '../ground.ts'
import { RESOURCES } from '../map/types.ts'
import type { Movement } from '../movement.ts'
import { STEP_X, STEP_Y } from '../paths/finder.ts'
import { Task, UNIT_STATS, type Units } from '../units.ts'
import { centerOf, distanceTo, isDamaged, type Building, type Buildings } from './buildings.ts'
import type { Nodes } from './nodes.ts'
import { accepts, BUILDINGS, FOOD, GRAIN, healthAt, isWalkable, LOAD, mendOf, PATCH_COST, patchOf, VILLAGER } from './rules.ts'
import { Sides } from './sides.ts'
import { canPay, pay, type Player } from './treasury.ts'

/** A qué distancia del centro de un árbol o una mina se pone a trabajar: de lado y en diagonal. */
const REACH_SIDE = 0.8
const REACH_CORNER = 0.7
/** Hueco entre dos que trabajan juntos. */
const ELBOW = 0.52
/** Si lo apartan más que esto de su puesto, vuelve antes de seguir. */
const PUSHED = 0.55
/** Distancia a la pared de un edificio desde la que ya se puede dejar la carga. */
const DOORSTEP = 0.78
/** Casillas en las que busca otro árbol, otra mina u otra obra al acabar. */
const SEARCH = 14
/** Lo que cuenta la distancia al almacén al elegir el siguiente árbol. */
const HOMEWARD = 0.35
/** Veces que intenta llegar a un sitio antes de quedarse parado. */
const TRIES = 6
/** Puntos del cultivo por los que se va moviendo, y unidades que saca en cada uno. */
const PLOTS = [[0.8, 0.8], [2.2, 0.8], [2.2, 2.2], [0.8, 2.2]] as const
const PER_PLOT = 3

interface Spot {
  node: number
  cell: number
  x: number
  y: number
}

/** Los aldeanos: qué hace cada uno y qué hará cuando acabe. */
export class Workers {
  private readonly units: Units
  private readonly movement: Movement
  private readonly ground: Ground
  private readonly nodes: Nodes
  private readonly buildings: Buildings
  private readonly players: readonly Player[]
  /** El primer aldeano ha llegado a una obra. */
  private readonly onStart: (site: Building) => void
  private readonly onBuilt: (building: Building) => void
  /** ¿Le espera otra orden para cuando acabe la suya? */
  private readonly hasNext: (id: number) => boolean
  private readonly report: Report
  /** Aldeano que tiene reservada cada casilla, más uno. */
  private readonly spots: Int32Array
  private tick = 0

  constructor(
    { units, movement, ground, nodes, buildings, players }: { units: Units; movement: Movement; ground: Ground; nodes: Nodes; buildings: Buildings; players: readonly Player[] },
    { onStart, onBuilt, hasNext, report }: { onStart(site: Building): void; onBuilt(building: Building): void; hasNext(id: number): boolean; report: Report },
  ) {
    this.units = units
    this.movement = movement
    this.ground = ground
    this.nodes = nodes
    this.buildings = buildings
    this.players = players
    this.onStart = onStart
    this.onBuilt = onBuilt
    this.hasNext = hasNext
    this.report = report
    this.spots = new Int32Array(ground.size * ground.size)
  }

  /** Al cargar una partida: los puestos reservados salen de lo que está haciendo cada uno. */
  load(tick: number): void {
    this.tick = tick
    const { cell } = this.units.data.Job
    for (const id of this.units.all) if (cell[id]! >= 0) this.spots[cell[id]!] = id + 1
  }

  // --- Órdenes ---

  /** Manda a recoger un recurso. Quien no cabe junto a él se va al más cercano de la misma clase. Devuelve los que se quedan sin sitio. */
  gather(ids: readonly number[], node: number): number[] {
    const { nodes } = this
    const x = nodes.x[node]! + 0.5
    const y = nodes.y[node]! + 0.5
    for (const id of ids) this.dismiss(id)
    const sides = new Sides(this.ground, x, y)
    return this.byDistance(ids, x, y).filter((id) => !this.goGather(id, nodes.kind[node]!, node, x, y, sides))
  }

  /** Manda a levantar una obra o a reparar un edificio. Al acabar volverán a lo que estuvieran haciendo. */
  build(ids: readonly number[], site: Building): number[] {
    const { x, y } = centerOf(site)
    for (const id of ids) {
      const before = this.doing(id)
      this.dismiss(id)
      this.units.data.Job.after[id] = before
    }
    return this.byDistance(ids, x, y).filter((id) => !this.goBuild(id, site))
  }

  /** Manda a trabajar un cultivo. En cada uno cabe uno solo: los demás se reparten por los que haya cerca. */
  farm(ids: readonly number[], field: Building): number[] {
    const { x, y } = centerOf(field)
    return this.byDistance(ids, x, y).filter((id) => {
      if (field.farmer === id) return false
      this.dismiss(id)
      return !this.goFarm(id, field) && !this.farmNearby(id, x, y)
    })
  }

  /** Manda a dejar la carga. Quien tenía trabajo sigue con él después. */
  deliver(ids: readonly number[], building: Building): number[] {
    const { Job } = this.units.data
    return ids.filter((id) => {
      if (!Job.load[id] || !accepts(building.type, Job.kind[id]!)) return true
      if (Job.task[id] === Task.Build) this.dismiss(id)
      if (!Job.task[id]) Job.task[id] = Task.Deliver
      Job.worked[id] = 1
      return !this.goHome(id, building)
    })
  }

  /** Deja el trabajo. Lo que lleve encima lo conserva. */
  dismiss(id: number): void {
    const { Job } = this.units.data
    if (Job.task[id] === Task.Farm) {
      const field = this.buildings.get(Job.target[id]!)
      if (field?.farmer === id) field.farmer = -1
    }
    this.release(id)
    Job.task[id] = Task.None
    Job.busy[id] = Job.home[id] = Job.work[id] = Job.tries[id] = Job.after[id] = Job.worked[id] = 0
  }

  /** Se ha cerrado una parte del suelo: quien tenía ahí su puesto busca otro. */
  closed(cells: readonly number[]): void {
    for (const cell of cells) {
      const id = this.spots[cell]! - 1
      if (id >= 0) this.relocate(id)
    }
  }

  // --- Cada paso ---

  step(tick: number): void {
    this.tick = tick
    const { Job } = this.units.data
    for (const id of this.units.all) if (Job.task[id]) this.tend(id)
  }

  private tend(id: number): void {
    const { Job } = this.units.data
    if (Job.home[id]) return this.carry(id)
    if (Job.task[id] === Task.Deliver) return this.rest(id)
    if (!this.targetStands(id)) return this.next(id)
    if (Job.busy[id]) {
      if (this.away(id) < PUSHED) return this.work(id)
      Job.busy[id] = 0
      return this.goToPost(id)
    }
    if (this.units.isMoving(id)) return
    if (this.away(id) < PUSHED) {
      Job.busy[id] = Job.worked[id] = 1
      Job.tries[id] = 0
    } else this.retry(id)
  }

  /** ¿Sigue ahí lo que venía a hacer? */
  private targetStands(id: number): boolean {
    const { Job } = this.units.data
    const target = Job.target[id]!
    if (Job.task[id] === Task.Gather) return this.nodes.has(target)
    const building = this.buildings.get(target)
    return building !== undefined && (Job.task[id] === Task.Build ? !building.done || isDamaged(building) : building.farmer === id)
  }

  private work(id: number): void {
    const { Job, Unit } = this.units.data
    const task = Job.task[id]
    const target = Job.target[id]!
    if (task === Task.Build) return this.raise(id, this.buildings.get(target)!)
    const kind = task === Task.Farm ? FOOD : this.nodes.kind[target]!
    const { traits } = this.players[Unit.player[id]!]!
    Job.work[id]! += task === Task.Farm ? traits.farm : traits.gather[kind]!
    if (Job.work[id]! < GRAIN) return
    Job.work[id]! -= GRAIN
    // Al sacar algo distinto se tira lo que llevara.
    if (Job.kind[id] !== kind) Job.load[id] = 0
    Job.kind[id] = kind
    Job.load[id]!++
    if (task === Task.Gather && this.nodes.take(target)) this.ground.change([this.nodes.cellOf(target)], 0)
    if (Job.load[id]! >= LOAD) {
      if (!this.goHome(id)) this.rest(id)
    } else if (task === Task.Farm && Job.load[id]! % PER_PLOT === 0) this.changePlot(id)
  }

  /** Pone trabajo en una obra o repone la vida de un edificio dañado. */
  private raise(id: number, site: Building): void {
    const { type } = site
    const mine = this.players[site.player]!
    const { first, next } = mine.traits.builder
    const effort = site.tended === this.tick ? next : first
    if (site.done) {
      if (site.patch === 0) {
        if (!canPay(mine, PATCH_COST[type])) {
          // Sin con qué pagar lo deja, y vuelve a lo que hacía.
          this.report({ kind: 'broke', player: site.player })
          return this.next(id)
        }
        pay(mine, PATCH_COST[type])
        site.patch = patchOf(type)
      }
      const more = Math.min(site.patch, site.strength - site.health, mendOf(type, effort))
      site.patch -= more
      site.health += more
      site.tended = this.tick
      return
    }
    if (!site.solid) this.onStart(site)
    const before = healthAt(type, site.work)
    site.work = Math.min(site.effort, site.work + effort)
    // Lo que se levanta suma vida; los golpes que ya llevara siguen ahí.
    site.health += healthAt(type, site.work) - before
    site.tended = this.tick
    if (site.work === site.effort) this.onBuilt(site)
  }

  /** De camino al almacén. Deja la carga en cuanto está al lado, sin pararse. */
  private carry(id: number): void {
    const { Job, Position, Unit } = this.units.data
    const home = this.buildings.get(Job.home[id]!)
    if (!home?.done) return this.goHome(id) ? undefined : this.rest(id)
    if (distanceTo(home, Position.x[id]!, Position.y[id]!) > DOORSTEP) {
      if (!this.units.isMoving(id)) this.retry(id)
      return
    }
    const mine = this.players[Unit.player[id]!]!
    mine.stock[Job.kind[id]!]! += Job.load[id]!
    mine.tally.gathered += Job.load[id]!
    Job.load[id] = Job.home[id] = Job.tries[id] = 0
    // Con otra orden detrás, recoger dura un viaje: el que se hace desde que se manda.
    if (Job.worked[id] && this.hasNext(id)) this.pause(id, this.doing(id))
    else if (Job.task[id] === Task.Deliver) this.rest(id)
    else if (this.targetStands(id)) this.goToPost(id)
    else this.next(id)
  }

  /** Se ha acabado el árbol, la obra o el cultivo: busca qué hacer ahora. */
  private next(id: number): void {
    const { Job, Unit } = this.units.data
    const target = Job.target[id]!
    const task = Job.task[id]!
    const after = Job.after[id]!
    this.dismiss(id)
    if (task === Task.Gather) {
      const { x, y, kind } = this.nodes
      if (this.goGather(id, kind[target]!, -1, x[target]! + 0.5, y[target]! + 0.5)) return
      // No queda nada cerca: al menos lleva a casa lo que tenga.
      if (Job.load[id]) {
        Job.task[id] = Task.Deliver
        if (this.goHome(id)) return
      }
      return this.rest(id)
    }
    const building = this.buildings.get(target)
    const { x, y } = building ? centerOf(building) : { x: this.units.data.Position.x[id]!, y: this.units.data.Position.y[id]! }
    if (task === Task.Build) {
      if (this.hasNext(id)) return this.pause(id, after)
      const player = Unit.player[id]!
      const site = this.closest(x, y, (other) => other.player === player && !other.done)
      if (site && this.goBuild(id, site)) {
        Job.after[id] = after
        return
      }
      if (building?.done && this.startUsing(id, building)) return
    }
    if (task === Task.Farm && this.farmNearby(id, x, y)) return
    if (!this.goBack(id, after, x, y)) this.rest(id)
  }

  /** Vuelve a lo que hacía antes de ponerse a construir. ¿Había algo, y se puede? */
  private goBack(id: number, after: number, x: number, y: number): boolean {
    if (after < 0) return this.farmNearby(id, x, y, -after)
    const node = after - 1
    return node >= 0 && this.goGather(id, this.nodes.kind[node]!, node, this.nodes.x[node]! + 0.5, this.nodes.y[node]! + 0.5)
  }

  /** Se ha quedado parado sin orden ninguna. */
  resume(id: number): void {
    const { Job, Position } = this.units.data
    const after = Job.after[id]!
    if (Job.task[id] || !after) return
    this.dismiss(id)
    this.goBack(id, after, Position.x[id]!, Position.y[id]!)
  }

  /** Se para a esperar la orden siguiente. No olvida a qué volverá cuando acabe de construir. */
  private pause(id: number, after: number): void {
    this.rest(id)
    this.units.data.Job.after[id] = after
  }

  /** Al acabar un almacén se empieza a llenarlo, y al acabar un cultivo, a trabajarlo. */
  private startUsing(id: number, building: Building): boolean {
    const { x, y } = centerOf(building)
    if (isWalkable(building.type)) return this.farmNearby(id, x, y, building.id)
    if (BUILDINGS[building.type].entrena) return false
    let best = -1
    let nearest = SEARCH * 0.6
    const isNear = this.nearFor(id, new Sides(this.ground, x, y))
    for (const kind of RESOURCES.keys()) {
      if (!accepts(building.type, kind)) continue
      const spot = this.findSpot(id, kind, x, y, isNear)
      if (!spot) continue
      const dx = this.nodes.x[spot.node]! + 0.5 - x
      const dy = this.nodes.y[spot.node]! + 0.5 - y
      const far = Math.sqrt(dx * dx + dy * dy)
      if (far >= nearest) continue
      nearest = far
      best = spot.node
    }
    return best >= 0 && this.goGather(id, this.nodes.kind[best]!, best, x, y)
  }

  private rest(id: number): void {
    this.dismiss(id)
    this.movement.halt(id)
  }

  /** No ha podido llegar: prueba otra vez y, si no hay manera, lo deja. */
  private retry(id: number): void {
    const { Job } = this.units.data
    const tries = ++Job.tries[id]!
    if (tries > TRIES) return this.rest(id)
    if (Job.home[id]) {
      if (!this.goHome(id)) this.rest(id)
    } else if (tries % 2 === 0) {
      this.relocate(id)
      Job.tries[id] = tries
    } else this.goToPost(id)
  }

  /** Busca otro puesto para el mismo trabajo. */
  private relocate(id: number): void {
    const { Job } = this.units.data
    const was = Job.task[id]!
    const at = Job.target[id]!
    const later = Job.after[id]!
    const worked = Job.worked[id]!
    const door = Job.home[id]!
    if (was === Task.Farm) return this.goToPost(id)
    this.dismiss(id)
    const site = this.buildings.get(at)
    const found = was === Task.Build ? site !== undefined && this.goBuild(id, site) : this.goGather(id, this.nodes.kind[at]!, at, this.nodes.x[at]! + 0.5, this.nodes.y[at]! + 0.5)
    if (!found) return this.rest(id)
    Job.after[id] = later
    Job.worked[id] = worked
    const building = door ? this.buildings.get(door) : undefined
    if (building?.done) this.goHome(id, building)
  }

  // --- Buscar puesto ---

  private goGather(id: number, kind: number, node: number, x: number, y: number, sides = new Sides(this.ground, x, y)): boolean {
    const isNear = this.nearFor(id, sides)
    const spot = (node >= 0 && this.nodes.has(node) ? this.spotAt(id, node, isNear) : null) ?? this.findSpot(id, kind, x, y, isNear)
    if (!spot) return false
    this.take(id, Task.Gather, spot.node, spot)
    // Ya va cargado de lo mismo: primero lo deja.
    if (this.units.data.Job.load[id]! >= LOAD && this.units.data.Job.kind[id] === kind && this.goHome(id)) return true
    this.goToPost(id)
    return true
  }

  /** Dice de una casilla si un aldeano llega a ella sin dar un rodeo enorme. */
  private nearFor(id: number, sides: Sides): (cell: number) => boolean {
    const { ground } = this
    const { Position } = this.units.data
    const region = ground.regionAt(Position.x[id]!, Position.y[id]!)
    const side = sides.from(Position.x[id]!, Position.y[id]!)
    return (cell) => ground.regionOf(cell) === region && sides.has(cell, side)
  }

  private goBuild(id: number, site: Building): boolean {
    const { Position } = this.units.data
    const region = this.ground.regionAt(Position.x[id]!, Position.y[id]!)
    const ring = this.buildings.ring(site)
    const cell = this.nearestCell(id, isWalkable(site.type) ? [...ring, ...this.buildings.cells(site)] : ring, region)
    if (cell < 0) return false
    const { size } = this.ground
    this.take(id, Task.Build, site.id, { cell, x: (cell % size) + 0.5, y: Math.floor(cell / size) + 0.5 })
    this.goToPost(id)
    return true
  }

  private goFarm(id: number, field: Building): boolean {
    const { Position, Unit } = this.units.data
    if (field.farmer >= 0 || !field.done || field.player !== Unit.player[id]) return false
    const region = this.ground.regionAt(Position.x[id]!, Position.y[id]!)
    if (this.ground.regionOf(this.ground.cellAt(field.x + 1, field.y + 1)) !== region) return false
    field.farmer = id
    this.take(id, Task.Farm, field.id, { cell: -1, x: field.x + PLOTS[0][0], y: field.y + PLOTS[0][1] })
    this.goToPost(id)
    return true
  }

  /** El cultivo libre más cercano, empezando por uno en concreto. */
  private farmNearby(id: number, x: number, y: number, first = 0): boolean {
    const wanted = this.buildings.get(first)
    if (wanted && this.goFarm(id, wanted)) return true
    const player = this.units.data.Unit.player[id]!
    const field = this.closest(x, y, (other) => other.player === player && other.done && isWalkable(other.type) && other.farmer < 0)
    return field !== undefined && this.goFarm(id, field)
  }

  /** Va a dejar la carga al almacén más cercano, o al que se le diga. */
  private goHome(id: number, wanted?: Building): boolean {
    const { Job, Position, Unit } = this.units.data
    const x = Position.x[id]!
    const y = Position.y[id]!
    const home = wanted ?? this.homeFor(Unit.player[id]!, Job.kind[id]!, x, y)
    const region = this.ground.regionAt(x, y)
    const cell = home ? this.nearestCell(id, this.buildings.ring(home), region, false) : -1
    Job.busy[id] = 0
    Job.home[id] = 0
    if (!home || cell < 0) return false
    Job.home[id] = home.id
    const { size } = this.ground
    this.walk(id, (cell % size) + 0.5, Math.floor(cell / size) + 0.5, centerOf(home))
    return true
  }

  private homeFor(player: number, kind: number, x: number, y: number): Building | undefined {
    return this.closest(x, y, (other) => other.player === player && other.done && accepts(other.type, kind), Infinity)
  }

  /** El edificio más cercano que cumple algo. */
  private closest(x: number, y: number, wanted: (building: Building) => boolean, reach = SEARCH): Building | undefined {
    let best: Building | undefined
    let nearest = reach
    for (const building of this.buildings.all) {
      if (!wanted(building)) continue
      const far = distanceTo(building, x, y)
      if (far >= nearest) continue
      nearest = far
      best = building
    }
    return best
  }

  private nearestCell(id: number, cells: readonly number[], region: number, alone = true): number {
    const { x, y } = this.units.data.Position
    const { size } = this.ground
    let best = -1
    let nearest = Infinity
    for (const cell of cells) {
      if (this.ground.regionOf(cell) !== region || (alone && this.spots[cell])) continue
      const dx = (cell % size) + 0.5 - x[id]!
      const dy = Math.floor(cell / size) + 0.5 - y[id]!
      const far = dx * dx + dy * dy
      if (far >= nearest) continue
      nearest = far
      best = cell
    }
    return best
  }

  /** Puesto libre junto al recurso de una clase más cercano a un punto. Entre dos parecidos gana el que cae más cerca del almacén. */
  private findSpot(id: number, kind: number, x: number, y: number, isNear: (cell: number) => boolean): Spot | null {
    const { nodes, ground } = this
    const home = this.homeFor(this.units.data.Unit.player[id]!, kind, x, y)
    const cx = Math.floor(x)
    const cy = Math.floor(y)
    let best: Spot | null = null
    let least = Infinity
    for (let r = 0; r <= SEARCH && r <= least + 1; r++) {
      for (let ty = Math.max(0, cy - r); ty <= Math.min(ground.size - 1, cy + r); ty++) {
        const edge = ty === cy - r || ty === cy + r
        for (let tx = cx - r; tx <= cx + r; tx += edge ? 1 : 2 * r || 1) {
          if (tx < 0 || tx >= ground.size) continue
          const node = nodes.find(ty * ground.size + tx)
          if (node < 0 || nodes.kind[node] !== kind) continue
          const dx = tx + 0.5 - x
          const dy = ty + 0.5 - y
          const score = Math.sqrt(dx * dx + dy * dy) + (home ? HOMEWARD * distanceTo(home, tx + 0.5, ty + 0.5) : 0)
          if (score >= least) continue
          const spot = this.spotAt(id, node, isNear)
          if (!spot) continue
          best = spot
          least = score
        }
      }
    }
    return best
  }

  /** El mejor hueco alrededor de un recurso, o `null` si están todos cogidos. */
  private spotAt(id: number, node: number, isNear: (cell: number) => boolean): Spot | null {
    const { ground, nodes, spots } = this
    const { Position, Job, Unit } = this.units.data
    const { size } = ground
    const nx = nodes.x[node]!
    const ny = nodes.y[node]!
    let best: Spot | null = null
    let nearest = Infinity
    for (let k = 0; k < 8; k++) {
      const tx = nx + STEP_X[k]!
      const ty = ny + STEP_Y[k]!
      if (!ground.inside(tx, ty)) continue
      const cell = ty * size + tx
      if (spots[cell] || !isNear(cell) || this.buildings.walls(cell)) continue
      const reach = k < 4 ? REACH_SIDE : REACH_CORNER
      const x = nx + 0.5 + STEP_X[k]! * reach
      const y = ny + 0.5 + STEP_Y[k]! * reach
      const dx = x - Position.x[id]!
      const dy = y - Position.y[id]!
      const far = dx * dx + dy * dy
      if (far >= nearest || !fits(ground.grid, x, y, Unit.radius[id]!)) continue
      let crowded = false
      for (let s = 0; s < 8 && !crowded; s++) {
        if (!ground.inside(tx + STEP_X[s]!, ty + STEP_Y[s]!)) continue
        const other = spots[cell + STEP_X[s]! + STEP_Y[s]! * size]! - 1
        if (other < 0 || other === id) continue
        const ox = Job.x[other]! - x
        const oy = Job.y[other]! - y
        crowded = ox * ox + oy * oy < ELBOW * ELBOW
      }
      if (crowded) continue
      nearest = far
      best = { node, cell, x, y }
    }
    return best
  }

  // --- Piezas ---

  private take(id: number, task: number, target: number, { cell, x, y }: Omit<Spot, 'node'>): void {
    const { Job } = this.units.data
    this.release(id)
    Job.task[id] = task
    Job.target[id] = target
    Job.cell[id] = cell
    Job.x[id] = x
    Job.y[id] = y
    Job.busy[id] = Job.home[id] = Job.tries[id] = Job.work[id] = Job.worked[id] = 0
    if (cell >= 0) this.spots[cell] = id + 1
  }

  private release(id: number): void {
    const { Job } = this.units.data
    const cell = Job.cell[id]!
    if (cell >= 0 && this.spots[cell] === id + 1) this.spots[cell] = 0
    Job.cell[id] = -1
  }

  private goToPost(id: number): void {
    const { Job } = this.units.data
    const { nodes, buildings } = this
    const target = Job.target[id]!
    const look = Job.task[id] === Task.Gather ? { x: nodes.x[target]! + 0.5, y: nodes.y[target]! + 0.5 } : centerOf(buildings.get(target)!)
    this.walk(id, Job.x[id]!, Job.y[id]!, look)
  }

  /** Pasa a la parcela siguiente del cultivo. */
  private changePlot(id: number): void {
    const { Job } = this.units.data
    const field = this.buildings.get(Job.target[id]!)!
    const [px, py] = PLOTS[Math.floor(Job.load[id]! / PER_PLOT) % PLOTS.length]!
    Job.x[id] = field.x + px
    Job.y[id] = field.y + py
    Job.busy[id] = 0
    this.goToPost(id)
  }

  private walk(id: number, x: number, y: number, look: { x: number; y: number }): void {
    let dx = look.x - x
    let dy = look.y - y
    const far = Math.sqrt(dx * dx + dy * dy)
    if (far < 0.01) [dx, dy] = [0, 1]
    else [dx, dy] = [dx / far, dy / far]
    this.movement.send(id, { x, y, faceX: dx, faceY: dy, pace: UNIT_STATS[VILLAGER]!.velocidad, route: 0, group: 0, lane: 0.5, span: 0, near: 1.5, crowd: 1, loose: 0, tries: 0 })
  }

  /** Lo que le falta para estar en su puesto. */
  private away(id: number): number {
    const { Job, Position } = this.units.data
    const dx = Job.x[id]! - Position.x[id]!
    const dy = Job.y[id]! - Position.y[id]!
    return Math.sqrt(dx * dx + dy * dy)
  }

  /** Lo que está haciendo, para volver a ello: el recurso más uno, el cultivo en negativo, o 0. */
  private doing(id: number): number {
    const { task, target, after } = this.units.data.Job
    if (task[id] === Task.Gather) return target[id]! + 1
    if (task[id] === Task.Farm) return -target[id]!
    return after[id]!
  }

  private byDistance(ids: readonly number[], x: number, y: number): number[] {
    const { Position } = this.units.data
    const far = (id: number) => (Position.x[id]! - x) * (Position.x[id]! - x) + (Position.y[id]! - y) * (Position.y[id]! - y)
    return ids.toSorted((a, b) => far(a) - far(b) || a - b)
  }
}
