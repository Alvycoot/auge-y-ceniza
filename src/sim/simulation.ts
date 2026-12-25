import type { Difficulty } from './ai/levels.ts'
import { Rival } from './ai/rival.ts'
import { Chains, type Errand, type Party, type Squad, type Step } from './chains.ts'
import type { CivId } from './civs.ts'
import { Combat, type Order } from './combat/combat.ts'
import { centerOf, cornerOf, isDamaged, seatOf, type Building } from './economy/buildings.ts'
import { Economy, type EconomyCommand, type SavedEconomy } from './economy/economy.ts'
import { BUILDINGS, SCOUT, START, VILLAGER, type BuildingType } from './economy/rules.ts'
import type { GameEvent } from './events.ts'
import { Explorers, type Mood } from './explorers.ts'
import { arrange, type Member } from './formation.ts'
import { Ground } from './ground.ts'
import { Suelo, type Base, type GameMap } from './map/types.ts'
import type { MissionRules } from './missions/mission.ts'
import { Script } from './missions/script.ts'
import { Movement, SLIM } from './movement.ts'
import { Routes, type SavedRoutes } from './paths/routes.ts'
import type { PathSource } from './paths/service.ts'
import { clearLine, type WalkGrid } from './paths/walk-grid.ts'
import { Sight } from './sight.ts'
import { ARMED, Stance, Task, UNIT_STATS, UNIT_TYPES, Units, type SavedUnits, type UnitType } from './units.ts'

export { TICKS } from './ticks.ts'

/** Una orden para unas unidades. Con `later`, quien tenga otra a medias la acaba antes; si no, olvida todas las que tuviera. */
interface ToUnits {
  player: number
  units: number[]
  later?: boolean
}

export type UnitCommand =
  /** Ir a un sitio sin pararse a pelear. */
  | (ToUnits & { kind: 'move'; x: number; y: number })
  /** Ir a un sitio atacando lo que se encuentre por el camino. */
  | (ToUnits & { kind: 'assault'; x: number; y: number })
  /** Atacar a una unidad, o a un edificio si el número es negativo. */
  | (ToUnits & { kind: 'attack'; foe: number })
  /** Recoger un recurso. */
  | (ToUnits & { kind: 'gather'; node: number })
  /** Trabajar en un edificio: levantarlo, repararlo, cultivarlo o dejar en él la carga. */
  | (ToUnits & { kind: 'work'; building: number })
  /** Poner una obra con la esquina noroeste en esa casilla, y levantarla. */
  | (ToUnits & { kind: 'build'; type: BuildingType; x: number; y: number })
  /** Recorrer el mapa por su cuenta. Solo lo hacen los exploradores. */
  | (ToUnits & { kind: 'explore' })
  /** Dejar lo que se esté haciendo y olvidar lo demás. */
  | { kind: 'stop'; player: number; units: number[] }

/** Lo único que puede cambiar una partida desde fuera. */
export type Command =
  | UnitCommand
  | EconomyCommand
  /** Quien juega ha hecho en la pantalla algo que esperaba la misión. */
  | { kind: 'signal'; player: number; what: string }

/** ¿Es una orden de las que se pagan o cambian lo que hay en una cola? */
const isDeal = (command: Command) => command.kind === 'build' || command.kind === 'train' || command.kind === 'advance' || command.kind === 'cancel'
const isForUnits = (command: Command): command is UnitCommand => 'units' in command

/** El número de un edificio encargado que aún no se ha puesto. */
const PLANNED = 0
/** El encargo de trabajar en un edificio. */
const workOn = ({ id, x, y, side, done }: Pick<Building, 'id' | 'x' | 'y' | 'side' | 'done'>) => ({ kind: 'work', building: id, site: !done, ...centerOf({ x, y, side }), side }) as const

/** Ancho máximo con el que un grupo rodea un obstáculo, en casillas. */
const WIDEST = 14

/** A partir de cuántas unidades sin el destino a la vista compensa un mapa de flechas para todas. */
const FIELD_FROM = 5

/** Casillas alrededor de su base que cada bando conoce al empezar. */
const HOMELAND = 21
/** Dónde esperan los aldeanos y el explorador con los que se empieza, en casillas desde el medio del centro urbano, y hacia dónde miran. */
const CROWD = { x: 0, y: 4.6, face: { x: 0, y: 1 } }
/** De lado, que es como mejor se le reconoce. */
const LOOKOUT = { x: 4.4, y: 4.6, face: { x: 1, y: 0 } }

export interface Rules {
  /** Con niebla, cada bando solo ve lo que tienen cerca los suyos. */
  fog?: boolean
  /** Bandos que juegan solos y lo bien que lo hacen. */
  rivals?: Readonly<Record<number, Difficulty>>
  /** Civilización de cada bando. Quien no tenga juega sin ventajas ni unidad propia. */
  civs?: readonly (CivId | null)[]
  /** Misión de la campaña: su guion coloca lo que hay al empezar y decide quién gana. */
  mission?: MissionRules | null
}

/** Todo lo que hace falta para seguir una partida en otro momento, además del mapa y las reglas con las que empezó. */
export interface SavedSimulation {
  tick: number
  winner: number
  groups: number
  /** Órdenes que se cumplirán en el paso siguiente. */
  commands: Command[]
  units: SavedUnits
  economy: SavedEconomy
  routes: SavedRoutes
  sight: ReturnType<Sight['save']>
  combat: ReturnType<Combat['save']>
  rivals: ReturnType<Rival['save']>[]
  /** Las órdenes en fila. Las partidas de antes de que las hubiera no lo llevan. */
  chains?: Squad[]
  /** Quienes exploran por su cuenta. Las de antes, tampoco. */
  explorers?: ReturnType<Explorers['save']>
  /** El de la misión, si es una. */
  script?: ReturnType<Script['save']>
}

/**
 * La partida. Avanza a pasos fijos y no sabe nada del dibujo: con el mismo mapa y las
 * mismas órdenes en los mismos pasos, el resultado es idéntico en cualquier equipo.
 */
export class Simulation {
  readonly map: GameMap
  readonly grid: WalkGrid
  readonly units = new Units()
  readonly economy: Economy
  readonly sight: Sight
  readonly combat: Combat
  /** Lo ocurrido en el último paso. */
  events: GameEvent[] = []
  /** El bando que ha ganado, o -1 mientras se siga jugando. */
  winner = -1
  tick = 0
  /** El guion, si se juega una misión. */
  readonly script: Script | null
  private readonly ground: Ground
  private readonly routes: Routes
  private readonly movement: Movement
  private readonly chains: Chains
  private readonly explorers: Explorers
  private readonly rivals: Rival[]
  private commands: Command[] = []
  private groups = 0

  /** `paths` recibe la rejilla ya preparada, porque quizá tenga que mandarla a otro hilo. */
  constructor(map: GameMap, paths: (grid: WalkGrid) => PathSource, { fog = false, rivals = {}, civs = [], mission = null }: Rules = {}) {
    this.map = map
    this.ground = new Ground(map, paths)
    this.grid = this.ground.grid
    this.routes = new Routes(this.ground.paths)
    const ford = Uint8Array.from(map.ground, (ground) => (ground === Suelo.Vado ? 1 : 0))
    this.movement = new Movement(this.units, this.grid, ford, this.routes)
    const { units, movement, ground, routes } = this
    const report = (event: GameEvent) => void this.events.push(event)
    this.chains = new Chains(units, {
      begin: (player, ids, step, crowd) => this.start(player, ids, step, crowd),
      stands: (player, step) => this.stands(player, step),
      current: (id) => this.siteOf(id),
      hasExplored: (id) => this.explorers.isDone(id, this.tick),
      onEnd: (ids) => this.economy.resume(ids),
    })
    this.economy = new Economy(map, civs, { units, movement, ground }, {
      march: (ids, x, y) => void this.move(ids, x, y),
      hasNext: (id) => this.chains.hasNext(id),
      onClosed: () => {
        routes.renewFields(this.tick)
        movement.rethink(this.tick)
      },
      explored: (player, x, y, side) => this.sight.hasExplored(player, x, y, side),
      report,
    })
    const { buildings, players } = this.economy
    this.sight = new Sight(map.size, players.length, units, buildings, fog)
    this.combat = new Combat({ units, movement, ground, buildings, players, sight: this.sight, routes }, {
      onDeath: (id, from) => this.kill(id, from),
      onRazed: (building, from) => this.economy.raze(building, from),
      report,
    })
    this.explorers = new Explorers({ map, units, players, sight: this.sight, ground, movement, routes, report })
    const board = { map, units, economy: this.economy, sight: this.sight, ground, order: (command: Command) => this.order(command), isLed: (id: number) => this.script?.leads(id) ?? false, moodOf: (id: number) => this.moodOf(id) }
    this.rivals = Object.entries(rivals).map(([player, difficulty]) => new Rival(board, Number(player), difficulty))
    this.script = mission && new Script({
      ...board,
      spawn: (player, types, x, y, face) => this.spawn(player, types, x, y, face),
      found: (type, player, x, y) => this.economy.found(type, player, x, y).id,
      hand: (ids, given, player) => this.hand(ids, given, player),
      report,
    }, mission)
  }

  /** Todos miran a su alrededor, y conocen ya la zona de su base. Hay que llamarlo cuando está todo colocado. */
  begin(): void {
    this.script?.begin()
    for (const { jugador, x, y } of this.map.bases) this.sight.scout(jugador, x, y, HOMELAND)
    for (const player of this.economy.players.keys()) this.sight.look(player)
  }

  /** Todos empiezan igual, salvo en una misión: un centro urbano, unos aldeanos y un explorador. */
  settle(base: Base): void {
    const { jugador, x, y } = base
    const { x: middle } = centerOf(seatOf(base))
    const people = (type: UnitType, count: number, spot: typeof CROWD) => this.spawn(jugador, Array.from({ length: count }, () => type), middle + spot.x, y + spot.y, spot.face)
    this.found('centro', jugador, x, y)
    people('aldeano', START.aldeanos, CROWD)
    people('explorador', START.exploradores, LOOKOUT)
  }

  /** Coloca un grupo formado alrededor de un punto. Devuelve sus números. */
  spawn(player: number, types: readonly UnitType[], x: number, y: number, face = { x: 0, y: 1 }): number[] {
    const { ground } = this
    const goal = ground.nearest(x, y, ground.regionAt(x, y))
    if (goal < 0) return []
    const target = ground.isFree(x, y) ? { x, y } : this.middleOf(goal)
    const members = types.map((type, id) => ({ id, type: UNIT_TYPES.indexOf(type), x: target.x, y: target.y }))
    const others = this.units.all.slice()
    return arrange(this.grid, goal, target, face, members, this.occupied(others))
      .sort((a, b) => a.id - b.id)
      .map((spot) => this.units.add(types[spot.id]!, player, spot.x, spot.y, face.x, face.y))
  }

  /** Pone un edificio terminado con el centro en una casilla. */
  found(type: BuildingType, player: number, x: number, y: number): number {
    const corner = cornerOf(type, x, y)
    return this.economy.found(type, player, corner.x, corner.y).id
  }

  remove(id: number): void {
    this.retire(id)
    this.combat.forget(new Set([id]))
  }

  /** Unas unidades y unos edificios cambian de bando: dejan lo que estuvieran haciendo, y nadie sigue atacándolos. */
  private hand(ids: readonly number[], buildings: readonly Building[], player: number): void {
    const { player: owner } = this.units.data.Unit
    this.chains.drop(ids)
    for (const id of ids) {
      this.economy.dismiss(id)
      this.movement.halt(id)
      this.combat.assign(id, Stance.Guard)
      owner[id] = player
    }
    for (const building of buildings) {
      this.economy.hand(building, player)
      this.sight.known[player]!.delete(building.id)
    }
    this.combat.forget(new Set([...ids, ...buildings.map(({ id }) => -id)]))
  }

  private retire(id: number): void {
    this.chains.forget(id)
    this.explorers.forget(id)
    this.economy.dismiss(id)
    this.movement.dropRoute(id)
    this.units.remove(id)
  }

  /** Cae una unidad, por `from` o porque se retira su bando. Quien llama se encarga de que nadie siga apuntando a ella. */
  private kill(id: number, from: number): void {
    const { Unit, Position, Heading } = this.units.data
    const { players } = this.economy
    const player = Unit.player[id]!
    this.events.push({ kind: 'died', player, from, unit: id, type: Unit.type[id]!, x: Position.x[id]!, y: Position.y[id]!, faceX: Heading.x[id]!, faceY: Heading.y[id]! })
    if (from >= 0) {
      if (players[player]) players[player].tally.lost++
      if (players[from]) players[from].tally.killed++
    }
    // En este mismo paso alguien puede querer reponerla.
    if (players[player]) players[player].count[Unit.type[id]!]!--
    this.retire(id)
  }

  /** La orden se cumple al empezar el paso siguiente. */
  order(command: Command): void {
    this.commands.push(command)
  }

  /** Cuántas órdenes esperan al paso siguiente. Con el tiempo parado se van juntando. */
  get queued(): number {
    return this.commands.length
  }

  /** De las que esperan, las que ha dado un bando. */
  waiting(player: number): number {
    return this.commands.filter((command) => command.player === player && command.kind !== 'signal').length
  }

  /** Cómo le quedarán las reservas y las colas a un bando cuando se cumpla lo que ha mandado, o `null` si no espera nada. */
  foresee(player: number): ReturnType<Economy['foresee']> | null {
    const deals = this.commands.filter(isDeal).filter((command) => command.player === player)
    return deals.length > 0 ? this.economy.foresee(player, deals) : null
  }

  /** Los edificios que ha encargado un bando y aún no se han empezado: con el tiempo parado se van juntando. */
  planned(player: number): Extract<Command, { kind: 'build' }>[] {
    return this.commands.flatMap((command) => (command.kind === 'build' && command.player === player ? [command] : []))
  }

  /** Los grupos en los que están unas unidades, con lo que tienen por delante. Cuentan ya las órdenes que esperan, y no las obras que haya acabado otro. */
  squadsOf(ids: readonly number[]): Squad[] {
    return this.foreseen(ids).map((squad) => ({ ...squad, pending: squad.pending.filter((step) => step.kind !== 'work' || step.building === PLANNED || this.stands(squad.player, step)) }))
  }

  /** Qué hace una unidad que explora por su cuenta, o `null` si no lo hace. */
  moodOf(id: number): Mood | null {
    return this.explorers.moodOf(id)
  }

  /** Por dónde piensa ir una que explora por su cuenta. */
  wayOf(id: number): { x: number; y: number }[] {
    return this.explorers.wayOf(id)
  }

  private foreseen(ids: readonly number[]): Squad[] {
    const waiting = this.commands.filter(isForUnits)
    if (waiting.length === 0) return this.chains.of(ids)
    // Se apuntan en una copia, donde no se cumple nada.
    const plan = new Chains(this.units, {
      begin: (_player, members, { x, y }) => [{ ids: members, x, y, radius: 0 }],
      stands: () => true,
      current: (id) => this.siteOf(id),
      hasExplored: () => false,
      onEnd: () => {},
    })
    plan.load(this.chains.of(ids))
    for (const command of waiting) {
      const takers = this.takersOf(command)
      const step = this.stepOf(command)
      if (command.kind === 'stop') plan.drop(takers)
      else if (step) plan.order(command.player, takers, step, command.later)
    }
    return plan.of(ids)
  }

  /** ¿Se puede dar el paso siguiente, o falta alguna ruta por llegar? */
  get ready(): boolean {
    return this.routes.ready(this.tick + 1)
  }

  step(): void {
    this.tick++
    this.events = []
    this.units.copyToPrevious()
    this.routes.collect(this.tick)
    const commands = this.commands
    this.commands = []
    for (const command of commands) this.obey(command)
    this.chains.step(this.tick)
    this.explorers.step(this.tick, this.chains.explorers)
    this.economy.step(this.tick)
    this.combat.step(this.tick)
    this.movement.step(this.tick)
    this.sight.step(this.tick)
    this.judge()
    this.script?.step(this.tick, this.events)
    if (this.winner < 0 && this.script?.outcome) this.crown(this.script.outcome.won ? 0 : 1)
    if (this.winner < 0) for (const rival of this.rivals) rival.step(this.tick, this.events)
  }

  /** ¿Es buen momento para guardar? Con todas las rutas ya contestadas, la partida guardada sigue exactamente igual que esta. */
  get settled(): boolean {
    return this.routes.settled
  }

  save(): SavedSimulation {
    const { tick, winner, groups, commands, units, economy, routes, sight, combat, rivals, chains, explorers } = this
    return { tick, winner, groups, commands: structuredClone(commands), units: units.save(), economy: economy.save(), routes: routes.save(), sight: sight.save(), combat: combat.save(), rivals: rivals.map((rival) => rival.save()), chains: chains.save(), explorers: explorers.save(), ...(this.script && { script: this.script.save() }) }
  }

  /** Continúa una partida guardada. Solo vale recién creada, con el mismo mapa y las mismas reglas que aquella. */
  load({ tick, winner, groups, commands, units, economy, routes, sight, combat, rivals, chains, explorers, script }: SavedSimulation): void {
    this.tick = tick
    this.winner = winner
    this.groups = groups
    this.commands = structuredClone(commands)
    this.units.load(units)
    // La economía deja el suelo como estaba, y las rutas que falten se piden ya sobre él.
    this.economy.load(economy, tick)
    this.routes.load(routes)
    this.sight.load(sight)
    this.combat.load(combat, tick)
    for (const [k, rival] of this.rivals.entries()) rival.load(rivals[k]!)
    this.chains.load(chains ?? this.crewsOf(economy))
    if (explorers) this.explorers.load(explorers)
    if (script) this.script?.load(script, tick)
  }

  // --- Órdenes ---

  private obey(command: Command): void {
    if (command.kind === 'signal') return this.script?.signal(command.what)
    if (!isForUnits(command)) return this.economy.obey(command)
    const ids = this.takersOf(command)
    if (command.kind === 'stop') return this.stop(ids)
    const { player, later } = command
    if (command.kind === 'build') {
      const site = this.economy.place(player, ids, command.type, command.x, command.y)
      if (site) this.chains.order(player, ids, workOn(site), later)
      return
    }
    const step = this.stepOf(command)
    if (step) this.chains.order(player, ids, step, later)
  }

  /** A quiénes llega una orden: a las que existen, son de quien la da y no están paradas a la fuerza. */
  private takersOf({ kind, player, units }: UnitCommand): number[] {
    const { type } = this.units.data.Unit
    const ids = this.units.owned(units, player)
    if (kind === 'stop') return ids
    return ids.filter((id) => !this.script?.holdsBack(id) && (kind !== 'build' || type[id] === VILLAGER) && (kind !== 'explore' || type[id] === SCOUT))
  }

  /** Lo que hay que hacer para cumplir una orden, o `null` si no se puede. */
  private stepOf(command: UnitCommand): Step | null {
    const { nodes, buildings } = this.economy
    const { player } = command
    switch (command.kind) {
      case 'stop':
        return null
      case 'move':
      case 'assault':
        return { kind: command.kind, x: command.x, y: command.y }
      case 'explore':
        return { kind: 'explore', x: 0, y: 0 }
      case 'gather': {
        const { node } = command
        return nodes.has(node) ? { kind: 'gather', node, x: nodes.x[node]! + 0.5, y: nodes.y[node]! + 0.5 } : null
      }
      case 'work': {
        const building = buildings.get(command.building)
        return building ? workOn(building) : null
      }
      case 'build':
        return workOn({ id: PLANNED, x: command.x, y: command.y, side: BUILDINGS[command.type].lado, done: false })
      case 'attack': {
        const { foe } = command
        const { Position } = this.units.data
        const building = foe < 0 ? buildings.get(-foe) : undefined
        const step = { kind: 'attack', foe, ...(building ? centerOf(building) : { x: Position.x[foe] ?? 0, y: Position.y[foe] ?? 0 }), side: building?.side ?? 0 } as const
        return this.stands(player, step) ? step : null
      }
    }
  }

  /** ¿Se puede cumplir todavía lo que se mandó? */
  private stands(player: number, step: Step): boolean {
    const { buildings } = this.economy
    if (step.kind === 'work') {
      const building = buildings.get(step.building)
      return building !== undefined && (!step.site || (building.player === player && (!building.done || isDamaged(building))))
    }
    if (step.kind !== 'attack') return true
    const { foe } = step
    const { Unit, Position } = this.units.data
    if (foe < 0) return (buildings.get(-foe)?.player ?? player) !== player
    return this.units.has(foe) && Unit.player[foe] !== player && this.sight.seesAt(player, Position.x[foe]!, Position.y[foe]!)
  }

  /** Pone a unas unidades con una orden. Lo que estuvieran haciendo se queda a medias. */
  private start(player: number, ids: readonly number[], step: Step, crowd: number): Party[] | null {
    if (!this.stands(player, step)) return null
    for (const id of ids) this.combat.assign(id, Stance.Walk)
    if (step.kind === 'gather') this.economy.gather(ids, step.node)
    else if (step.kind === 'work') this.economy.workAt(ids, this.economy.buildings.get(step.building)!)
    else {
      for (const id of ids) this.economy.dismiss(id)
      if (step.kind === 'move' || step.kind === 'assault') return this.move(ids, step.x, step.y, { assault: step.kind === 'assault', crowd })
      if (step.kind === 'attack') this.attack(ids, step.foe, crowd)
    }
    return [{ ids, x: step.x, y: step.y, radius: 0 }]
  }

  private stop(ids: readonly number[]): void {
    this.chains.drop(ids)
    for (const id of ids) {
      this.combat.assign(id, Stance.Guard)
      this.economy.dismiss(id)
      this.movement.halt(id)
    }
  }

  /** La obra en la que está un aldeano, o `null`. */
  private siteOf(id: number): ReturnType<typeof workOn> | null {
    const { task, target } = this.units.data.Job
    const site = task[id] === Task.Build ? this.economy.buildings.get(target[id]!) : undefined
    return site ? workOn(site) : null
  }

  /** Hasta la versión 0.8.0, cada obra apuntaba a quienes la tenían encargada para después. */
  private crewsOf({ buildings: { list } }: SavedEconomy): Squad[] {
    const pending = new Map<number, Errand[]>()
    for (const { id, x, y, side, done, crew = [] } of list as (Building & { crew?: readonly number[] })[]) {
      for (const villager of done ? [] : crew) {
        const steps = pending.get(villager) ?? []
        if (this.siteOf(villager)) pending.set(villager, [...steps, { ...workOn({ id, x, y, side, done }), turn: steps.length + 2 }])
      }
    }
    return [...pending].map(([id, steps]) => ({ player: this.units.data.Unit.player[id]!, ids: [id], crowd: 1, x: 0, y: 0, radius: 0, doing: { ...this.siteOf(id)!, turn: 1 }, pending: steps, chained: true, since: 0 }))
  }

  /** Van juntos hacia el rival; ya cerca, cada uno busca su sitio. Quien no lleva con qué pegar se queda donde está. */
  private attack(ordered: readonly number[], foe: number, crowd: number): void {
    const ids = ordered.filter((id) => ARMED[this.units.data.Unit.type[id]!])
    if (ids.length === 0) return
    const { Position } = this.units.data
    const { x, y } = foe < 0 ? centerOf(this.economy.buildings.get(-foe)!) : { x: Position.x[foe]!, y: Position.y[foe]! }
    this.move(ids, x, y, { crowd })
    for (const id of ids) this.combat.assign(id, Stance.Strike, foe)
  }

  /** Quien se queda sin centros urbanos sale de la partida con todo lo que tenga. En una misión, quién gana lo dice el guion. */
  private judge(): void {
    if (this.winner >= 0) return
    const { players, buildings } = this.economy
    const alive = new Set<number>()
    for (const { player, type, done } of buildings.all) if (done && BUILDINGS[type].avanza) alive.add(player)
    let changed = false
    for (const [player, mine] of players.entries()) {
      if (!mine.seated || mine.fallen || alive.has(player)) continue
      mine.fallen = changed = true
      this.events.push({ kind: 'fallen', player })
      this.clear(player)
    }
    if (!changed || this.script) return
    const left = players.flatMap(({ seated, fallen }, player) => (seated && !fallen ? [player] : []))
    if (left.length === 1) this.crown(left[0]!)
  }

  private crown(player: number): void {
    this.winner = player
    this.events.push({ kind: 'won', player })
  }

  /** Retira todo lo que le queda a un bando. */
  private clear(player: number): void {
    const { Unit } = this.units.data
    const gone = this.units.all.filter((id) => Unit.player[id] === player)
    for (const id of gone) this.kill(id, -1)
    this.combat.forget(new Set(gone))
    for (const building of this.economy.buildings.all) if (building.player === player) this.economy.raze(building, -1)
  }

  /** Manda a unas unidades a un punto. Si van detrás de otras de su grupo, `crowd` son todas. Devuelve los grupos en los que han salido. */
  private move(ids: readonly number[], x: number, y: number, { assault = false, crowd = 0 } = {}): Party[] {
    // Quien está en otra zona va, dentro de la suya, a lo más cerca que pueda.
    const groups = new Map<number, number[]>()
    const { Position } = this.units.data
    for (const id of ids) {
      const region = this.ground.regionAt(Position.x[id]!, Position.y[id]!)
      const group = groups.get(region)
      if (group) group.push(id)
      else groups.set(region, [id])
    }
    return [...groups].map(([region, group]) => {
      const { order, ...party } = this.moveGroup(group, region, x, y, Math.max(group.length, crowd))
      if (assault && order) this.combat.advance(group, order)
      return { ids: group, ...party }
    })
  }

  /** Forma al grupo en su destino y lo pone en marcha. Devuelve adónde va, lo que ocupará allí y lo que tienen en común. */
  private moveGroup(ids: number[], region: number, x: number, y: number, crowd: number): Omit<Party, 'ids'> & { order?: Order } {
    const { Position, Unit } = this.units.data
    const { ground } = this
    const goal = ground.nearest(x, y, region)
    if (goal < 0) return { x, y, radius: 0 }
    const target = ground.inside(x, y) && ground.cellAt(x, y) === goal ? { x, y } : this.middleOf(goal)

    let pace = Infinity
    let cx = 0
    let cy = 0
    const members: Member[] = ids.map((id) => {
      const type = Unit.type[id]!
      pace = Math.min(pace, UNIT_STATS[type]!.velocidad)
      cx += Position.x[id]!
      cy += Position.y[id]!
      return { id, type, x: Position.x[id]!, y: Position.y[id]! }
    })
    const face = this.facing(ids, target.x - cx / ids.length, target.y - cy / ids.length)
    const chosen = new Set(ids)
    const player = Unit.player[ids[0]!]
    // Cuentan también las que aún van de camino: su sitio ya está pedido.
    const others = this.units.all.filter((id) => !chosen.has(id) && Unit.player[id] === player)
    const spots = arrange(this.grid, goal, target, face, members, this.occupied(others), crowd)

    const hidden = spots.filter(({ id, x: sx, y: sy }) => !clearLine(this.grid, Position.x[id]!, Position.y[id]!, sx, sy, Unit.radius[id]! * SLIM))
    const field = hidden.length >= FIELD_FROM ? this.routes.ask({ kind: 'field', goal, crowd }, this.tick) : 0
    // Cada una conserva al andar el carril que tendrá en la formación.
    const sides = spots.map((spot) => (spot.y - target.y) * face.x - (spot.x - target.x) * face.y)
    const left = Math.min(...sides)
    const width = Math.max(...sides) - left
    let far = 0
    for (const spot of spots) far = Math.max(far, (spot.x - target.x) * (spot.x - target.x) + (spot.y - target.y) * (spot.y - target.y))
    const radius = Math.sqrt(far)
    const order = { faceX: face.x, faceY: face.y, pace, route: field, group: ++this.groups, span: Math.min(WIDEST, width), near: radius + 2, crowd, loose: 0, tries: 0 }
    spots.forEach(({ id, x: sx, y: sy }, k) => this.movement.send(id, { ...order, x: sx, y: sy, lane: width > 0 ? (sides[k]! - left) / width : 0.5 }))
    return { ...target, radius, order }
  }

  /** El grupo mira hacia donde avanza; si apenas se mueve, hacia donde ya miraba. */
  private facing(ids: readonly number[], dx: number, dy: number): { x: number; y: number } {
    let x = dx
    let y = dy
    if (x * x + y * y < 1) {
      x = y = 0
      for (const id of ids) {
        x += this.units.data.Heading.x[id]!
        y += this.units.data.Heading.y[id]!
      }
    }
    const length = Math.sqrt(x * x + y * y)
    return length < 0.01 ? { x: 0, y: 1 } : { x: x / length, y: y / length }
  }

  private middleOf(cell: number): { x: number; y: number } {
    const { size } = this.grid
    return { x: (cell % size) + 0.5, y: Math.floor(cell / size) + 0.5 }
  }

  /** Rutas que alguien sigue todavía. */
  get openRoutes(): number {
    return this.routes.size
  }

  /** Dice si un sitio lo ocupa ya alguna de esas unidades. */
  private occupied(ids: readonly number[]): (x: number, y: number, radius: number) => boolean {
    const { Post, Unit } = this.units.data
    const cells = new Map<number, number[]>()
    const key = (x: number, y: number) => Math.floor(y) * 4096 + Math.floor(x)
    for (const id of ids) {
      const k = key(Post.x[id]!, Post.y[id]!)
      const list = cells.get(k)
      if (list) list.push(id)
      else cells.set(k, [id])
    }
    return (x, y, radius) => {
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          for (const id of cells.get(key(x + dx, y + dy)) ?? []) {
            const gap = radius + Unit.radius[id]! + 0.02
            const ox = Post.x[id]! - x
            const oy = Post.y[id]! - y
            if (ox * ox + oy * oy < gap * gap) return true
          }
        }
      }
      return false
    }
  }

  /** Resume el estado en 8 caracteres: si dos equipos coinciden, van en el mismo punto exacto. */
  hash(): string {
    const { Position, Heading, Unit, Post } = this.units.data
    const values: number[] = []
    for (const id of this.units.all) values.push(id, Unit.type[id]! * 16 + Unit.player[id]!, Position.x[id]!, Position.y[id]!, Heading.x[id]!, Heading.y[id]!, Post.x[id]!, Post.y[id]!)
    values.push(...this.economy.summary(), ...this.combat.summary(), ...this.chains.summary(), ...this.explorers.summary())
    let hash = Math.imul(0x811c9dc5 ^ this.tick, 0x01000193)
    for (const byte of new Uint8Array(Float32Array.from(values).buffer)) hash = Math.imul(hash ^ byte, 0x01000193)
    return (hash >>> 0).toString(16).toUpperCase().padStart(8, '0')
  }
}
