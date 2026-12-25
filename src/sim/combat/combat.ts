import { PLAIN } from '../civs.ts'
import type { Building, Buildings } from '../economy/buildings.ts'
import { BUILDINGS, isWalkable, WALLS, type BuildingType } from '../economy/rules.ts'
import type { Player } from '../economy/treasury.ts'
import type { GameEvent, Report } from '../events.ts'
import type { Ground } from '../ground.ts'
import type { March, Movement } from '../movement.ts'
import type { Routes } from '../paths/routes.ts'
import type { Sight } from '../sight.ts'
import { CIVIL, MAX_UNITS, Stance, UNIT_STATS, UNIT_TYPES, type Civilian, type Units, type UnitStats, type UnitType } from '../units.ts'
import { alertOf, damageOf, ticksOf, type Weapon } from './weapons.ts'

/** Lado de las celdas con las que se busca a los rivales cercanos. */
const CELL = 4
/** Cada cuántos pasos mira alrededor cada unidad. Se turnan. */
const LOOK = 8
/** Lo mismo para cada edificio que dispara. Su cadencia tiene que ser un número justo de veces esto. */
const WATCH = 5
/** Lo que se aleja de su sitio quien lo guarda: por su cuenta y cuando acude a una llamada. */
const LEASH = 10
const LONG_LEASH = 22
/** Distancia a la que acude quien no está haciendo nada cuando atacan a los suyos. */
const CALL = 16
/** A esta distancia de su objetivo, además de su alcance, cada una deja el grupo y va por su cuenta. */
const CLOSE_IN = 6
/** Margen para no dudar entre acercarse y golpear. */
const SLACK = 0.25
/** Lo que se le perdona al golpe si el rival se aparta mientras cae. */
const LUNGE = 1.1
/** Coseno del ángulo con el que ya se está de cara. */
const FACING = 0.85
/** Pasos sin acercarse tras los que deja a su rival: por su cuenta y si se lo han mandado. Después tarda en volver a pensar en él. */
const BORED = 45
const STUBBORN = 240
const SHUN = 120
/** Quien no encuentra hueco junto a su rival espera a esta distancia. */
const QUEUE = 1.6
/** Atacantes de cerca a partir de los que conviene buscar a otro rival. */
const ENOUGH = 5
/** Segundos atascada tras los que deja de aguantar golpes sin responder. */
const TRAPPED = 2
/** Pasos entre dos limpiezas de las marchas que ya nadie sigue. */
const SWEEP = 100
/** Parte del golpe que se llevan los que están junto al objetivo de un arma que da a varios. */
const CLEAVE = 0.5

/** Estado del hueco junto al rival: sin buscar, no hay, y ya lo tiene. */
const Place = { Unknown: 0, None: 1, Found: 2 } as const

/** Algo que va por el aire. */
export interface Shot {
  /** No se repite en toda la partida. */
  readonly id: number
  readonly weapon: Weapon
  readonly player: number
  /** Qué lo lanza y contra qué: con esto sabe el dibujo a qué altura sale y llega. */
  readonly source: UnitType | BuildingType
  readonly target: UnitType | BuildingType
  /** Quién lo lanza: una unidad, un edificio en negativo, o 0 si ya no está. */
  by: number
  readonly fromX: number
  readonly fromY: number
  toX: number
  toY: number
  /** Pasos en los que sale y llega. */
  readonly start: number
  readonly end: number
  /** A quién va: una unidad, un edificio en negativo, o 0 si ya no hay nadie. */
  foe: number
}

/** Marcha de un grupo que avanza atacando: quien se para a pelear la retoma después. */
export type Order = Omit<March, 'x' | 'y' | 'lane'>

interface Actions {
  /** Retira a una unidad que se ha quedado sin vida. `from` es el bando que la ha derribado. */
  onDeath(id: number, from: number): void
  /** Retira un edificio que se ha quedado sin vida. */
  onRazed(building: Building, from: number): void
  report: Report
}

/** Lo que tarda cada arma, en pasos. */
const TIMING = UNIT_STATS.map(({ arma: { cadencia, golpe = 0 } }) => ({ wind: ticksOf(golpe), rest: ticksOf(cadencia - golpe) }))

/**
 * La pelea: quién ataca a quién, cómo se acerca, cuándo golpea y qué daño hace.
 *
 * Los golpes de un mismo paso cuentan todos a la vez, al final: nadie gana por tener un
 * número más bajo.
 */
export class Combat {
  /** Lo que va por el aire ahora mismo. */
  shots: Shot[] = []
  private readonly units: Units
  private readonly movement: Movement
  private readonly ground: Ground
  private readonly buildings: Buildings
  private readonly players: readonly Player[]
  private readonly sight: Sight
  private readonly routes: Routes
  private readonly actions: Actions
  private readonly orders = new Map<number, Order>()
  private tick = 0
  private lastShot = 0
  /** Paso en el que cada bando pidió ayuda por última vez. */
  private readonly called: number[] = []

  // Datos de trabajo de un solo paso.
  private readonly perSide: number
  private readonly cellStart: Int32Array
  private readonly cellOf = new Int32Array(MAX_UNITS)
  private readonly sorted = new Int32Array(MAX_UNITS)
  private count = 0
  /** Quién ataca a cada unidad, en cadena: la primera, y la siguiente con el mismo objetivo. */
  private readonly first = new Int32Array(MAX_UNITS)
  private readonly next = new Int32Array(MAX_UNITS)
  private readonly besieger = new Map<number, number>()
  /** Cuántas atacan de cerca a cada unidad. */
  private readonly crowd = new Uint16Array(MAX_UNITS)
  /** Daño recibido en este paso, de quién y de qué bando. */
  private readonly hurt = new Int32Array(MAX_UNITS)
  private readonly hurtBy = new Int32Array(MAX_UNITS)
  private readonly hurtFrom = new Int8Array(MAX_UNITS)
  private wounded: number[] = []
  private readonly shaken = new Map<Building, { damage: number; by: number; from: number }>()
  /** Punto del rival hacia el que hay que mirar, según la última medida. */
  private readonly to = { x: 0, y: 0 }

  constructor(
    { units, movement, ground, buildings, players, sight, routes }: { units: Units; movement: Movement; ground: Ground; buildings: Buildings; players: readonly Player[]; sight: Sight; routes: Routes },
    actions: Actions,
  ) {
    this.units = units
    this.movement = movement
    this.ground = ground
    this.buildings = buildings
    this.players = players
    this.sight = sight
    this.routes = routes
    this.actions = actions
    this.perSide = Math.ceil(ground.size / CELL)
    this.cellStart = new Int32Array(this.perSide * this.perSide + 1)
  }

  /** Cómo es una unidad, con las ventajas de su bando. */
  private statsOf(id: number): UnitStats {
    const { type, player } = this.units.data.Unit
    return (this.players[player[id]!]?.traits ?? PLAIN).units[type[id]!]!
  }

  // --- Órdenes ---

  /** Orden nueva: olvida la pelea en la que estuviera. */
  assign(id: number, stance: number, foe = 0): void {
    const { Fight } = this.units.data
    Fight.stance[id] = stance
    Fight.foe[id] = foe
    Fight.order[id] = Fight.out[id] = Fight.bored[id] = Fight.shun[id] = 0
    Fight.placed[id] = Place.Unknown
    Fight.best[id] = Infinity
    // Un golpe a medias se pierde, pero el descanso no se perdona.
    Fight.wind[id] = 0
    this.movement.relax(id)
  }

  /** Un grupo avanza atacando. Cada una tiene ya pedido su sitio en la formación. */
  advance(ids: readonly number[], order: Order): void {
    const { Fight } = this.units.data
    this.orders.set(order.group, order)
    // Mientras alguien la siga, la ruta del grupo no se olvida.
    if (order.route) this.routes.follow(order.route)
    for (const id of ids) {
      this.assign(id, Stance.Advance)
      Fight.order[id] = order.group
    }
  }

  // --- Cada paso ---

  step(tick: number): void {
    this.tick = tick
    this.index()
    this.fly()
    for (const id of this.units.all) this.tend(id)
    for (const building of this.buildings.all) {
      const { arma } = BUILDINGS[building.type]
      if (arma && building.done) this.defend(building, arma)
    }
    this.settle()
    if (tick % SWEEP === 0) this.forgetOrders()
  }

  /** Apunta quién está cerca de quién y quién ataca a quién. */
  private index(): void {
    const { Position, Fight } = this.units.data
    const { cellStart, cellOf, sorted, perSide } = this
    const ids = this.units.all
    this.count = ids.length
    cellStart.fill(0)
    this.first.fill(0)
    this.crowd.fill(0)
    this.besieger.clear()
    for (const id of ids) {
      const cell = Math.min(perSide - 1, Math.floor(Position.y[id]! / CELL)) * perSide + Math.min(perSide - 1, Math.floor(Position.x[id]! / CELL))
      cellOf[id] = cell
      cellStart[cell + 1]!++
    }
    for (let c = 1; c < cellStart.length; c++) cellStart[c]! += cellStart[c - 1]!
    const end = cellStart
    for (let k = ids.length - 1; k >= 0; k--) {
      const id = ids[k]!
      sorted[--end[cellOf[id]! + 1]!] = id
      if (Fight.foe[id]) this.enlist(id, Fight.foe[id]!)
    }
    // Tras rellenar, `cellStart[c + 1]` es donde empieza la celda `c`.
  }

  /** Apunta a una unidad entre las que atacan lo mismo. */
  private enlist(id: number, foe: number): void {
    if (foe > 0) {
      this.next[id] = this.first[foe]!
      this.first[foe] = id
      if (this.isMelee(id)) this.crowd[foe]!++
    } else {
      this.next[id] = this.besieger.get(-foe) ?? 0
      this.besieger.set(-foe, id)
    }
  }

  private isMelee(id: number): boolean {
    return this.statsOf(id).arma.tipo === 'filo'
  }

  /** Lo que tiene que hacer una unidad en este paso. */
  private tend(id: number): void {
    const { Fight, Unit, Post } = this.units.data
    const type = Unit.type[id]!
    if (Fight.rest[id]) Fight.rest[id]!--
    let foe = Fight.foe[id]!
    // Un aldeano solo pelea si se lo mandan.
    if (CIVIL[type] && !foe) return
    if (Fight.wind[id]) {
      if (--Fight.wind[id]! === 0) this.land(id, this.statsOf(id).arma)
      return
    }
    if (Fight.stance[id] === Stance.Walk) {
      if (this.units.isMoving(id)) return
      Fight.stance[id] = Stance.Guard
    }
    const turn = (this.tick + id) % LOOK === 0
    if (foe && !this.stands(id, foe)) {
      this.lose(id)
      foe = 0
    }
    if (!foe) {
      if (!turn || CIVIL[type]) return
      foe = this.choose(id)
      if (!foe) return this.carryOn(id)
      this.take(id, foe)
    } else if (turn && Fight.stance[id] !== Stance.Strike && !Post.firm[id]) {
      // De camino hacia uno puede ponerse otro más a mano.
      const other = this.choose(id)
      if (other && other !== foe && (Fight.placed[id] === Place.None || this.score(id, other) + 1.5 < this.score(id, foe))) {
        foe = other
        this.take(id, foe)
      }
    }
    this.engage(id, foe, this.statsOf(id).arma)
  }

  /** Empieza a ir a por alguien. */
  private take(id: number, foe: number): void {
    const { Fight } = this.units.data
    if (!Fight.out[id]) this.settleHere(id)
    Fight.out[id] ||= 1
    Fight.foe[id] = foe
    Fight.placed[id] = Place.Unknown
    Fight.bored[id] = 0
    Fight.best[id] = Infinity
    this.enlist(id, foe)
  }

  /** Apunta el sitio al que iba, o en el que estaba, para volver después. */
  private settleHere(id: number): void {
    const { Fight, Post, Moving } = this.units.data
    Fight.homeX[id] = Post.x[id]!
    Fight.homeY[id] = Post.y[id]!
    Fight.faceX[id] = Post.faceX[id]!
    Fight.faceY[id] = Post.faceY[id]!
    Fight.lane[id] = this.units.isMoving(id) ? Moving.lane[id]! : 0.5
  }

  /** Se queda sin rival: ha caído, se ha escondido o se ha ido demasiado lejos. */
  private lose(id: number): void {
    const { Fight } = this.units.data
    const foe = Fight.foe[id]!
    Fight.foe[id] = 0
    this.movement.relax(id)
    if (Fight.stance[id] !== Stance.Strike) return
    // Tras derribar un edificio sigue con lo que tenga cerca; tras una unidad, se queda en guardia.
    Fight.stance[id] = foe < 0 ? Stance.Advance : Stance.Guard
    Fight.order[id] = Fight.out[id] = 0
  }

  /** Sin nadie a quien atacar: sigue su marcha o vuelve a su sitio. */
  private carryOn(id: number): void {
    const { Fight } = this.units.data
    this.movement.relax(id)
    if (!Fight.out[id]) {
      if (Fight.stance[id] === Stance.Advance && !this.units.isMoving(id)) Fight.stance[id] = Stance.Guard
      return
    }
    Fight.out[id] = 0
    const place = { x: Fight.homeX[id]!, y: Fight.homeY[id]!, faceX: Fight.faceX[id]!, faceY: Fight.faceY[id]!, pace: this.statsOf(id).velocidad }
    const order = Fight.stance[id] === Stance.Advance ? this.orders.get(Fight.order[id]!) : undefined
    if (order) this.movement.send(id, { ...order, ...place, lane: Fight.lane[id]! })
    else this.movement.send(id, { ...place, route: 0, group: 0, lane: 0.5, span: 0, near: 1.5, crowd: 1, loose: 0, tries: 0 })
  }

  /** ¿Sigue siendo alguien a quien atacar? */
  private stands(id: number, foe: number): boolean {
    const { Unit, Position, Fight } = this.units.data
    if (!this.exists(foe) || this.shuns(id, foe)) return false
    if (foe > 0 && !this.sight.seesAt(Unit.player[id]!, Position.x[foe]!, Position.y[foe]!)) return false
    return Fight.stance[id] !== Stance.Guard || this.nearHome(id, foe, 3)
  }

  private shuns(id: number, foe: number): boolean {
    const { Fight } = this.units.data
    return Fight.shun[id] === foe && this.tick < Fight.until[id]!
  }

  private exists(foe: number): boolean {
    return foe > 0 ? this.units.has(foe) : foe < 0 && this.buildings.get(-foe) !== undefined
  }

  /** Quien guarda un sitio no se deja llevar lejos de él. */
  private nearHome(id: number, foe: number, slack = 0): boolean {
    const { Fight, Post, Position } = this.units.data
    const x = Fight.out[id] ? Fight.homeX[id]! : Post.x[id]!
    const y = Fight.out[id] ? Fight.homeY[id]! : Post.y[id]!
    const building = foe < 0 ? this.buildings.get(-foe)! : null
    const dx = (building ? building.x + building.side / 2 : Position.x[foe]!) - x
    const dy = (building ? building.y + building.side / 2 : Position.y[foe]!) - y
    const reach = (Fight.out[id] === 2 ? LONG_LEASH : LEASH) + this.statsOf(id).arma.alcance + slack
    return dx * dx + dy * dy < reach * reach
  }

  // --- Elegir rival ---

  /** El mejor rival a mano, o 0. */
  private choose(id: number): number {
    const { Unit, Position, Fight } = this.units.data
    const { arma, clase } = this.statsOf(id)
    const player = Unit.player[id]!
    const x = Position.x[id]!
    const y = Position.y[id]!
    const alert = alertOf(arma)
    const guard = Fight.stance[id] === Stance.Guard
    let best = 0
    let least = Infinity
    const consider = (foe: number, gap: number) => {
      if (gap > alert || this.shuns(id, foe)) return
      const score = this.score(id, foe, gap)
      if (score >= least || (guard && !this.nearHome(id, foe)) || !this.canReach(id, foe, gap)) return
      best = foe
      least = score
    }
    this.around(x, y, alert + 1, (foe) => {
      if (Unit.player[foe] === player || !this.sight.seesAt(player, Position.x[foe]!, Position.y[foe]!)) return
      const gap = this.measure(id, foe)
      if (gap >= (arma.minimo ?? 0)) consider(foe, gap)
    })
    // Los edificios, solo al avanzar y si no hay a quién plantar cara. Las catapultas van antes a por ellos.
    if (guard || (best && clase !== 'asedio')) return best
    for (const building of this.buildings.all) {
      if (building.player === player || Math.abs(building.x - x) > alert + 6 || Math.abs(building.y - y) > alert + 6) continue
      const gap = this.measure(id, -building.id)
      if (gap <= alert && this.sight.seesBuilding(player, building)) consider(-building.id, gap)
    }
    return best
  }

  /** Cuanto menos, mejor rival: cuentan la distancia, la ventaja y los que ya hay encima. */
  private score(id: number, foe: number, gap = this.measure(id, foe)): number {
    const { Fight } = this.units.data
    const { arma, clase } = this.statsOf(id)
    if (foe < 0) {
      const { type } = this.buildings.get(-foe)!
      return gap + (BUILDINGS[type].arma ? -3 : isWalkable(type) ? 6 : 0) - (clase === 'asedio' ? 12 : 0)
    }
    const target = this.statsOf(foe).clase
    let score = gap - ((arma.ventaja[target] ?? 1) - 1) * 3
    if (target === 'civil') score += 3
    if (Fight.foe[foe] === id) score -= 1.5
    if (arma.tipo !== 'filo') return score
    const crowd = this.crowd[foe]! - (Fight.foe[id] === foe ? 1 : 0)
    return score + (crowd >= ENOUGH ? 5 : crowd * 0.6)
  }

  /** Quien pelea de cerca tiene que poder ir andando; quien dispara, solo si aún no lo tiene a tiro. */
  private canReach(id: number, foe: number, gap: number): boolean {
    const { Position } = this.units.data
    const { arma } = this.statsOf(id)
    if (arma.tipo !== 'filo' && gap <= arma.alcance) return true
    const { ground } = this
    const region = ground.regionAt(Position.x[id]!, Position.y[id]!)
    if (foe > 0) return ground.regionAt(Position.x[foe]!, Position.y[foe]!) === region
    return this.buildings.ring(this.buildings.get(-foe)!).some((cell) => ground.regionOf(cell) === region)
  }

  /** Recorre las unidades de los alrededores de un punto. Pueden colarse algunas de más allá. */
  private around(x: number, y: number, reach: number, visit: (id: number) => void): void {
    const { perSide, cellStart, sorted } = this
    const x0 = Math.max(0, Math.floor((x - reach) / CELL))
    const x1 = Math.min(perSide - 1, Math.floor((x + reach) / CELL))
    const y1 = Math.min(perSide - 1, Math.floor((y + reach) / CELL))
    for (let cy = Math.max(0, Math.floor((y - reach) / CELL)); cy <= y1; cy++) {
      const last = cy * perSide + x1 + 2
      const end = last < cellStart.length ? cellStart[last]! : this.count
      for (let k = cellStart[cy * perSide + x0 + 1]!; k < end; k++) visit(sorted[k]!)
    }
  }

  /** Lo que hay de borde a borde entre una unidad y su rival. Deja en `to` el punto hacia el que mirar. */
  private measure(id: number, foe: number): number {
    const { Unit, Position } = this.units.data
    const x = Position.x[id]!
    const y = Position.y[id]!
    let edge = Unit.radius[id]!
    if (foe > 0) {
      this.to.x = Position.x[foe]!
      this.to.y = Position.y[foe]!
      edge += Unit.radius[foe]!
    } else {
      const { x: bx, y: by, side } = this.buildings.get(-foe)!
      this.to.x = Math.max(bx, Math.min(bx + side, x))
      this.to.y = Math.max(by, Math.min(by + side, y))
    }
    const dx = this.to.x - x
    const dy = this.to.y - y
    return Math.sqrt(dx * dx + dy * dy) - edge
  }

  // --- Acercarse y golpear ---

  private engage(id: number, foe: number, weapon: Weapon): void {
    const { Fight, Post, Position, Heading, Unit } = this.units.data
    const gap = this.measure(id, foe)
    // A una catapulta, quien se le echa encima se le mete por debajo.
    if (foe > 0 && gap < (weapon.minimo ?? 0)) return this.lose(id)
    if (gap > weapon.alcance + (Post.firm[id] ? SLACK : -0.05)) return this.approach(id, foe, weapon, gap)

    let dx = this.to.x - Position.x[id]!
    let dy = this.to.y - Position.y[id]!
    const far = Math.sqrt(dx * dx + dy * dy)
    if (far < 0.01) [dx, dy] = [Heading.x[id]!, Heading.y[id]!]
    else [dx, dy] = [dx / far, dy / far]
    this.movement.hold(id, dx, dy)
    Fight.bored[id] = 0
    Fight.best[id] = Infinity
    if (Fight.rest[id] || Heading.x[id]! * dx + Heading.y[id]! * dy < FACING) return
    Fight.wind[id] = TIMING[Unit.type[id]!]!.wind
    Fight.swings[id]!++
  }

  private approach(id: number, foe: number, weapon: Weapon, gap: number): void {
    const { Fight, Post, Moving, Position } = this.units.data
    const { x, y } = this.to
    const moving = this.units.isMoving(id)
    const strike = Fight.stance[id] === Stance.Strike
    this.movement.relax(id)
    if (strike && moving && !Moving.chase[id] && gap > CLOSE_IN + weapon.alcance) {
      // De lejos va con su grupo, salvo que el rival se haya ido a otra parte.
      const dx = Post.x[id]! - x
      const dy = Post.y[id]! - y
      const drift = CLOSE_IN * 2 + weapon.alcance
      if (dx * dx + dy * dy < drift * drift) return
    }
    if (gap < Fight.best[id]! - 0.1) {
      Fight.best[id] = gap
      Fight.bored[id] = 0
    } else if (++Fight.bored[id]! > (strike ? STUBBORN : BORED)) {
      // No hay manera de llegar: se olvida de él durante un rato.
      Fight.shun[id] = foe
      Fight.until[id] = this.tick + SHUN
      return this.lose(id)
    }

    const pace = this.statsOf(id).velocidad
    if (weapon.tipo !== 'filo' && foe > 0) return this.movement.follow(id, x, y, pace)
    if (Fight.placed[id] === Place.Unknown || (this.tick + id) % (Fight.placed[id] === Place.Found ? LOOK * 2 : 4) === 0) Fight.placed[id] = this.findPlace(id, foe, weapon) ? Place.Found : Place.None
    if (Fight.placed[id] === Place.None) {
      // Están todos los sitios cogidos: espera detrás, por si se libra alguno.
      if (gap > QUEUE) this.movement.follow(id, x, y, pace)
      else if (moving) this.movement.halt(id)
      return
    }
    const building = foe < 0 ? this.buildings.get(-foe)! : null
    this.movement.follow(id, (building ? building.x : Position.x[foe]!) + Fight.offX[id]!, (building ? building.y : Position.y[foe]!) + Fight.offY[id]!, pace)
  }

  /** Busca un hueco junto al rival que no tenga nadie, empezando por el lado por el que llega. */
  private findPlace(id: number, foe: number, weapon: Weapon): boolean {
    const { Unit, Position } = this.units.data
    const x = Position.x[id]!
    const y = Position.y[id]!
    const mine = Unit.radius[id]!
    if (foe < 0) {
      const building = this.buildings.get(-foe)!
      const { ground } = this
      const { side } = building
      const region = ground.regionAt(x, y)
      // En la casilla de una esquina, el centro queda más lejos de la pared que en las demás: quien pelea de cerca no llegaría, y se arrima.
      const lean = Math.min(0.5, (mine + weapon.alcance * 0.5) * Math.SQRT1_2)
      let least = Infinity
      for (const cell of this.buildings.ring(building)) {
        if (ground.regionOf(cell) !== region) continue
        let offX = (cell % ground.size) + 0.5 - building.x
        let offY = Math.floor(cell / ground.size) + 0.5 - building.y
        if ((offX < 0 || offX > side) && (offY < 0 || offY > side)) {
          offX = offX < 0 ? -lean : side + lean
          offY = offY < 0 ? -lean : side + lean
        }
        const dx = building.x + offX - x
        const dy = building.y + offY - y
        const far = dx * dx + dy * dy
        if (far >= least || (weapon.tipo === 'filo' && !this.isOpen(id, foe, offX, offY, mine))) continue
        least = far
        this.setPlace(id, offX, offY)
      }
      return least < Infinity
    }
    const tx = Position.x[foe]!
    const ty = Position.y[foe]!
    const reach = mine + Unit.radius[foe]! + weapon.alcance * 0.5
    const far = Math.sqrt((x - tx) * (x - tx) + (y - ty) * (y - ty))
    const dx = far > 0.01 ? (x - tx) / far : 1
    const dy = far > 0.01 ? (y - ty) / far : 0
    // Lo que hay que girar alrededor del rival para dejar sitio a otra igual.
    const chord = 2 * mine + 0.04
    const cos = Math.max(-1, 1 - (chord * chord) / (2 * reach * reach))
    const sin = Math.sqrt(1 - cos * cos)
    let [lx, ly, rx, ry] = [dx, dy, dx, dy]
    for (let k = 0; k < 7; k++) {
      if (this.tryPlace(id, foe, tx, ty, lx * reach, ly * reach, mine) || (k > 0 && this.tryPlace(id, foe, tx, ty, rx * reach, ry * reach, mine))) return true
      ;[lx, ly] = [lx * cos - ly * sin, lx * sin + ly * cos]
      ;[rx, ry] = [rx * cos + ry * sin, -rx * sin + ry * cos]
    }
    return false
  }

  private tryPlace(id: number, foe: number, x: number, y: number, offX: number, offY: number, radius: number): boolean {
    if (!this.ground.isFree(x + offX, y + offY) || !this.isOpen(id, foe, offX, offY, radius)) return false
    this.setPlace(id, offX, offY)
    return true
  }

  private setPlace(id: number, offX: number, offY: number): void {
    const { Fight } = this.units.data
    Fight.offX[id] = offX
    Fight.offY[id] = offY
  }

  /** ¿Está libre ese hueco junto al rival? */
  private isOpen(id: number, foe: number, offX: number, offY: number, radius: number): boolean {
    const { Unit, Fight } = this.units.data
    let mate = foe > 0 ? this.first[foe]! : (this.besieger.get(-foe) ?? 0)
    // El tope es por si alguna se ha apuntado dos veces en el mismo paso.
    for (let k = 0; mate && k < 200; k++, mate = this.next[mate]!) {
      if (mate === id || Fight.foe[mate] !== foe || Fight.placed[mate] !== Place.Found) continue
      const room = (radius + Unit.radius[mate]!) * 0.9
      const dx = Fight.offX[mate]! - offX
      const dy = Fight.offY[mate]! - offY
      if (dx * dx + dy * dy < room * room) return false
    }
    return true
  }

  /** Cae el golpe que había empezado: da de cerca o suelta lo que lanza. */
  private land(id: number, weapon: Weapon): void {
    const { Fight, Unit, Position } = this.units.data
    const foe = Fight.foe[id]!
    Fight.rest[id] = TIMING[Unit.type[id]!]!.rest
    if (!this.exists(foe)) return
    if (weapon.tipo !== 'filo') this.launch(weapon, Unit.player[id]!, id, Position.x[id]!, Position.y[id]!, foe)
    else if (this.measure(id, foe) < weapon.alcance + LUNGE) {
      this.strike(foe, weapon, id, Unit.player[id]!)
      if (weapon.area) this.sweep(id, foe, weapon, weapon.area)
    }
  }

  /** El golpe alcanza también a los rivales que están pegados a quien lo da. */
  private sweep(id: number, foe: number, weapon: Weapon, area: number): void {
    const { Unit, Position } = this.units.data
    const player = Unit.player[id]!
    this.around(Position.x[id]!, Position.y[id]!, area + 1.5, (other) => {
      if (other !== foe && Unit.player[other] !== player && this.measure(id, other) < area) this.strike(other, weapon, id, player, CLEAVE)
    })
  }

  private launch(weapon: Weapon, player: number, by: number, fromX: number, fromY: number, foe: number): void {
    const { Position, Unit } = this.units.data
    const building = foe < 0 ? this.buildings.get(-foe)! : null
    const kindOf = (id: number) => (id < 0 ? this.buildings.get(-id)!.type : UNIT_TYPES[Unit.type[id]!]!)
    // A un edificio se le da un poco por dentro de la pared más cercana.
    const inside = (at: number, from: number, side: number) => Math.max(from + 0.5, Math.min(from + side - 0.5, at))
    const toX = building ? inside(fromX, building.x, building.side) : Position.x[foe]!
    const toY = building ? inside(fromY, building.y, building.side) : Position.y[foe]!
    const far = Math.sqrt((toX - fromX) * (toX - fromX) + (toY - fromY) * (toY - fromY))
    this.shots.push({ id: ++this.lastShot, weapon, player, source: kindOf(by), target: kindOf(foe), by, fromX, fromY, toX, toY, start: this.tick, end: this.tick + ticksOf(far / weapon.vuelo!), foe })
  }

  /** Mueve lo que va por el aire. Las flechas siguen a su blanco; las piedras caen donde se apuntó. */
  private fly(): void {
    if (this.shots.length === 0) return
    const { Position } = this.units.data
    this.shots = this.shots.filter((shot) => {
      const { weapon, foe } = shot
      if (foe > 0 && weapon.tipo === 'flecha') {
        shot.toX = Position.x[foe]!
        shot.toY = Position.y[foe]!
      }
      if (this.tick < shot.end) return true
      if (weapon.tipo === 'piedra') this.crash(shot)
      else if (this.exists(foe)) this.strike(foe, weapon, shot.by, shot.player)
      return false
    })
  }

  /** Una piedra hace daño a todo lo que hay donde cae; en los bordes, algo menos. */
  private crash({ weapon, player, by, toX, toY }: Shot): void {
    const { Position, Unit } = this.units.data
    const area = weapon.area!
    this.actions.report({ kind: 'crash', x: toX, y: toY })
    const building = this.ground.inside(toX, toY) ? this.buildings.at(this.ground.cellAt(toX, toY)) : undefined
    if (building && building.player !== player) this.strike(-building.id, weapon, by, player)
    this.around(toX, toY, area + 1, (id) => {
      if (Unit.player[id] === player) return
      const dx = Position.x[id]! - toX
      const dy = Position.y[id]! - toY
      const gap = Math.sqrt(dx * dx + dy * dy) - Unit.radius[id]!
      if (gap < area) this.strike(id, weapon, by, player, gap < area / 2 ? 1 : 0.6)
    })
  }

  /** Los edificios armados disparan a quien se acerque. */
  private defend(building: Building, weapon: Weapon): void {
    if (building.rest > 0) {
      building.rest--
      return
    }
    if ((this.tick + building.id) % WATCH) return
    const { Unit, Position } = this.units.data
    const { player, side } = building
    const x = building.x + side / 2
    const y = building.y + side / 2
    const found: { id: number; far: number }[] = []
    this.around(x, y, weapon.alcance + side, (id) => {
      if (Unit.player[id] === player) return
      const dx = Math.max(building.x - Position.x[id]!, 0, Position.x[id]! - building.x - side)
      const dy = Math.max(building.y - Position.y[id]!, 0, Position.y[id]! - building.y - side)
      const far = Math.sqrt(dx * dx + dy * dy) - Unit.radius[id]!
      // Los aldeanos, los últimos.
      if (far <= weapon.alcance && this.sight.seesAt(player, Position.x[id]!, Position.y[id]!)) found.push({ id, far: far + (CIVIL[Unit.type[id]!] ? 4 : 0) })
    })
    if (found.length === 0) return
    found.sort((a, b) => a.far - b.far || a.id - b.id)
    for (let k = 0; k < (weapon.salva ?? 1); k++) this.launch(weapon, player, -building.id, x, y, found[k % found.length]!.id)
    // Uno menos, porque en el paso en que llega a cero todavía no dispara.
    building.rest = ticksOf(weapon.cadencia) - 1
  }

  // --- Daño ---

  /** Apunta un golpe. El daño se descuenta al final del paso. */
  private strike(foe: number, weapon: Weapon, by: number, from: number, share = 1): void {
    if (foe < 0) {
      const building = this.buildings.get(-foe)!
      const before = this.shaken.get(building)
      this.shaken.set(building, { damage: (before?.damage ?? 0) + damageOf(weapon, 'edificio', WALLS), by: before?.by ?? by, from: before?.from ?? from })
      return
    }
    const { clase, defensa } = this.statsOf(foe)
    if (!this.hurt[foe]) {
      this.wounded.push(foe)
      this.hurtBy[foe] = by
      this.hurtFrom[foe] = from
    }
    this.hurt[foe]! += damageOf(weapon, clase, defensa, share)
  }

  /** Descuenta el daño del paso, avisa a los que pueden ayudar y retira a los que han caído. */
  private settle(): void {
    const { Health, Unit, Position } = this.units.data
    const told = new Set<number>()
    const tell = (player: number, by: number, from: number, what: Extract<GameEvent, { kind: 'hurt' }>['what'], x: number, y: number) => {
      if (told.has(player)) return
      told.add(player)
      this.actions.report({ kind: 'hurt', player, from, what, x, y })
      this.call(player, by, x, y)
    }
    const fallen: number[] = []
    for (const id of this.wounded) {
      Health.now[id] = Math.max(0, Health.now[id]! - this.hurt[id]!)
      this.hurt[id] = 0
      if (Health.now[id] === 0) fallen.push(id)
      else this.answer(id, this.hurtBy[id]!)
      tell(Unit.player[id]!, this.hurtBy[id]!, this.hurtFrom[id]!, CIVIL[Unit.type[id]!] ? (UNIT_TYPES[Unit.type[id]!] as Civilian) : 'tropa', Position.x[id]!, Position.y[id]!)
    }
    const razed: { building: Building; from: number }[] = []
    for (const [building, { damage, by, from }] of this.shaken) {
      const { player, x, y, side } = building
      building.health -= damage
      if (building.health <= 0) razed.push({ building, from })
      tell(player, by, from, 'edificio', x + side / 2, y + side / 2)
    }
    this.wounded = []
    this.shaken.clear()
    for (const id of fallen) this.actions.onDeath(id, this.hurtFrom[id]!)
    if (fallen.length) this.forget(new Set(fallen))
    for (const { building, from } of razed) this.actions.onRazed(building, from)
  }

  /** Quien recibe un golpe sin estar peleando, planta cara. */
  private answer(id: number, by: number): void {
    const { Fight, Unit, Moving } = this.units.data
    if (CIVIL[Unit.type[id]!] || Fight.foe[id] || !this.exists(by)) return
    if (Fight.stance[id] === Stance.Walk) {
      // Quien tiene orden de andar no se para, salvo que le corten el paso.
      if (!this.units.isMoving(id) || Moving.stuck[id]! < TRAPPED) return
      Fight.stance[id] = Stance.Guard
    }
    if (this.stands(id, by) && this.canReach(id, by, this.measure(id, by))) this.take(id, by)
  }

  /** Atacan a uno de los suyos: acude quien esté cerca y sin nada que hacer. */
  private call(player: number, by: number, x: number, y: number): void {
    if (this.tick - (this.called[player] ?? -LOOK) < LOOK || !this.exists(by)) return
    this.called[player] = this.tick
    const { Fight, Unit, Position } = this.units.data
    this.around(x, y, CALL, (id) => {
      if (Unit.player[id] !== player || CIVIL[Unit.type[id]!] || Fight.foe[id] || Fight.stance[id] !== Stance.Guard || Fight.out[id]) return
      const dx = Position.x[id]! - x
      const dy = Position.y[id]! - y
      if (dx * dx + dy * dy > CALL * CALL || this.shuns(id, by) || !this.canReach(id, by, Infinity)) return
      this.take(id, by)
      Fight.out[id] = 2
    })
  }

  /** Unidades que ya no están. Los números se reutilizan: nadie puede quedarse apuntando a ellas. */
  forget(gone: ReadonlySet<number>): void {
    const { Fight } = this.units.data
    for (const id of this.units.all) {
      if (gone.has(Fight.foe[id]!)) this.lose(id)
      if (gone.has(Fight.shun[id]!)) Fight.shun[id] = 0
    }
    for (const shot of this.shots) {
      if (gone.has(shot.foe)) shot.foe = 0
      if (gone.has(shot.by)) shot.by = 0
    }
  }

  /** Olvida las marchas que ya no sigue nadie. */
  private forgetOrders(): void {
    const { Fight } = this.units.data
    const used = new Set(this.units.all.map((id) => (Fight.stance[id] === Stance.Advance ? Fight.order[id]! : 0)))
    for (const [group, { route }] of this.orders) {
      if (used.has(group)) continue
      this.orders.delete(group)
      if (route) this.routes.leave(route)
    }
  }

  /** Lo que se recuerda de un paso a otro; lo demás se calcula en cada uno. */
  save() {
    const { shots, orders, lastShot, called } = this
    return structuredClone({ shots, orders: [...orders], lastShot, called })
  }

  load(saved: ReturnType<Combat['save']>, tick: number): void {
    const { shots, orders, lastShot, called } = structuredClone(saved)
    this.shots = shots
    for (const [group, order] of orders) this.orders.set(group, order)
    this.lastShot = lastShot
    this.called.push(...called)
    this.tick = tick
  }

  /** Números que resumen el estado, para comparar dos partidas. */
  *summary(): Iterable<number> {
    const { Health, Fight } = this.units.data
    for (const id of this.units.all) yield* [Health.now[id]!, Fight.stance[id]!, Fight.foe[id]!, Fight.wind[id]!, Fight.rest[id]!]
    for (const { id, toX, toY, end, foe } of this.shots) yield* [id, toX, toY, end, foe]
  }
}
