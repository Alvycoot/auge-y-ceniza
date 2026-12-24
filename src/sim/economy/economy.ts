import type { CivId } from '../civs.ts'
import type { Report } from '../events.ts'
import type { Ground } from '../ground.ts'
import type { GameMap } from '../map/types.ts'
import type { Movement } from '../movement.ts'
import { BUILT } from '../paths/walk-grid.ts'
import { Task, UNIT_STATS, UNIT_TYPES, type Units, type UnitType } from '../units.ts'
import { Buildings, centerOf, isDamaged, type Building, type Rally } from './buildings.ts'
import { Nodes } from './nodes.ts'
import { checkSite, type Site } from './placement.ts'
import { ADVANCE, AGES, AGE_COST, type Bag, BUILDINGS, BUILDING_COST, BUILDING_TYPES, isWalkable, MAX_POPULATION, MAX_QUEUE, queueTicks, UNIT_COST, VILLAGER, type BuildingType } from './rules.ts'
import { canPay, createPlayer, pay, refund, shareOf, type Player } from './treasury.ts'
import { Workers } from './workers.ts'

export type EconomyCommand =
  /** Recoger un recurso. */
  | { kind: 'gather'; player: number; units: number[]; node: number }
  /** Trabajar en un edificio: levantarlo, repararlo, cultivarlo o dejar en él la carga. */
  | { kind: 'work'; player: number; units: number[]; building: number }
  /** Empezar una obra con la esquina noroeste en esa casilla. Con `later`, quien ya esté en otra la acaba antes. */
  | { kind: 'build'; player: number; units: number[]; type: BuildingType; x: number; y: number; later: boolean }
  | { kind: 'train'; player: number; building: number; unit: UnitType }
  | { kind: 'advance'; player: number; building: number }
  /** Quitar algo de la cola y recuperar lo pagado. */
  | { kind: 'cancel'; player: number; building: number; slot: number }
  /** Decidir adónde van las unidades que salgan de un edificio. */
  | { kind: 'rally'; player: number; building: number; x: number; y: number }
  | { kind: 'demolish'; player: number; building: number }

/** Por qué no se puede pedir algo. */
export type Refusal = 'edad' | 'recursos' | 'cola' | 'ya'

/** Las ventajas de cada bando no se guardan: salen de su civilización. */
export interface SavedEconomy {
  players: Omit<Player, 'traits'>[]
  buildings: ReturnType<Buildings['save']>
  nodes: ReturnType<Nodes['save']>
}

/** La cola de un edificio, o una copia para saber cómo quedaría. */
type Line = Pick<Building, 'type' | 'player' | 'queue'>

/** Casillas al sur de un edificio adonde van las unidades nuevas si no se ha marcado otro destino. */
const DOOR = 1.7

/** Recursos, edificios, aldeanos y entrenamiento. */
export class Economy {
  readonly nodes: Nodes
  readonly buildings: Buildings
  readonly players: Player[]
  private readonly map: GameMap
  private readonly units: Units
  private readonly ground: Ground
  private readonly workers: Workers
  /** Manda a unas unidades a un punto, cada una a su hueco. */
  private readonly march: (ids: number[], x: number, y: number) => void
  private readonly onClosed: () => void
  /** ¿Ha visto un bando alguna vez todo ese terreno? */
  private readonly explored: (player: number, x: number, y: number, side: number) => boolean
  private readonly report: Report

  /** `civs` dice la civilización de cada bando; los que no salgan juegan sin ventajas. */
  constructor(
    map: GameMap,
    civs: readonly (CivId | null)[],
    { units, movement, ground }: { units: Units; movement: Movement; ground: Ground },
    { march, onClosed, explored, report }: { march(ids: number[], x: number, y: number): void; onClosed(): void; explored(player: number, x: number, y: number, side: number): boolean; report: Report },
  ) {
    this.map = map
    this.units = units
    this.ground = ground
    this.march = march
    this.onClosed = onClosed
    this.explored = explored
    this.report = report
    this.nodes = new Nodes(map)
    this.buildings = new Buildings(map.size)
    this.players = map.bases.map((_, player) => createPlayer(civs[player]))
    this.workers = new Workers({ units, movement, ground, nodes: this.nodes, buildings: this.buildings, players: this.players }, {
      onStart: (site) => this.raise(site),
      onBuilt: (building) => this.finish(building),
      report,
    })
  }

  // --- Consultas: sirven también a los paneles, para avisar antes de dar la orden ---

  site(player: number, type: BuildingType, x: number, y: number): Site {
    const site = checkSite(this.map, this.ground, this.buildings, type, x, y)
    return site.problem !== 'fuera' && !this.explored(player, x, y, BUILDINGS[type].lado) ? { problem: 'oculto' } : site
  }

  /** Por qué no se puede construir algo, sin mirar todavía dónde. */
  refusesBuilding(player: number, type: BuildingType, mine = this.players[player]!): Refusal | null {
    if (BUILDINGS[type].edad > mine.age) return 'edad'
    return canPay(mine, BUILDING_COST[type]) ? null : 'recursos'
  }

  refusesTraining(player: number, { queue }: Line, unit: number, mine = this.players[player]!): Refusal | null {
    if (UNIT_STATS[unit]!.edad > mine.age) return 'edad'
    if (queue.length >= MAX_QUEUE) return 'cola'
    return canPay(mine, UNIT_COST[unit]!) ? null : 'recursos'
  }

  refusesAdvance(player: number, { queue }: Line, mine = this.players[player]!): Refusal | null {
    if (mine.advancing || mine.age + 1 >= AGES.length) return 'ya'
    if (queue.length >= MAX_QUEUE) return 'cola'
    return canPay(mine, AGE_COST[mine.age + 1]!) ? null : 'recursos'
  }

  /**
   * Cómo quedarán las reservas y las colas de un bando cuando se cumplan unas órdenes que esperan.
   * Con el tiempo parado se van juntando, y así se ve al momento lo que cuestan.
   */
  foresee(player: number, commands: readonly EconomyCommand[]): { mine: Player; queues: ReadonlyMap<number, readonly number[]> } {
    const now = this.players[player]!
    const mine = { ...now, stock: [...now.stock] }
    const queues = new Map<number, number[]>()
    for (const command of commands) {
      if (command.kind === 'build' && !this.refusesBuilding(player, command.type, mine)) pay(mine, BUILDING_COST[command.type])
      if (command.kind !== 'train' && command.kind !== 'advance' && command.kind !== 'cancel') continue
      const building = this.buildings.get(command.building)
      if (building?.player !== player || !building.done) continue
      const line = { type: building.type, player, queue: queues.get(building.id) ?? [...building.queue] }
      queues.set(building.id, line.queue)
      if (command.kind === 'train') this.train(line, UNIT_TYPES.indexOf(command.unit), mine)
      else if (command.kind === 'advance') this.advance(line, mine)
      else this.drop(line, command.slot, mine)
    }
    return { mine, queues }
  }

  // --- Órdenes ---

  /** Pone un edificio ya terminado: el centro urbano con el que se empieza. */
  found(type: BuildingType, player: number, x: number, y: number): Building {
    const building = this.buildings.add(type, player, x, y)
    this.raise(building)
    building.work = building.effort
    building.health = building.strength
    building.done = true
    if (BUILDINGS[type].avanza) this.players[player]!.seated = true
    this.countPeople()
    return building
  }

  obey(command: EconomyCommand): void {
    const { player } = command
    if ('units' in command) {
      const ids = this.units.owned(command.units, player)
      if (command.kind === 'gather') this.gather(ids, command.node)
      else if (command.kind === 'work') this.workAt(ids, this.buildings.get(command.building))
      else this.build(player, ids, command.type, command.x, command.y, command.later)
      return
    }
    const building = this.buildings.get(command.building)
    if (building?.player !== player) return
    if (command.kind === 'demolish') return this.demolish(building)
    if (!building.done) return
    if (command.kind === 'train') this.train(building, UNIT_TYPES.indexOf(command.unit))
    else if (command.kind === 'advance') this.advance(building)
    else if (command.kind === 'cancel') this.cancel(building, command.slot)
    else building.rally = this.rallyAt(player, command.x, command.y)
  }

  /** Olvida el trabajo de una unidad que recibe otra orden. */
  dismiss(id: number): void {
    if (this.units.data.Job.task[id]) this.workers.dismiss(id)
  }

  /** Olvida a una unidad que ya no está. Su número se reutiliza: no puede quedar encargada de nada. */
  forget(id: number): void {
    this.dismiss(id)
    for (const building of this.buildings.all) if (building.crew.includes(id)) building.crew = building.crew.filter((other) => other !== id)
  }

  private gather(ids: number[], node: number): void {
    if (!this.nodes.has(node)) return
    const { villagers, others } = this.split(ids)
    const spare = [...others, ...this.workers.gather(villagers, node)]
    // Quien no cabe espera junto a los que sí: el recurso puede tener sitio libre por detrás, pero lejísimos.
    const { Job } = this.units.data
    const placed = villagers.find((id) => Job.task[id] === Task.Gather)
    this.sendNear(spare, placed === undefined ? this.nodes.x[node]! + 0.5 : Job.x[placed]!, placed === undefined ? this.nodes.y[node]! + 0.5 : Job.y[placed]!)
  }

  private workAt(ids: number[], building: Building | undefined): void {
    if (!building) return
    const { villagers, others } = this.split(ids)
    const mine = building.player === this.units.data.Unit.player[ids[0]!]
    let spare = villagers
    if (mine && (!building.done || isDamaged(building))) spare = this.workers.build(villagers, building)
    else if (mine && isWalkable(building.type)) spare = this.workers.farm(villagers, building)
    else if (mine) spare = this.workers.deliver(villagers, building)
    const { x, y } = centerOf(building)
    this.sendNear([...others, ...spare], x, y)
  }

  private sendNear(ids: number[], x: number, y: number): void {
    if (ids.length === 0) return
    for (const id of ids) this.dismiss(id)
    this.march(ids, x, y)
  }

  private build(player: number, ids: number[], type: BuildingType, x: number, y: number, later: boolean): void {
    if (this.refusesBuilding(player, type)) return
    const { villagers } = this.split(ids)
    if (villagers.length === 0) return
    const site = this.site(player, type, x, y)
    if (site.problem !== null) return
    pay(this.players[player]!, BUILDING_COST[type])
    const building = this.buildings.add(type, player, x, y, site.pockets)
    const { task } = this.units.data.Job
    building.crew = later ? villagers.filter((id) => task[id] === Task.Build) : []
    const free = villagers.filter((id) => !building.crew.includes(id))
    this.sendNear(this.workers.build(free, building), x + building.side / 2, y + building.side / 2)
  }

  private train(line: Line, unit: number, mine = this.players[line.player]!): void {
    if (!mine.traits.trains[line.type].includes(unit) || this.refusesTraining(line.player, line, unit, mine)) return
    pay(mine, UNIT_COST[unit]!)
    line.queue.push(unit)
  }

  private advance(line: Line, mine = this.players[line.player]!): void {
    if (!BUILDINGS[line.type].avanza || this.refusesAdvance(line.player, line, mine)) return
    pay(mine, AGE_COST[mine.age + 1]!)
    mine.advancing = true
    line.queue.push(ADVANCE)
  }

  /** Quita algo de una cola y devuelve lo que se pagó. ¿Había algo? */
  private drop({ player, queue }: Line, slot: number, mine = this.players[player]!): boolean {
    const item = queue[slot]
    if (item === undefined) return false
    refund(mine, item === ADVANCE ? AGE_COST[mine.age + 1]! : UNIT_COST[item]!)
    if (item === ADVANCE) mine.advancing = false
    queue.splice(slot, 1)
    return true
  }

  private cancel(building: Building, slot: number): void {
    if (!this.drop(building, slot) || slot > 0) return
    building.spent = 0
    building.started = false
  }

  private rallyAt(player: number, x: number, y: number): Rally | null {
    if (!this.ground.inside(x, y)) return null
    const cell = this.ground.cellAt(x, y)
    const target = this.buildings.at(cell)
    return { x, y, node: this.nodes.find(cell), building: target?.player === player ? target.id : 0 }
  }

  /** Derriba un edificio propio. De una obra se recupera lo que aún no se había gastado. */
  private demolish(building: Building): void {
    if (!building.done) refund(this.players[building.player]!, shareOf(BUILDING_COST[building.type], 1 - building.work / building.effort))
    this.raze(building, -1)
  }

  /** Un edificio cambia de bando. Quien trabajara en él lo deja. */
  hand(building: Building, player: number): void {
    while (building.queue.length) this.cancel(building, building.queue.length - 1)
    const { Job, Unit } = this.units.data
    for (const id of this.units.all) if (Unit.player[id] === building.player && (Job.home[id] === building.id || (Job.task[id] !== Task.Gather && Job.target[id] === building.id))) this.dismiss(id)
    Object.assign(building, { player, crew: [], farmer: -1, rally: null })
    this.buildings.version++
    if (building.done && BUILDINGS[building.type].avanza) this.players[player]!.seated = true
    this.countPeople()
  }

  /** Cae un edificio. Lo que tuviera en cola se devuelve. `from` es quien lo derriba, o -1. */
  raze(building: Building, from: number): void {
    const { id, type, player, done } = building
    while (building.queue.length) this.cancel(building, building.queue.length - 1)
    let loot: Bag | null = null
    if (from >= 0 && done) {
      const winner = this.players[from]!
      this.players[player]!.tally.ruined++
      winner.tally.razed++
      if (winner.traits.loot > 0) {
        loot = shareOf(BUILDING_COST[type], winner.traits.loot)
        refund(winner, loot)
      }
    }
    this.report({ kind: 'razed', player, from, building: id, type, ...centerOf(building), done, loot })
    this.buildings.remove(building)
    if (building.solid && !isWalkable(building.type)) this.ground.change(this.buildings.cells(building), 0)
    this.countPeople()
  }

  // --- Cada paso ---

  step(tick: number): void {
    this.countPeople()
    this.workers.step(tick)
    for (const building of this.buildings.all) if (building.queue.length) this.produce(building)
  }

  /** Habitantes de cada bando y sitio que hay para ellos. */
  private countPeople(): void {
    for (const player of this.players) player.population = player.room = 0
    const { type, player } = this.units.data.Unit
    for (const id of this.units.all) {
      const mine = this.players[player[id]!]
      if (mine) mine.population += UNIT_STATS[type[id]!]!.plazas
    }
    for (const building of this.buildings.all) {
      const mine = this.players[building.player]!
      if (building.done) mine.room = Math.min(MAX_POPULATION, mine.room + (BUILDINGS[building.type].plazas ?? 0))
      if (building.started && building.queue[0] !== ADVANCE) mine.population += UNIT_STATS[building.queue[0]!]!.plazas
    }
  }

  private produce(building: Building): void {
    const item = building.queue[0]!
    const mine = this.players[building.player]!
    if (!building.started) {
      if (item !== ADVANCE) {
        const { plazas } = UNIT_STATS[item]!
        if (mine.population + plazas > mine.room) {
          // Un aviso cada diez segundos mientras no haya sitio.
          if (building.spent++ % 200 === 0) this.report({ kind: 'full', player: building.player })
          return
        }
        mine.population += plazas
      }
      building.started = true
      building.spent = 0
    }
    if (++building.spent < queueTicks(item, mine.age)) return
    if (item === ADVANCE) {
      mine.age++
      mine.advancing = false
      this.report({ kind: 'aged', player: building.player, age: mine.age })
    } else if (!this.release(building, item)) return
    building.queue.shift()
    building.spent = 0
    building.started = false
  }

  /** Sale una unidad nueva por la puerta más cercana a su destino. */
  private release(building: Building, unit: number): boolean {
    const { x, y } = centerOf(building)
    const { size } = this.ground
    const goal = building.rally ?? { x, y: building.y + building.side + DOOR, node: -1, building: 0 }
    const { Position } = this.units.data
    let door = -1
    let least = Infinity
    for (const cell of this.buildings.ring(building)) {
      if (this.ground.grid.blocked[cell]) continue
      const cx = (cell % size) + 0.5
      const cy = Math.floor(cell / size) + 0.5
      let cost = Math.sqrt((goal.x - cx) * (goal.x - cx) + (goal.y - cy) * (goal.y - cy))
      // Si puede ser, por una que no tape nadie.
      if (this.units.all.some((id) => Math.abs(Position.x[id]! - cx) < 0.6 && Math.abs(Position.y[id]! - cy) < 0.6)) cost += building.side
      if (cost >= least) continue
      least = cost
      door = cell
    }
    // Rodeado del todo: espera a que haya una salida.
    if (door < 0) return false
    const px = (door % size) + 0.5
    const py = Math.floor(door / size) + 0.5
    const far = Math.sqrt((px - x) * (px - x) + (py - y) * (py - y))
    const type = UNIT_TYPES[unit]!
    const id = this.units.add(type, building.player, px, py, (px - x) / far, (py - y) / far)
    this.players[building.player]!.tally.trained++
    this.report({ kind: 'trained', player: building.player, unit: type, x: px, y: py })
    const target = goal.building ? this.buildings.get(goal.building) : undefined
    if (unit === VILLAGER && goal.node >= 0) {
      // Si ya se agotó, busca otro cerca.
      if (this.workers.gather([id], goal.node).length === 0) return true
    } else if (unit === VILLAGER && target) {
      this.workAt([id], target)
      return true
    }
    this.march([id], goal.x, goal.y)
    return true
  }

  /** Empieza una obra: cierra el suelo y saca a quien esté encima. */
  private raise(building: Building): void {
    building.solid = true
    this.buildings.version++
    if (isWalkable(building.type)) return
    const cells = this.buildings.cells(building)
    this.ground.change(cells, BUILT)
    this.onClosed()
    this.workers.closed(cells)
    const { Post, Job } = this.units.data
    const inside = new Set(cells)
    for (const id of this.units.all) {
      // Los aldeanos con trabajo ya se las arreglan solos.
      if (!Job.task[id] && inside.has(this.ground.cellAt(Post.x[id]!, Post.y[id]!))) this.march([id], Post.x[id]!, Post.y[id]!)
    }
  }

  private finish(building: Building): void {
    const { type, player } = building
    building.done = true
    this.buildings.version++
    this.players[player]!.tally.built++
    if (BUILDINGS[type].avanza) this.players[player]!.seated = true
    this.countPeople()
    this.report({ kind: 'built', player, building: type, ...centerOf(building) })
  }

  private split(ids: readonly number[]): { villagers: number[]; others: number[] } {
    const { type } = this.units.data.Unit
    return { villagers: ids.filter((id) => type[id] === VILLAGER), others: ids.filter((id) => type[id] !== VILLAGER) }
  }

  // --- Guardar ---

  save(): SavedEconomy {
    return { players: this.players.map(({ traits: _traits, ...rest }) => structuredClone(rest)), buildings: this.buildings.save(), nodes: this.nodes.save() }
  }

  /** Solo vale recién creada, con las unidades ya cargadas. */
  load({ players, buildings, nodes }: SavedEconomy, tick: number): void {
    for (const [player, saved] of players.entries()) Object.assign(this.players[player]!, structuredClone(saved))
    this.nodes.load(nodes)
    this.buildings.load(buildings)
    // Se abre lo que dejaron libre las talas y se cierra lo que ocupan los edificios.
    const opened = nodes.gone.map((node) => this.nodes.cellOf(node))
    const closed = [...this.buildings.all].filter(({ solid, type }) => solid && !isWalkable(type)).flatMap((building) => this.buildings.cells(building))
    if (opened.length) this.ground.change(opened, 0)
    if (closed.length) this.ground.change(closed, BUILT)
    this.workers.load(tick)
  }

  /** Números que resumen el estado, para comparar dos partidas. */
  *summary(): Iterable<number> {
    for (const { stock, age, advancing } of this.players) yield* [...stock, age, advancing ? 1 : 0]
    for (const { id, type, player, x, y, work, health, patch, rest, done, solid, queue, spent, farmer } of this.buildings.all) yield* [id, BUILDING_TYPES.indexOf(type), player, x, y, work, health, patch, rest, done ? 1 : 0, solid ? 1 : 0, spent, farmer, ...queue]
    for (const node of this.nodes.gone) yield node
    const { task, target, busy, kind, load, work } = this.units.data.Job
    for (const id of this.units.all) if (task[id] || load[id]) yield* [id, task[id]!, target[id]!, busy[id]!, kind[id]!, load[id]!, work[id]!]
  }
}
