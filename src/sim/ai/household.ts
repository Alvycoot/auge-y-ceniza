import { centerOf, distanceTo, isDamaged, type Building } from '../economy/buildings.ts'
import { accepts, AGES, AGE_COST, BUILDINGS, BUILDING_COST, FOOD, isWalkable, MAX_POPULATION, SCOUT, UNIT_COST, VILLAGER, type Bag, type BuildingType } from '../economy/rules.ts'
import { RESOURCES } from '../map/types.ts'
import { clamp } from '../maths.ts'
import { TICKS } from '../ticks.ts'
import { CIVIL, Task, UNIT_STATS, UNIT_TYPES } from '../units.ts'
import { gapBetween, nearestTo, WORTH, worthOf, type Board, type Camp, type Point, type Self } from './camp.ts'
import { findField, findPlot, plotsAround } from './plots.ts'

const WOOD = RESOURCES.indexOf('madera')
/** Reparto de los aldeanos entre comida, madera, oro y piedra, según la edad. Luego se corrige con lo que falta y lo que sobra. */
const SHARES = [
  [0.5, 0.45, 0.05, 0],
  [0.42, 0.37, 0.17, 0.04],
  [0.4, 0.33, 0.21, 0.06],
] as const
/** Orden en que levanta los edificios para entrenar. */
const SCHOOLS: readonly BuildingType[] = ['cuartel', 'galeria', 'establo', 'taller', 'cuartel', 'galeria', 'taller', 'establo', 'cuartel']
/** Un almacén a menos de estas casillas de un recurso ya le sirve. */
const NEAR = 6.5
/** Lo más lejos de su base que va a por recursos. A por comida, menos: antes que cruzar el mapa pone cultivos. */
const FAR = 75
const FAR_FOOD = 34
/** Casillas de más que caminaría por no recoger en el lado del mapa de otro. */
const ABROAD = 40
/** Reservas a partir de las que ya no mira en qué gasta. */
const PLENTY = 250
/** Cultivos que se ponen alrededor de un molino o de un centro, si no casan justo con él. */
const FIELDS = 9
/** Casillas a las que huye un aldeano de un rival que ve venir, y a las que no se acerca a trabajar. */
const FEAR = 6
const AVOID = 11
/** Casillas alrededor de un edificio rival que da por ajenas, y lo que se aparta del alcance de los que disparan. */
const THEIRS = 16
const RESPECT = 2
/** Segundos antes de volver a buscar sitio para algo que no cupo, y antes de reponer a un explorador que ha caído. */
const RETRY = 20
const RELIEF = 90

/** Lo que pide el ejército a la casa. */
interface Army {
  /** Ganas de tener más de un tipo de tropa. */
  wish(unit: number): number
  /** Fuerza que debería haber ya, para llegar a tiempo al próximo ataque. */
  quota(tick: number): number
}

/** Lleva la casa: aldeanos, obras, edades y entrenamiento. */
export class Household {
  private readonly board: Board
  private readonly self: Self
  private readonly army: Army
  /** A qué recurso se mandó a cada uno la última vez. Si sigue parado es que allí no cabía nadie más. */
  private readonly asked = new Map<number, number>()
  /** Paso hasta el que no se vuelve a buscar sitio para cada cosa. */
  private readonly postponed = new Map<string, number>()
  /** Corrección suavizada del reparto de cada recurso. */
  private readonly hunger = RESOURCES.map(() => 1)

  // Datos de una sola decisión.
  private camp!: Camp
  private purse: number[] = []
  private sources = new Map<number, number>()
  private busy = new Set<number>()
  private started = 0

  constructor(board: Board, self: Self, army: Army) {
    this.board = board
    this.self = self
    this.army = army
  }

  save() {
    const { asked, postponed, hunger } = this
    return structuredClone({ asked, postponed, hunger })
  }

  load(saved: ReturnType<Household['save']>): void {
    Object.assign(this, structuredClone(saved))
  }

  /** Una unidad ya no está: su número lo puede llevar otra. */
  forget(id: number): void {
    this.asked.delete(id)
  }

  think(camp: Camp): void {
    this.camp = camp
    this.purse = this.me.stock.slice()
    this.sources.clear()
    this.busy.clear()
    this.started = camp.buildings.filter(({ done, type }) => !done && !isWalkable(type)).length
    this.flee()
    this.house()
    // Con el enemigo en casa, o si hay muchos aldeanos y nadie que los guarde, las tropas van primero.
    const { escolta, cuartel } = this.self.level
    this.recruit(Math.max(camp.danger * 1.3, (camp.villagers.length - cuartel) * escolta))
    this.relieve()
    this.grow()
    this.recruit(this.army.quota(camp.tick))
    this.shelter()
    this.recruit(Infinity)
    this.assign()
  }

  private get me() {
    return this.board.economy.players[this.self.player]!
  }

  private count(type: BuildingType): number {
    return this.camp.buildings.filter((building) => building.type === type).length
  }

  // --- Gastar ---

  /** Aparta lo que cuesta algo importante. Si no llega, queda apartado igual, para ir ahorrando. */
  private reserve(cost: Bag): boolean {
    const enough = cost.every((amount, k) => amount === 0 || this.purse[k]! >= amount)
    cost.forEach((amount, k) => (this.purse[k]! -= amount))
    return enough
  }

  /** Paga algo solo si sobra después de lo importante. */
  private spare(cost: Bag): boolean {
    return cost.every((amount, k) => amount === 0 || this.purse[k]! >= amount) && this.reserve(cost)
  }

  /** Casas, antes de que falte sitio: cuantos más edificios entrenan, con más margen. */
  private house(): void {
    const { camp, me } = this
    const schools = camp.buildings.filter(({ type, done }) => done && BUILDINGS[type].entrena).length
    const waiting = camp.buildings.filter(({ type, done }) => type === 'casa' && !done).length
    const room = me.room + waiting * BUILDINGS.casa.plazas!
    if (room >= MAX_POPULATION || room - me.population > 2 + schools * 1.5 || waiting > this.self.level.obras >> 1) return
    if (this.reserve(BUILDING_COST.casa)) this.raise('casa', this.behind(10), { from: 0, to: 15, lane: 1, clear: 2 })
  }

  /** Aldeanos y edades: lo que hace crecer. */
  private grow(): void {
    const { camp, me } = this
    const { level, player } = this.self
    const { order } = this.board
    const centers = camp.buildings.filter(({ type, done }) => done && BUILDINGS[type].avanza)
    const coming = centers.reduce((sum, { queue }) => sum + queue.filter((item) => item === VILLAGER).length, 0)
    const { length: people } = camp.villagers

    const ready = me.age + 1 < AGES.length && !me.advancing && people >= level.avance[me.age]! && camp.tick >= level.edades[me.age]! * 60 * TICKS
    if (ready && this.reserve(AGE_COST[me.age + 1]!)) {
      const [center] = centers.toSorted((a, b) => a.queue.length - b.queue.length || a.id - b.id)
      if (center) order({ kind: 'advance', player, building: center.id })
    }

    const goal = level.aldeanos[me.age]!
    let missing = goal - people - coming
    for (const center of centers) {
      if (missing <= 0 || center.queue.length >= 2) continue
      if (!this.reserve(UNIT_COST[VILLAGER]!)) break
      order({ kind: 'train', player, building: center.id, unit: 'aldeano' })
      missing--
    }
  }

  /** Al explorador que cae se le busca relevo, sin prisa y nunca con el enemigo en casa. Va antes que un aldeano: si no, no le tocaría en media partida. */
  private relieve(): void {
    const { camp, me, postponed } = this
    if (camp.scout >= 0) postponed.set('explorador', camp.tick + RELIEF * TICKS)
    if (me.count[SCOUT]! > 0 || camp.danger > 0 || (postponed.get('explorador') ?? 0) > camp.tick) return
    const center = camp.buildings.find(({ type, done, queue }) => done && BUILDINGS[type].avanza && queue.length < 2)
    if (center && this.reserve(UNIT_COST[SCOUT]!)) this.board.order({ kind: 'train', player: this.self.player, building: center.id, unit: 'explorador' })
  }

  /** Almacenes, edificios de tropa, torres y centros nuevos. */
  private shelter(): void {
    const { camp, me } = this
    const { level, base, front } = this.self
    const { length: people } = camp.villagers
    if (people === 0) return
    for (const kind of RESOURCES.keys()) this.store(kind)
    if (people < level.cuartel) return

    const wanted = SCHOOLS.filter((type) => BUILDINGS[type].edad <= me.age).slice(0, level.escuelas[me.age]!)
    const built = new Map<BuildingType, number>()
    const next = wanted.find((type) => {
      built.set(type, (built.get(type) ?? 0) + 1)
      return this.count(type) < built.get(type)!
    })
    const guard = this.toward(front, 12)
    if (next) {
      // Los dos primeros no pueden esperar; los demás, según vaya sobrando.
      const first = camp.buildings.filter(({ type }) => SCHOOLS.includes(type)).length < 2
      if (first ? this.reserve(BUILDING_COST[next]) : this.spare(BUILDING_COST[next])) this.raise(next, guard, { from: 0, to: 16, lane: 2, clear: 2 }, 2)
    }
    if (me.age >= BUILDINGS.torre.edad && this.count('torre') < level.torres[me.age]! && this.spare(BUILDING_COST.torre)) this.raise('torre', this.toward(front, 7 + this.count('torre') * 5), { from: 0, to: 9 }, 2)
    if (me.age >= BUILDINGS.centro.edad && this.count('centro') < level.centros && this.spare(BUILDING_COST.centro)) {
      const node = this.source(RESOURCES.indexOf('oro'))
      const at = node >= 0 ? this.placeOf(node) : base
      this.raise('centro', gapBetween(at, base) > 15 ? at : this.behind(20), { from: 0, to: 14, clear: 2 }, 5)
    }
    if (level.cuida) this.repair()
  }

  /** Pone un almacén o un molino donde se está recogiendo algo lejos de los que hay. */
  private store(kind: number): void {
    const { nodes } = this.board.economy
    const { Job } = this.board.units.data
    const places = this.camp.villagers.flatMap((id) => (Job.task[id] === Task.Gather && nodes.kind[Job.target[id]!] === kind ? [this.placeOf(Job.target[id]!)] : []))
    if (places.length < 3) return
    // El que queda más en medio de todos: en el punto medio puede no haber nada.
    const spread = (at: Point) => places.reduce((sum, other) => sum + gapBetween(at, other), 0)
    const middle = places.reduce((best, at) => (spread(at) < spread(best) ? at : best))
    if (this.camp.buildings.some((building) => accepts(building.type, kind) && distanceTo(building, middle.x, middle.y) < NEAR)) return
    const type = kind === FOOD ? 'molino' : 'almacen'
    if (this.reserve(BUILDING_COST[type])) this.raise(type, middle, { from: 1.5, to: 6 }, 1, kind)
  }

  /** Repara lo que esté dañado, cuando ya no hay peligro. */
  private repair(): void {
    const { camp } = this
    if (camp.danger > 0) return
    const { Job } = this.board.units.data
    for (const building of camp.buildings) {
      if (!isDamaged(building) || building.health > building.strength * 0.8 || isWalkable(building.type)) continue
      if (camp.villagers.some((id) => Job.task[id] === Task.Build && Job.target[id] === building.id)) continue
      const units = this.crew(2, centerOf(building))
      if (units.length) this.board.order({ kind: 'work', player: this.self.player, units, building: building.id })
      return
    }
  }

  /**
   * Llena las colas de los edificios de tropa con lo que más falta, hasta llegar a `quota`.
   * Si es un número, se ahorra para llegar; sin tope, se gasta solo lo que sobre.
   */
  private recruit(quota: number): void {
    const { camp, me } = this
    const { level, player } = this.self
    const { units, order } = this.board
    let army = 0
    let strength = worthOf(units, camp.soldiers)
    for (const id of camp.soldiers) army += UNIT_STATS[units.data.Unit.type[id]!]!.plazas
    const open: { building: Building; unit: number; wish: number }[] = []
    for (const building of camp.buildings) {
      for (const unit of building.done ? me.traits.trains[building.type] : []) {
        if (CIVIL[unit]) continue
        for (const item of building.queue) {
          army += UNIT_STATS[item]!.plazas
          strength += WORTH[item]!
        }
        if (building.queue.length < 2 && UNIT_STATS[unit]!.edad <= me.age) open.push({ building, unit, wish: this.army.wish(unit) })
      }
    }
    open.sort((a, b) => b.wish - a.wish || a.building.queue.length - b.building.queue.length || a.building.id - b.building.id)
    for (const { building, unit, wish } of open) {
      // De lo que ya tiene bastante, solo si le sobra de todo.
      const plenty = UNIT_COST[unit]!.every((amount, k) => amount === 0 || this.purse[k]! > amount + PLENTY)
      if ((wish <= 0 && !plenty) || army + UNIT_STATS[unit]!.plazas > level.tropas[me.age]!) continue
      if (strength >= quota) return
      if (quota < Infinity ? !this.reserve(UNIT_COST[unit]!) : !this.spare(UNIT_COST[unit]!)) continue
      strength += WORTH[unit]!
      order({ kind: 'train', player, building: building.id, unit: UNIT_TYPES[unit]! })
      army += UNIT_STATS[unit]!.plazas
    }
  }

  // --- Construir ---

  /** Un punto a cierta distancia de la base, hacia otro o en dirección contraria. */
  private toward(goal: Point, far: number): Point {
    const { base } = this.self
    const { size } = this.board.map
    const gap = gapBetween(base, goal) || 1
    return { x: clamp(base.x + ((goal.x - base.x) / gap) * far, 3, size - 4), y: clamp(base.y + ((goal.y - base.y) / gap) * far, 3, size - 4) }
  }

  private behind(far: number): Point {
    return this.toward(this.self.front, -far)
  }

  /** Empieza una obra lo más cerca posible de un punto. */
  private raise(type: BuildingType, near: Point, room: Parameters<typeof findPlot>[4], hands = 1, kind = 0): boolean {
    const { tick } = this.camp
    const key = `${type}${kind}`
    const give = () => {
      BUILDING_COST[type].forEach((amount, k) => (this.purse[k]! += amount))
      return false
    }
    if ((this.postponed.get(key) ?? 0) > tick || (!isWalkable(type) && this.started >= this.self.level.obras + (type === 'casa' ? 1 : 0))) return give()
    // Mejor en calles; si no, donde quepa, y en último caso en cualquier parte de la base.
    const { player, base } = this.self
    const plot = findPlot(this.board, player, type, near, room) ?? (room.lane ? (findPlot(this.board, player, type, near, { ...room, lane: 0, to: room.to + 4 }) ?? findPlot(this.board, player, type, base, { from: 7, to: 25 })) : null)
    const units = plot && !this.isScary(plot) && !this.isForeign(plot) ? this.crew(hands, plot) : []
    if (!plot || units.length === 0) {
      this.postponed.set(key, tick + RETRY * TICKS)
      return give()
    }
    this.board.order({ kind: 'build', player: this.self.player, units, type, ...plot, later: false })
    this.started++
    return true
  }

  /** Los aldeanos más a mano para una obra: antes los que recogen que los que cultivan. */
  private crew(hands: number, at: Point): number[] {
    const { Job } = this.board.units.data
    const free = this.camp.villagers.filter((id) => !this.busy.has(id) && Job.task[id] !== Task.Build)
    const loose = free.filter((id) => Job.task[id] !== Task.Farm)
    const chosen = nearestTo(this.board.units, loose.length ? loose : free, at, hands)
    for (const id of chosen) this.busy.add(id)
    return chosen
  }

  // --- Peligro ---

  /** ¿Hay tropas de otro cerca de ese punto? */
  private isScary({ x, y }: Point, reach = AVOID): boolean {
    const { Position } = this.board.units.data
    return this.camp.foes.some((id) => (Position.x[id]! - x) * (Position.x[id]! - x) + (Position.y[id]! - y) * (Position.y[id]! - y) < reach * reach)
  }

  /** ¿Es tierra de otro, o está a tiro de sus torres? Cuenta con los edificios que recuerda y con las bases que aún no ha visto. */
  private isForeign({ x, y }: Point): boolean {
    const { map, sight, economy } = this.board
    const { player } = this.self
    let theirs = THEIRS
    for (const building of sight.known[player]!.values()) {
      const far = distanceTo(building, x, y)
      const { arma } = BUILDINGS[building.type]
      if (arma && building.done && far < arma.alcance + RESPECT) return true
      theirs = Math.min(theirs, far)
    }
    for (const base of map.bases) {
      if (base.jugador === player || economy.players[base.jugador]!.fallen || sight.ever[player]![base.y * map.size + base.x]) continue
      if (gapBetween(base, { x, y }) < THEIRS) return true
    }
    return theirs < THEIRS && this.camp.buildings.every((building) => distanceTo(building, x, y) > theirs)
  }

  /** Quien tiene al enemigo encima corre al centro, salvo que el peligro esté justo allí. */
  private flee(): void {
    const { self, camp, board } = this
    if (!self.level.cuida || camp.foes.length === 0 || this.isScary(self.base, 9)) return
    const { Position } = board.units.data
    const units = camp.villagers.filter((id) => {
      const at = { x: Position.x[id]!, y: Position.y[id]! }
      return this.isScary(at, FEAR) && gapBetween(at, self.base) > 7
    })
    if (units.length === 0) return
    for (const id of units) this.busy.add(id)
    const { x, y } = this.behind(4.5)
    board.order({ kind: 'move', player: self.player, units, x, y })
  }

  // --- Repartir el trabajo ---

  private assign(): void {
    const { camp, board, hunger, asked } = this
    const { units, economy } = board
    const { Job } = units.data
    const { level } = this.self
    // Lo que falta después de apartar lo importante atrae gente, y lo que sobra la suelta.
    const pull = SHARES[this.me.age]!.map((share, k) => {
      hunger[k]! += (clamp(1 - this.purse[k]! / 350, 0.25, 2.4) - hunger[k]!) * Math.min(1, level.pausa * 0.08)
      return share * hunger[k]!
    })
    const sum = pull.reduce((a, b) => a + b, 0)
    const working = RESOURCES.map(() => 0)
    const idle: number[] = []
    for (const id of camp.villagers) {
      const task = Job.task[id]!
      if (task === Task.Gather) {
        // Al llenarse o agotarse un sitio pasan solos al de al lado, que puede ser de otro.
        if (!this.busy.has(id) && this.isForeign(this.placeOf(Job.target[id]!))) idle.push(id)
        else working[economy.nodes.kind[Job.target[id]!]!]!++
      } else if (task === Task.Farm) working[FOOD]!++
      else if (!task && !this.busy.has(id) && !units.isMoving(id)) idle.push(id)
    }
    const lack = (kind: number) => (pull[kind]! / sum) * camp.villagers.length - working[kind]!
    const byLack = () => RESOURCES.map((_, kind) => kind).filter((kind) => pull[kind]! > 0).sort((a, b) => lack(b) - lack(a) || a - b)

    for (const id of idle) {
      for (const kind of byLack()) {
        if (!this.employ(id, kind)) continue
        working[kind]!++
        break
      }
    }
    // Si en un sitio sobra gente y en otro falta, alguno se cambia: el que menos lleve encima, que lo pierde.
    for (let k = 0; k < level.obras; k++) {
      const [short] = byLack()
      const spare = RESOURCES.map((_, kind) => kind).reduce((most, kind) => (lack(kind) < lack(most) ? kind : most))
      if (lack(short!) < 1.2 || lack(spare) > -1.2) return
      const movable = camp.villagers.filter((id) => !this.busy.has(id) && Job.load[id]! <= 4 && !Job.home[id] && (Job.task[id] === Task.Gather ? economy.nodes.kind[Job.target[id]!] === spare : spare === FOOD && Job.task[id] === Task.Farm))
      if (movable.length === 0) return
      // Antes quien recoge que quien cultiva.
      const burden = (id: number) => Job.load[id]! + (Job.task[id] === Task.Farm ? 10 : 0)
      const moved = movable.reduce((best, id) => (burden(id) < burden(best) ? id : best))
      this.busy.add(moved)
      asked.delete(moved)
      if (!this.employ(moved, short!)) return
      working[spare]!--
      working[short!]!++
    }
  }

  /** Busca trabajo a un aldeano en un recurso. */
  private employ(id: number, kind: number): boolean {
    const { asked, camp, board } = this
    const { player, level } = this.self
    const node = this.source(kind)
    if (node >= 0 && asked.get(id) !== kind) {
      board.order({ kind: 'gather', player, units: [id], node })
      asked.set(id, kind)
      return true
    }
    if (asked.get(id) === kind) asked.delete(id)
    if (kind !== FOOD) return false
    const field = camp.buildings.find(({ id: building, type, done, farmer }) => isWalkable(type) && done && farmer < 0 && !this.busy.has(-building))
    if (field) {
      this.busy.add(-field.id)
      board.order({ kind: 'work', player, units: [id], building: field.id })
      return true
    }
    const waiting = camp.buildings.filter(({ type, done }) => isWalkable(type) && !done).length
    return waiting < 1 + level.obras && this.reserve(BUILDING_COST.cultivo) && this.sow(id)
  }

  /** Prepara un cultivo junto al molino o el centro que menos lleno esté. */
  private sow(id: number): boolean {
    const { camp, board } = this
    const { player } = this.self
    const fields = camp.buildings.filter(({ type }) => isWalkable(type)).map(centerOf)
    const homes = camp.buildings
      .filter(({ id: building, type, done }) => done && accepts(type, FOOD) && (this.postponed.get(`campo${building}`) ?? 0) <= camp.tick)
      .map((building) => {
        const at = centerOf(building)
        return { building, at, full: fields.filter((field) => gapBetween(field, at) < 8).length / (plotsAround(building).length || FIELDS) }
      })
      .filter(({ full, at }) => full < 1 && !this.isScary(at))
      .sort((a, b) => a.full - b.full || a.building.id - b.building.id)
    for (const { building } of homes) {
      const plot = findField(board, player, building)
      if (plot) {
        board.order({ kind: 'build', player, units: [id], type: 'cultivo', ...plot, later: false })
        return true
      }
      // Aquí no caben más, de momento.
      this.postponed.set(`campo${building.id}`, camp.tick + 3 * RETRY * TICKS)
    }
    // Hace falta otro molino, en un sitio despejado.
    BUILDING_COST.cultivo.forEach((amount, k) => (this.purse[k]! += amount))
    if (!camp.buildings.some(({ type, done }) => type === 'molino' && !done) && this.reserve(BUILDING_COST.molino)) this.raise('molino', this.behind(9), { from: 0, to: 24, open: 0.7 }, 1, FOOD)
    return false
  }

  private placeOf(node: number): Point {
    const { nodes } = this.board.economy
    return { x: nodes.x[node]! + 0.5, y: nodes.y[node]! + 0.5 }
  }

  /** El mejor sitio conocido del que sacar un recurso, o -1. Se busca una vez por decisión. */
  private source(kind: number): number {
    const known = this.sources.get(kind)
    if (known !== undefined) return known
    const { economy, sight, map } = this.board
    const { nodes } = economy
    const { base, player } = this.self
    const stores = this.camp.buildings.filter(({ type }) => accepts(type, kind))
    const others = map.bases.filter(({ jugador }) => jugador !== player && !economy.players[jugador]!.fallen)
    const reach = kind === FOOD ? FAR_FOOD : FAR
    const ever = sight.ever[player]!
    let best = -1
    let least = Infinity
    for (let node = 0; node < nodes.count; node++) {
      if (nodes.kind[node] !== kind || !nodes.left[node] || !ever[nodes.cellOf(node)]) continue
      const at = this.placeOf(node)
      const far = gapBetween(at, base)
      if (far > reach || far >= least) continue
      let walk = 12
      for (const store of stores) walk = Math.min(walk, distanceTo(store, at.x, at.y))
      let cost = far + walk * 1.5
      // Un árbol suelto no compensa.
      if (kind === WOOD) cost += Math.max(0, 6 - this.company(node, map.size)) * 1.5
      if (others.some((other) => gapBetween(at, other) < far)) cost += ABROAD
      if (cost >= least || this.isScary(at) || this.isForeign(at)) continue
      least = cost
      best = node
    }
    this.sources.set(kind, best)
    return best
  }

  /** Cuántos recursos iguales tiene alrededor. */
  private company(node: number, size: number): number {
    const { nodes } = this.board.economy
    let count = 0
    for (let y = Math.max(0, nodes.y[node]! - 2); y <= Math.min(size - 1, nodes.y[node]! + 2); y++) {
      for (let x = Math.max(0, nodes.x[node]! - 2); x <= Math.min(size - 1, nodes.x[node]! + 2); x++) {
        const other = nodes.find(y * size + x)
        if (other >= 0 && nodes.kind[other] === nodes.kind[node]) count++
      }
    }
    return count - 1
  }
}
